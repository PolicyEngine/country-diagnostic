"""Bank of England: Interactive Database (IADB) CSV, yield curves, the
Inflation Attitudes Survey and the MLAR long-run summary."""

from __future__ import annotations

import csv
import io
import re
import zipfile
from datetime import date, datetime
from pathlib import Path

from .. import periods
from ..http import Fetcher, FetchError
from .sheets import cell_number, read_sheet

IADB = (
    "https://www.bankofengland.co.uk/boeapps/database/_iadb-fromshowcolumns.asp"
    "?csv.x=yes&Datefrom=01/Jan/2000&Dateto=now&SeriesCodes={codes}"
    "&CSVF=TN&UsingCodes=Y&VPD=Y&VFD=N"
)
GLC_HISTORY = "https://www.bankofengland.co.uk/-/media/boe/files/statistics/yield-curves/glcnominalmonthedata.zip"
IAS_URL = "https://www.bankofengland.co.uk/-/media/boe/files/inflation-attitudes-survey/long-run.xlsx"
MLAR_URL = "https://www.bankofengland.co.uk/-/media/boe/files/statistics/mortgage-lenders-and-administrators/mlar-longrun-summary.xlsx"


def parse_iadb_csv(text: str) -> dict[str, list[tuple[date, float]]]:
    """``DATE,CODE1,CODE2`` rows (``04 Jan 2010``) -> {code: [(date, value)]}."""
    if not text.lstrip().upper().startswith("DATE"):
        raise FetchError(f"IADB did not return CSV: {text[:120]!r}")
    reader = csv.reader(io.StringIO(text))
    header = [h.strip() for h in next(reader)]
    out: dict[str, list] = {code: [] for code in header[1:]}
    for row in reader:
        if not row or not row[0].strip():
            continue
        day = datetime.strptime(row[0].strip(), "%d %b %Y").date()
        for code, cell in zip(header[1:], row[1:], strict=False):
            cell = cell.strip()
            if cell:
                out[code].append((day, float(cell)))
    return out


def to_monthly(points: list[tuple[date, float]], aggregate: str) -> list[dict]:
    """Daily or month-end points -> one observation a month.

    ``month_last``: the last value in each month (Bank Rate). ``none``: the
    series is already monthly; the date is the month end.
    """
    by_month: dict[str, tuple[date, float]] = {}
    for day, value in sorted(points):
        by_month[periods.month(day.year, day.month)] = (day, value)
    out = []
    for period in sorted(by_month):
        day, value = by_month[period]
        label = (
            day.strftime("%d %b %Y")
            if aggregate == "month_last"
            else periods.ons_month_label(period)
        )
        out.append({"period": period, "value": value, "label": label})
    return out


def latest_daily(points: list[tuple[date, float]]) -> dict | None:
    """The newest daily value, dated. Only ``value`` is data: the dates are
    left out of the content hash (``as_of``), so a new day with the same rate
    is not a data change."""
    if not points:
        return None
    day, value = max(points)
    return {
        "value": value,
        "as_of": day.isoformat(),
        "as_of_label": f"Bank Rate on {day.day} {day.strftime('%b %Y')}",
    }


def fetch_iadb(fetcher: Fetcher, codes: list[str]) -> dict[str, list]:
    text = fetcher.get_text(IADB.format(codes=",".join(codes)))
    return parse_iadb_csv(text)


# --- Yield curves (GLC nominal, month end, '4. spot curve') ---------------


def parse_glc_spot(path: Path, maturity: float = 2.0) -> list[dict]:
    rows = read_sheet(path, "4. spot curve")
    header = next((r for r in rows if str(r[0]).strip().lower() == "years:"), None)
    if header is None:
        raise FetchError(f"{path.name}: no 'years:' maturity row in '4. spot curve'")
    col = next(
        (i for i, c in enumerate(header) if i and cell_number(c) == maturity), None
    )
    if col is None:
        raise FetchError(f"{path.name}: no {maturity}-year column")
    out = []
    for r in rows:
        if isinstance(r[0], (date, datetime)):
            value = cell_number(r[col]) if col < len(r) else None
            if value is not None:
                out.append(
                    {
                        "period": periods.month(r[0].year, r[0].month),
                        "value": value,
                        "label": r[0].strftime("%d %b %Y"),
                    }
                )
    return out


def fetch_glc_2y(fetcher: Fetcher) -> list[dict]:
    zpath = fetcher.get_file(GLC_HISTORY)
    out: dict[str, dict] = {}
    extract = zpath.parent / (zpath.name + "_unzipped")
    extract.mkdir(exist_ok=True)
    with zipfile.ZipFile(zpath) as z:
        for name in sorted(z.namelist()):
            if not name.lower().endswith(".xlsx"):
                continue
            # Member names are fixed BoE names; write under a safe name
            target = extract / re.sub(r"[^A-Za-z0-9_.-]", "_", Path(name).name)
            target.write_bytes(z.read(name))
            for obs in parse_glc_spot(target):
                out[obs["period"]] = obs
    return [out[p] for p in sorted(out)]


# --- Inflation Attitudes Survey -------------------------------------------


def parse_ias(path: Path) -> list[dict]:
    """Median expected change in prices over the next 12 months (Q2a)."""
    rows = read_sheet(path, "LONG-RUN")
    dates_row = next(
        (r for r in rows if str(r[0]).strip().upper().startswith("SUMMARY RESULTS")),
        None,
    )
    if dates_row is None:
        raise FetchError("IAS: no 'SUMMARY RESULTS' date row")
    q2a = next(
        (
            i
            for i, r in enumerate(rows)
            if str(r[0]).strip().upper().startswith("Q. 2A")
        ),
        None,
    )
    if (
        q2a is None
        or "next 12 months"
        not in " ".join(str(c) for c in rows[q2a + 1][:1] + rows[q2a][:1]).lower()
    ):
        raise FetchError("IAS: no 'Q. 2a ... next 12 months' block")
    median = next(
        (
            i
            for i in range(q2a, min(q2a + 20, len(rows)))
            if str(rows[i][0]).strip() == "Median"
        ),
        None,
    )
    if median is None:
        raise FetchError("IAS: no Median row under Q2a")
    out = []
    for col, when in enumerate(dates_row):
        if col == 0 or not isinstance(when, (date, datetime)):
            continue
        value = cell_number(rows[median][col]) if col < len(rows[median]) else None
        if value is not None:
            out.append(
                {
                    "period": periods.month(when.year, when.month),
                    "value": round(value, 3),
                    "label": when.strftime("%b %Y"),
                }
            )
    return out


# --- MLAR long-run summary -------------------------------------------------


def parse_mlar_arrears(path: Path) -> list[dict]:
    """Summary 3 block D: arrears balances as a share of all loan balances."""
    rows = read_sheet(path, "Summary 3")
    # Year row then quarter row; years appear only on Q1 columns
    year_row = next(
        i
        for i, r in enumerate(rows[:40])
        if any(cell_number(c) and 1990 < cell_number(c) < 2100 for c in r[3:])
    )
    quarter_row = year_row + 1
    target = next(
        (
            i
            for i, r in enumerate(rows)
            if str(r[2]).strip().lower() == "balances as per cent total loan balances"
        ),
        None,
    )
    if target is None:
        raise FetchError("MLAR: no 'Balances as per cent total loan balances' row")
    if (
        "arrears"
        not in " ".join(
            str(rows[j][2]) for j in range(max(0, target - 6), target)
        ).lower()
    ):
        raise FetchError("MLAR: the balances row is not under the arrears block")
    out = []
    year = None
    for col in range(3, len(rows[quarter_row])):
        y = cell_number(rows[year_row][col])
        if y and 1990 < y < 2100:
            year = int(y)
        q = str(rows[quarter_row][col]).strip().upper()
        if year is None or not re.fullmatch(r"Q[1-4]", q):
            continue
        value = cell_number(rows[target][col])
        if value is not None:
            out.append(
                {
                    "period": periods.quarter(year, int(q[1])),
                    "value": value,
                    "label": f"{year} {q}",
                }
            )
    return out
