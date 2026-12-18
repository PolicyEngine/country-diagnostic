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
import io
from datetime import date, datetime

from .files import MONTH_NAMES, _num

DALLAS_TRIM = "https://www.dallasfed.org/-/media/Documents/research/pce/pcehist.xlsx"
CLEV_MEDIAN = (
    "https://www.clevelandfed.org/-/media/files/webcharts/mediancpi/mcpi_revised.xlsx"
)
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


def parse_cleveland_median(text: str) -> list[dict]:
    """An index (first month = 100) chained from the monthly changes."""
    out, level = [], 100.0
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
        if chg is None:
            continue
        level *= 1 + chg
        out.append({"period": f"{y}-{m:02d}", "value": round(level, 6), "label": None})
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
    """One value per survey, dated at the survey's middle month (as spf.py)."""
    from .spf import SURVEY_MONTH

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
                "label": f"survey of {int(y)}-{SURVEY_MONTH[int(q)]}",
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
