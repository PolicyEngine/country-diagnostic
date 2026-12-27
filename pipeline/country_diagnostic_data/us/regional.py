"""Keyless files from the regional Federal Reserve Banks, the Census Bureau's
construction history, the Survey of Professional Forecasters, the
University of Michigan and policyuncertainty.com.

Each parser takes the file's rows (or text) and returns monthly or quarterly
observations, oldest first. Units are as published unless the docstring
says otherwise.

- Dallas Fed trimmed mean PCE (``pcehist.xlsx``): the 12-month column.
- Cleveland Fed median CPI (``mcpi_revised.xlsx``, a CSV despite the name):
  monthly changes only, so the 12-month change is built by chaining them
  into an index (the Bank's 12-month figure is the change in that index).
- Cleveland Fed 16% trimmed-mean CPI (``trim_revised.csv``): monthly changes
  only as well; the 12-month change is compounded from them, in percent.
- Atlanta Fed sticky- and flexible-price CPI (``sticky-price.xlsx``, sheet
  "Data"): the "12mo" column of the measure's block. The file's address is
  read from the Bank's page on every run, since the Bank has moved it before.
- Cleveland Fed inflation expectations (``inflation-expectations.xlsx``):
  sheet "Expected Inflation", decimals (0.033), returned in percent.
- New York Fed Global Supply Chain Pressure Index (``gscpi_data.xlsx``).
- Philadelphia Fed Manufacturing Business Outlook Survey (``bos_dif.csv``):
  seasonally adjusted diffusion indexes (they match FRED's ``...SA066...``
  series).
- Economic policy uncertainty (Baker, Bloom and Davis), news-based index.
- Census new residential construction and sales history (``*_cust.xlsx``):
  by default sheet "Seasonally Adjusted", column 1 (United States total);
  new home sales are on sheet "Monthly", column 6 (seasonally adjusted
  annual rate, United States).
- SPF ``medianLevel.xlsx`` sheets ``CPI10`` and ``PCE10``: 10-year annual
  average inflation, one value per quarterly survey.
"""

from __future__ import annotations

import csv
import html
import io
import math
import re
from datetime import date, datetime
from urllib.parse import urljoin, urlparse

from ..http import FetchError
from ..periods import add_months
from .files import MONTH_NAMES, _num

DALLAS_TRIM = "https://www.dallasfed.org/-/media/Documents/research/pce/pcehist.xlsx"
CLEV_MEDIAN = (
    "https://www.clevelandfed.org/-/media/files/webcharts/mediancpi/mcpi_revised.xlsx"
)
CLEV_TRIM = (
    "https://www.clevelandfed.org/-/media/files/webcharts/mediancpi/trim_revised.csv"
)
ATL_STICKY_PAGE = "https://www.atlantafed.org/research-and-data/data/sticky-price-cpi"
CLEV_IE = "https://www.clevelandfed.org/-/media/files/webcharts/inflationexpectations/inflation-expectations.xlsx"
GSCPI = "https://www.newyorkfed.org/medialibrary/research/interactives/gscpi/downloads/gscpi_data.xlsx"
MBOS = "https://www.philadelphiafed.org/-/media/FRBP/Assets/Surveys-And-Data/MBOS/Historical-Data/Diffusion-Indexes/bos_dif.csv"
EPU = "https://www.policyuncertainty.com/media/US_Policy_Uncertainty_Data.xlsx"
UMICH_FILES = {
    "sentiment": "https://www.sca.isr.umich.edu/files/tbmics.csv",
    "components": "https://www.sca.isr.umich.edu/files/tbmiccice.csv",
}
MONTH_ABBR = [m[:3] for m in MONTH_NAMES]


def _ym(d) -> str | None:
    """A month from a date, a datetime or an ISO-like string."""
    if isinstance(d, datetime):
        d = d.date()
    if isinstance(d, date):
        return f"{d.year}-{d.month:02d}"
    s = str(d or "").strip()
    if len(s) >= 7 and s[:4].isdigit() and s[4] in "-:/" and s[5:7].isdigit():
        return f"{s[:4]}-{s[5:7]}"
    return None


def _sheet(path, name: str | None = None) -> list[list]:
    from python_calamine import CalamineWorkbook

    wb = CalamineWorkbook.from_path(str(path))
    return wb.get_sheet_by_name(name or wb.sheet_names[0]).to_python()


def _sorted(out: list[dict]) -> list[dict]:
    return sorted(out, key=lambda o: o["period"])


def parse_dallas(rows: list[list]) -> list[dict]:
    header_i = next(
        i for i, r in enumerate(rows) if any(str(c).strip() == "12-month" for c in r)
    )
    j = [str(c).strip() for c in rows[header_i]].index("12-month")
    out = []
    for r in rows[header_i + 1 :]:
        p = _ym(r[0]) if r else None
        v = _num(r[j]) if p and j < len(r) else None
        if p and v is not None:
            out.append({"period": p, "value": v, "label": None})
    return _sorted(out)


def _cleveland_changes(text: str) -> list[tuple[str, float]]:
    """[(month, one-month change as a fraction)]"""
    out = []
    reader = csv.reader(io.StringIO(text))
    next(reader, None)
    for r in reader:
        if len(r) < 2:
            continue
        try:
            m, d, y = (int(x) for x in r[0].strip().split("/"))
        except ValueError:
            continue
        chg = _num(r[1])
        if chg is not None:
            out.append((f"{y}-{m:02d}", chg))
    return sorted(out)


def parse_cleveland_median(text: str) -> list[dict]:
    """An index (first month = 100) chained from the monthly changes."""
    out, level = [], 100.0
    for p, chg in _cleveland_changes(text):
        level *= 1 + chg
        out.append({"period": p, "value": round(level, 6), "label": None})
    return out


def parse_cleveland_trim(text: str) -> list[dict]:
    """The 12-month change in percent, compounded from the monthly changes; a
    month without all twelve is left out."""
    if "trim_monthly_chg" not in text[:200]:
        raise FetchError("Cleveland Fed trimmed mean: not the expected CSV")
    changes = dict(_cleveland_changes(text))
    out = []
    for p in changes:
        year = [changes.get(add_months(p, -k)) for k in range(12)]
        if None in year:
            continue
        level = math.prod(1 + c for c in year)
        out.append({"period": p, "value": round((level - 1) * 100, 6), "label": None})
    return out


def sticky_workbook_url(page: str) -> str:
    """The sticky-price workbook's address, from the links on the Bank's page."""
    links = {
        urljoin(ATL_STICKY_PAGE, html.unescape(h))
        for h in re.findall(r"""href\s*=\s*["']([^"']+)["']""", page)
    }
    found = sorted(
        u
        for u in links
        if urlparse(u).netloc == urlparse(ATL_STICKY_PAGE).netloc
        and re.search(r"/sticky-price[^/]*\.xlsx$", urlparse(u).path, re.I)
    )
    if len(found) != 1:
        raise FetchError(
            f"expected one sticky-price workbook linked from {ATL_STICKY_PAGE}, found {found}"
        )
    return found[0]


def parse_atlanta_sticky(rows: list[list], measure: str) -> list[dict]:
    """The 12-month change of ``measure`` ("Core Sticky CPI (monthly)"): four
    columns a measure, the monthly change first and "12mo" last."""
    header = [str(c).strip() for c in rows[0]] if rows else []
    j = header.index(measure) + 3 if measure in header else None
    if j is None or j >= len(header) or header[j] != "12mo":
        raise FetchError(f"Atlanta Fed: no 12mo column for {measure!r}")
    out = []
    for r in rows[1:]:
        p = _ym(r[0]) if r else None
        v = _num(r[j]) if p and j < len(r) else None
        if p and v is not None:
            out.append({"period": p, "value": round(v, 6), "label": None})
    return _sorted(out)


def parse_cleveland_ie(rows: list[list], horizon: int) -> list[dict]:
    header = [str(c).strip() for c in rows[0]]
    j = header.index(f"{horizon} year Expected Inflation")
    out = []
    for r in rows[1:]:
        p = _ym(r[0]) if r else None
        v = _num(r[j]) if p and j < len(r) else None
        if p and v is not None:
            out.append({"period": p, "value": round(v * 100, 4), "label": None})
    return _sorted(out)


def parse_gscpi(rows: list[list]) -> list[dict]:
    out = []
    for r in rows:
        if len(r) < 2:
            continue
        d = r[0]
        p = _ym(d)
        if p is None and isinstance(d, str) and d.count("-") == 2:
            try:
                p = _ym(datetime.strptime(d.strip(), "%d-%b-%Y"))
            except ValueError:
                p = None
        v = _num(r[1])
        if p and v is not None:
            out.append({"period": p, "value": round(v, 4), "label": None})
    return _sorted(out)


def parse_mbos(text: str, column: str) -> list[dict]:
    out = []
    for r in csv.DictReader(io.StringIO(text)):
        raw = (r.get("DATE") or "").strip()
        try:
            mon, yy = raw.split("-")
            m = MONTH_ABBR.index(mon[:3].title()) + 1
        except ValueError:
            continue
        y = int(yy)
        y += 1900 if y >= 60 else 2000
        v = _num(r.get(column))
        if v is not None:
            out.append({"period": f"{y}-{m:02d}", "value": v, "label": None})
    return _sorted(out)


def parse_epu(rows: list[list]) -> list[dict]:
    out = []
    for r in rows[1:]:
        y, m, v = (_num(r[i]) if i < len(r) else None for i in range(3))
        if y is None or m is None or v is None:
            continue
        out.append(
            {"period": f"{int(y)}-{int(m):02d}", "value": round(v, 3), "label": None}
        )
    return _sorted(out)


def parse_nrc(rows: list[list], column: int = 1) -> list[dict]:
    """One column (default 1: United States total) of a Census construction
    history sheet, monthly rows only."""
    out = []
    for r in rows:
        p = _ym(r[0]) if r else None
        v = _num(r[column]) if p and len(r) > column else None
        if p and v is not None:
            out.append({"period": p, "value": v, "label": None})
    return _sorted(out)


def parse_umich(text: str, column: str) -> list[dict]:
    out = []
    for r in csv.DictReader(io.StringIO(text)):
        name = (r.get("Month") or "").strip()
        v = _num(r.get(column))
        if name in MONTH_NAMES and v is not None:
            out.append(
                {
                    "period": f"{int(r['YYYY'])}-{MONTH_NAMES.index(name) + 1:02d}",
                    "value": v,
                    "label": None,
                }
            )
    return _sorted(out)


def parse_spf_long(rows: list[list], var: str) -> list[dict]:
    """One value per quarterly survey."""
    header = [str(h).strip() for h in rows[0]]
    j = header.index(var)
    out = []
    for r in rows[1:]:
        y, q, v = _num(r[0]), _num(r[1]), _num(r[j]) if j < len(r) else None
        if y is None or q is None or v is None:
            continue
        out.append(
            {
                "period": f"{int(y)}-Q{int(q)}",
                "value": v,
                "label": None,
            }
        )
    return _sorted(out)


# --- fetchers --------------------------------------------------------------------


def fetch(fetcher, s) -> list[dict]:
    """Observations for a registry series whose source kind is ``regional``."""
    src = s.source
    which = src["file"]
    age = 12 * 3600
    if which == "dallas_trim":
        return parse_dallas(_sheet(fetcher.get_file(DALLAS_TRIM, max_age=age)))
    if which == "cleveland_median":
        return parse_cleveland_median(fetcher.get_text(CLEV_MEDIAN, max_age=age))
    if which == "cleveland_trim":
        return parse_cleveland_trim(fetcher.get_text(CLEV_TRIM, max_age=age))
    if which == "atlanta_sticky":
        url = sticky_workbook_url(fetcher.get_text(ATL_STICKY_PAGE, max_age=age))
        rows = _sheet(fetcher.get_file(url, max_age=age), "Data")
        return parse_atlanta_sticky(rows, src["column"])
    if which == "cleveland_ie":
        rows = _sheet(fetcher.get_file(CLEV_IE, max_age=age), "Expected Inflation")
        return parse_cleveland_ie(rows, int(src["horizon"]))
    if which == "gscpi":
        return parse_gscpi(_sheet(fetcher.get_file(GSCPI, max_age=age)))
    if which == "mbos":
        return parse_mbos(fetcher.get_text(MBOS, max_age=age), src["column"])
    if which == "epu":
        return parse_epu(_sheet(fetcher.get_file(EPU, max_age=age), "Main News Index"))
    if which == "nrc":
        rows = _sheet(
            fetcher.get_file(src["url"], max_age=age),
            src.get("sheet", "Seasonally Adjusted"),
        )
        return parse_nrc(rows, int(src.get("column", 1)))
    if which in UMICH_FILES:
        return parse_umich(
            fetcher.get_text(UMICH_FILES[which], max_age=age), src["column"]
        )
    if which == "spf":
        from .spf import URL as SPF_URL

        return parse_spf_long(
            _sheet(fetcher.get_file(SPF_URL, max_age=age), src["column"]),
            src["column"],
        )
    raise ValueError(f"unknown regional file {which!r}")
