"""Month-stamped files: ONS dataset files (RTI, PIPR, HCI), gov.uk
attachments (HMRC receipts, insolvencies, MHCLG house building), the Land
Registry's UK HPI download and the Decision Maker Panel workbook.

Every filename is resolved on each run (ONS dataset JSON ``downloads[].file``;
gov.uk content API ``details.attachments[]``); nothing is hard-coded except
the landing pages. Every parser finds its sheet, header row and column by
their text, never by a fixed position.
"""

from __future__ import annotations

import csv
import io
import re
from datetime import date, datetime
from pathlib import Path

from .. import periods
from ..http import Fetcher, FetchError
from .ons import _date
from .sheets import cell_number, norm, read_sheet

ONS = "https://www.ons.gov.uk"
GOVUK_CONTENT = "https://www.gov.uk/api/content/"

ONS_DATASETS = {
    "ons_rti": "/employmentandlabourmarket/peopleinwork/earningsandworkinghours/datasets/realtimeinformationstatisticsreferencetableseasonallyadjusted",
    "ons_pipr": "/economy/inflationandpriceindices/datasets/priceindexofprivaterentsukmonthlypricestatistics",
    "ons_hci": "/economy/inflationandpriceindices/datasets/householdcostsindicesforukhouseholdgroupsreferencetables",
}


def _month_from_text(text: str) -> str | None:
    """'October 2026', 'Oct-26', 'Sep-2026 [p]', a date cell -> 'YYYY-MM'."""
    if isinstance(text, (date, datetime)):
        return periods.month(text.year, text.month)
    t = re.sub(r"\s*\[[a-z]\]", "", str(text)).strip()
    for fmt in ("%B %Y", "%b-%y", "%b-%Y", "%b %Y", "%Y-%m"):
        try:
            d = datetime.strptime(t, fmt)
            return periods.month(d.year, d.month)
        except ValueError:
            pass
    return None


# --- ONS dataset files ------------------------------------------------------


def resolve_ons_dataset(fetcher: Fetcher, landing: str) -> tuple[str, dict]:
    """Latest file URL for an ONS dataset landing page, and its release dates."""
    page = fetcher.get_json(ONS + landing + "/data")
    desc = page.get("description") or {}
    release = {
        "last_release": _date(desc.get("releaseDate")),
        "next_release": _date(desc.get("nextRelease")),
    }
    edition_uri = landing + "/current"
    editions = page.get("datasets") or []
    if editions:
        edition_uri = editions[0]["uri"]
    edition = fetcher.get_json(ONS + edition_uri + "/data")
    files = [d.get("file") for d in edition.get("downloads") or [] if d.get("file")]
    xlsx = [f for f in files if f.lower().endswith(".xlsx")]
    if not xlsx:
        raise FetchError(f"{edition_uri}: no xlsx download ({files})")
    return f"{ONS}/file?uri={edition_uri}/{xlsx[0]}", release


def parse_rti(path: Path, sheet: str, column: str) -> list[dict]:
    rows = read_sheet(path, sheet)
    header = next((i for i, r in enumerate(rows) if norm(r[0]) == "Date"), None)
    if header is None:
        raise FetchError(f"RTI {sheet}: no 'Date' header row")
    col = next((j for j, c in enumerate(rows[header]) if norm(c) == column), None)
    if col is None:
        raise FetchError(f"RTI {sheet}: no column {column!r}")
    out = []
    for r in rows[header + 1 :]:
        period = _month_from_text(r[0])
        value = cell_number(r[col])
        if period and value is not None:
            out.append({"period": period, "value": value, "label": norm(r[0])})
    return out


def parse_pipr(path: Path, area_code: str = "K02000001") -> list[dict]:
    rows = read_sheet(path, "Table 1")
    header = next((i for i, r in enumerate(rows) if norm(r[0]) == "Time period"), None)
    if header is None:
        raise FetchError("PIPR Table 1: no 'Time period' header")
    cols = {norm(c): j for j, c in enumerate(rows[header])}
    for need in ("Area code", "Annual change"):
        if need not in cols:
            raise FetchError(f"PIPR Table 1: no column {need!r}")
    out = []
    for r in rows[header + 1 :]:
        if norm(r[cols["Area code"]]) != area_code:
            continue
        period = _month_from_text(r[0])
        value = cell_number(r[cols["Annual change"]])
        if period and value is not None:
            out.append(
                {
                    "period": period,
                    "value": round(value, 3),
                    "label": periods.ons_month_label(period),
                }
            )
    return out


def parse_hci(path: Path, table: str, group: str) -> list[dict]:
    """All-items 12-month rate for one household group from a long HCI table."""
    rows = read_sheet(path, table)
    header = next(
        (i for i, r in enumerate(rows) if norm(r[0]).startswith("Description")), None
    )
    if header is None:
        raise FetchError(f"HCI {table}: no 'Description:' header")
    col = None
    for j, c in enumerate(rows[header]):
        parts = [p.strip() for p in str(c).split("\n")]
        if (
            len(parts) >= 3
            and parts[0] == group
            and parts[1] == "0"
            and parts[2].lower() == "all items"
        ):
            col = j
            break
    if col is None:
        raise FetchError(f"HCI {table}: no '{group} / 0 / All items' column")
    out = []
    for r in rows[header + 1 :]:
        period = _month_from_text(r[0])
        value = cell_number(r[col])
        if period and value is not None:
            out.append({"period": period, "value": value, "label": norm(r[0])})
    return out


def parse_hci_groups(path: Path) -> dict:
    """Table 1: the latest month's all-items rate for every household group."""
    rows = read_sheet(path, "Table 1")
    header = next(
        (i for i, r in enumerate(rows) if norm(r[0]).startswith("Description")), None
    )
    if header is None:
        raise FetchError("HCI Table 1: no 'Description:' header")
    names = [norm(c) for c in rows[header]]
    data = [r for r in rows[header + 1 :] if _month_from_text(r[0])]
    latest = data[-1]
    return {
        "period": _month_from_text(latest[0]),
        "label": norm(latest[0]),
        "groups": [
            {"group": names[j], "value": cell_number(latest[j])}
            for j in range(1, len(names))
            if names[j] and cell_number(latest[j]) is not None
        ],
    }


# --- gov.uk content API ------------------------------------------------------


def govuk_attachment(fetcher: Fetcher, base_path: str, predicate) -> tuple[str, dict]:
    page = fetcher.get_json(GOVUK_CONTENT + base_path.lstrip("/"))
    for a in (page.get("details") or {}).get("attachments") or []:
        if predicate(a.get("title") or "", a.get("url") or ""):
            url = a["url"]
            if url.startswith("/"):
                url = "https://www.gov.uk" + url
            return url, {
                "last_release": (page.get("public_updated_at") or "")[:10] or None,
                "next_release": None,
            }
    raise FetchError(f"gov.uk {base_path}: no matching attachment")


def resolve_insolvency(fetcher: Fetcher, today: date) -> tuple[str, dict]:
    """The latest monthly release: try this month's slug, then earlier ones."""
    m = periods.month(today.year, today.month)
    last_error = None
    for back in range(0, 5):
        y, mo = periods.parse_month(periods.add_months(m, -back))
        slug = f"government/statistics/company-insolvencies-{periods.MONTH_NAMES[mo - 1].lower()}-{y}"
        try:
            return govuk_attachment(
                fetcher,
                slug,
                lambda t, u: (
                    t.startswith("Long-Run Series in CSV Format")
                    and u.lower().endswith(".csv")
                ),
            )
        except FetchError as error:
            last_error = error
    raise FetchError(f"no insolvency release found in the last 5 months: {last_error}")


def parse_insolvency_csv(text: str, column: str = "total_ew_sa") -> list[dict]:
    reader = csv.DictReader(io.StringIO(text))
    if column not in (reader.fieldnames or []):
        raise FetchError(f"insolvency CSV: no column {column!r}")
    out = []
    for row in reader:
        period = (row.get("period") or "").strip()
        value = cell_number(row.get(column))
        if periods.MONTHLY.match(period) and value is not None:
            out.append(
                {
                    "period": period,
                    "value": value,
                    "label": periods.ons_month_label(period),
                }
            )
    return out


def parse_hmrc_receipts(path: Path, column: str) -> list[dict]:
    rows = read_sheet(path, "Receipts_Monthly")
    header = next(
        (
            i
            for i, r in enumerate(rows)
            if norm(r[0]).startswith("Table 1 HMRC Receipts by month")
        ),
        None,
    )
    if header is None:
        raise FetchError("HMRC Receipts_Monthly: no header row")
    col = next((j for j, c in enumerate(rows[header]) if norm(c) == column), None)
    if col is None:
        raise FetchError(f"HMRC Receipts_Monthly: no column {column!r}")
    out = []
    for r in rows[header + 1 :]:
        period = _month_from_text(r[0])
        value = cell_number(r[col])
        if period and value is not None:
            out.append({"period": period, "value": value, "label": norm(r[0])})
    return out


def parse_mhclg_222(path: Path) -> list[dict]:
    rows = read_sheet(path, "LT_222a")
    header = next((i for i, r in enumerate(rows) if norm(r[0]) == "Period"), None)
    if header is None:
        raise FetchError("Live Table 222 LT_222a: no 'Period' header")
    col = next((j for j, c in enumerate(rows[header]) if norm(c) == "All Starts"), None)
    if col is None:
        raise FetchError("Live Table 222 LT_222a: no 'All Starts' column")
    out = []
    for r in rows[header + 1 :]:
        m = re.fullmatch(r"(\d{4}) Q([1-4])", norm(r[0]))
        value = cell_number(r[col])
        if m and value is not None:
            out.append(
                {
                    "period": periods.quarter(int(m.group(1)), int(m.group(2))),
                    "value": value,
                    "label": norm(r[0]),
                }
            )
    return out


# --- HM Land Registry UK HPI ------------------------------------------------

# lang=en: without it the site sometimes answers with Welsh column names
HPI_CSV = (
    "https://landregistry.data.gov.uk/app/ukhpi/download/new.csv?from=2000-01-01"
    "&to={to}&location=http%3A%2F%2Flandregistry.data.gov.uk%2Fid%2Fregion%2Funited-kingdom"
    "&thm%5B%5D=property_type&in%5B%5D=avg&lang=en"
)


def parse_hpi_csv(text: str) -> list[dict]:
    reader = csv.DictReader(io.StringIO(text))
    need = ("Period", "Average price All property types", "Reporting period")
    if any(n not in (reader.fieldnames or []) for n in need):
        raise FetchError(f"UK HPI CSV: missing columns, got {reader.fieldnames}")
    out = []
    for row in reader:
        if (row["Reporting period"] or "").strip() != "monthly":
            continue
        period = row["Period"].strip()
        value = cell_number(row["Average price All property types"])
        if periods.MONTHLY.match(period) and value is not None:
            out.append(
                {
                    "period": period,
                    "value": value,
                    "label": periods.ons_month_label(period),
                }
            )
    return out


# --- Decision Maker Panel -----------------------------------------------------

DMP_PAGE = "https://www.decisionmakerpanel.co.uk/data/"
_DMP_LINK = re.compile(
    r"https?://[^\"'\s]*monthly-dmp-data-([a-z]+)-(\d{4})(?:-(\d+))?\.xlsx", re.I
)


def latest_dmp_link(html: str) -> str:
    best = None
    for m in _DMP_LINK.finditer(html):
        name = m.group(1).capitalize()
        if name not in periods.MONTH_NAMES:
            continue
        key = (int(m.group(2)), periods.MONTH_NAMES.index(name), int(m.group(3) or 0))
        if best is None or key > best[0]:
            best = (key, m.group(0))
    if best is None:
        raise FetchError("DMP data page: no monthly-dmp-data-<month>-<year>.xlsx link")
    return best[1]


def parse_dmp_price_expectations(path: Path) -> list[dict]:
    rows = read_sheet(path, "Price growth")
    top = next(
        (
            i
            for i, r in enumerate(rows[:10])
            if any("expected price growth" in str(c).lower() for c in r)
        ),
        None,
    )
    if top is None:
        raise FetchError("DMP Price growth: no 'Expected price growth' heading")
    start = next(
        j for j, c in enumerate(rows[top]) if "expected price growth" in str(c).lower()
    )
    sub = next(
        (
            i
            for i in range(top, top + 6)
            if any(norm(c) == "3 month average" for c in rows[i])
        ),
        None,
    )
    if sub is None:
        raise FetchError("DMP Price growth: no '3 month average' sub-heading")
    col = next(
        (
            j
            for j, c in enumerate(rows[sub])
            if j >= start and norm(c) == "3 month average"
        ),
        None,
    )
    if col is None:
        raise FetchError("DMP Price growth: no expected 3-month-average column")
    out = []
    for r in rows[sub + 1 :]:
        period = _month_from_text(r[0])
        value = cell_number(r[col])
        if period and value is not None:
            out.append(
                {"period": period, "value": round(value, 3), "label": norm(r[0])}
            )
    return out
