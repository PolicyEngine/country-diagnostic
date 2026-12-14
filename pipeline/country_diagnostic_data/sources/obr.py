"""OBR files, vendored by hand under data_inputs/obr/ (obr.uk returns a
Cloudflare challenge to scripts).

- :func:`parse_hfd_sheet`: the historical official forecasts database. Each
  variable sheet has a header row of years (calendar ``1982`` or fiscal
  ``1970-71``), one row per forecast vintage labelled like ``March 2026``,
  then an ``Outturn data*`` row ("as available at last forecast"). Sheets
  named ``... (2)`` are duplicates and are skipped.
- :func:`read_efo_column`: one column of an EFO detailed forecast table,
  found by the table's title and the column's heading (never by position:
  the OBR renumbers tables between forecasts), with quarterly, calendar-year
  and fiscal-year rows.
"""

from __future__ import annotations

import hashlib
import json
import re
from pathlib import Path

from .. import periods
from ..http import FetchError
from .sheets import cell_number, norm, read_sheet, sheet_names

HFD_SHEETS = {
    "gdp": "UKGDP",
    "cpi": "CPI",
    "unemployment": "Unemplrate",
    "psnb": "£PSNB",
}
_VINTAGE = re.compile(
    r"(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{4})"
)
_FISCAL = re.compile(r"^(\d{4})-(\d{2})$")
_QUARTER = re.compile(r"^(\d{4})\s*Q([1-4])$")


class OBRFileError(FetchError):
    pass


def sha256(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def _period_header(cell) -> str | None:
    n = cell_number(cell)
    if n is not None and float(n).is_integer() and 1900 < n < 2200:
        return str(int(n))
    t = norm(cell)
    if _FISCAL.match(t):
        return t
    return None


def vintage_id(label: str) -> tuple[str, str] | None:
    m = _VINTAGE.search(label)
    if not m:
        return None
    mo = periods.MONTH_NAMES.index(m.group(1)) + 1
    return periods.month(int(m.group(2)), mo), f"{m.group(1)} {m.group(2)}"


def parse_hfd_sheet(path: Path, sheet: str) -> dict:
    if sheet.endswith("(2)"):
        raise OBRFileError(
            f"{sheet!r} is a duplicate sheet; read the one without '(2)'"
        )
    rows = read_sheet(path, sheet)
    header_i = next(
        (
            i
            for i, r in enumerate(rows[:15])
            if sum(_period_header(c) is not None for c in r[1:]) >= 3
        ),
        None,
    )
    if header_i is None:
        raise OBRFileError(f"HFD {sheet}: no row of year headings")
    cols = {
        j: _period_header(c)
        for j, c in enumerate(rows[header_i])
        if j and _period_header(c)
    }
    period_type = (
        "fiscal_year"
        if any(_FISCAL.match(p) for p in cols.values())
        else "calendar_year"
    )
    vintages, outturn, seen = [], [], {}
    for r in rows[header_i + 1 :]:
        label = norm(r[0])
        if not label:
            continue
        if label.lower().startswith("outturn data"):
            outturn = [
                {"period": p, "value": cell_number(r[j])}
                for j, p in cols.items()
                if cell_number(r[j]) is not None
            ]
            break
        vid = vintage_id(label)
        if vid is None:
            continue
        values = [
            {"period": p, "value": cell_number(r[j])}
            for j, p in cols.items()
            if cell_number(r[j]) is not None
        ]
        if not values:
            continue
        key, nice = vid
        seen[key] = seen.get(key, 0) + 1
        if seen[key] > 1:  # two forecasts dated the same month
            key = f"{key}-{seen[key]}"
        vintages.append(
            {"id": key, "label": label if label != nice else nice, "values": values}
        )
    if not outturn:
        raise OBRFileError(f"HFD {sheet}: no 'Outturn data' row")
    return {
        "sheet": sheet,
        "period_type": period_type,
        "vintages": vintages,
        "outturn_as_at_last_forecast": outturn,
    }


def hfd_sheets(path: Path) -> list[str]:
    return [s for s in sheet_names(path) if not s.endswith("(2)")]


# --- EFO detailed forecast tables ------------------------------------------


def _find_table(path: Path, title: str) -> tuple[str, list[list]]:
    regex = re.compile(rf"^\s*(?:table\s+)?\d+\.\d+[a-z]?:?\s+{title}\s*$", re.I)
    found = []
    for name in sheet_names(path):
        if name.strip().lower() in ("contents", "cover", "notes"):
            continue
        rows = read_sheet(path, name)
        for r in rows[:4]:
            if any(regex.match(norm(c)) for c in r[:4]):
                found.append((name, rows))
                break
    if len(found) != 1:
        raise OBRFileError(
            f"{path.name}: expected one table titled like {title!r}, found {len(found)}"
        )
    return found[0]


def read_efo_column(path: Path, title: str, column: str) -> dict:
    """{"quarters": {"2026-Q4": v}, "years": {"2026": v}, "fiscal": {"2026-27": v},
    "source": "..."} for the first column whose heading matches ``column``."""
    sheet, rows = _find_table(path, title)
    head_regex = re.compile(column, re.I)
    # The period column holds labels like 2026Q1; headings sit above the first one
    pcol = first = None
    for j in range(4):
        for i, r in enumerate(rows):
            if _QUARTER.match(norm(r[j])):
                pcol, first = j, i
                break
        if pcol is not None:
            break
    if pcol is None:
        raise OBRFileError(f"{path.name} {title}: no quarter rows")
    col = heading = None
    for j in range(len(rows[0])):
        if j == pcol:
            continue
        for i in range(first):
            h = norm(rows[i][j])
            if h and head_regex.fullmatch(h):
                col, heading = j, h
                break
        if col is not None:
            break
    if col is None:
        raise OBRFileError(f"{path.name} {title}: no column headed like {column!r}")
    out = {"quarters": {}, "years": {}, "fiscal": {}}
    for r in rows[first:]:
        label, value = r[pcol], cell_number(r[col])
        if value is None:
            continue
        t = norm(label)
        q = _QUARTER.match(t)
        if q:
            out["quarters"][periods.quarter(int(q.group(1)), int(q.group(2)))] = value
            continue
        n = cell_number(label)
        if n is not None and float(n).is_integer() and 1900 < n < 2200:
            out["years"][str(int(n))] = value
        elif _FISCAL.match(t):
            out["fiscal"][t] = value
    out["source"] = f"sheet {sheet}, column {heading!r}"
    return out


def read_efo_row(path: Path, title: str, row_label: str) -> dict:
    """A row-oriented fiscal table (aggregates Table 6.5): {"2026-27": v}."""
    sheet, rows = _find_table(path, title)
    header_i = next(
        (
            i
            for i, r in enumerate(rows[:10])
            if sum(bool(_FISCAL.match(norm(c))) for c in r) >= 3
        ),
        None,
    )
    if header_i is None:
        raise OBRFileError(f"{path.name} {title}: no fiscal-year heading row")
    cols = {j: norm(c) for j, c in enumerate(rows[header_i]) if _FISCAL.match(norm(c))}
    target = [
        r for r in rows[header_i + 1 :] if any(norm(c) == row_label for c in r[:3])
    ]
    if len(target) != 1:
        raise OBRFileError(
            f"{path.name} {title}: expected one row {row_label!r}, found {len(target)}"
        )
    r = target[0]
    return {
        "fiscal": {
            p: cell_number(r[j])
            for j, p in cols.items()
            if cell_number(r[j]) is not None
        },
        "source": f"sheet {sheet}, row {row_label!r}",
    }


def calendar_growth(levels: dict[str, float]) -> dict[str, float]:
    return {
        y: (v / levels[str(int(y) - 1)] - 1) * 100
        for y, v in levels.items()
        if str(int(y) - 1) in levels and levels[str(int(y) - 1)]
    }


def quarterly_growth(levels: dict[str, float]) -> dict[str, float]:
    return {
        q: (v / levels[periods.add_quarters(q, -1)] - 1) * 100
        for q, v in levels.items()
        if periods.add_quarters(q, -1) in levels and levels[periods.add_quarters(q, -1)]
    }


def efo_economy_forecast(path: Path) -> dict:
    """The four forecast-vintage variables and the dial references from one
    EFO economy workbook."""
    gdp = read_efo_column(
        path, r"GDP expenditure components.*chain-linked.*", r"Real GDP"
    )
    cpi = read_efo_column(path, r"Inflation", r"CPI")
    unemp = read_efo_column(path, r"Labour market", r"ILO unemployment rate.*")
    return {
        "gdp": {
            "years": calendar_growth(gdp["years"]),
            "quarters": quarterly_growth(gdp["quarters"]),
            "source": "Table 1.1 " + gdp["source"] + ", growth in the level",
        },
        "cpi": {
            "years": cpi["years"],
            "quarters": cpi["quarters"],
            "source": "Table 1.7 " + cpi["source"],
        },
        "unemployment": {
            "years": unemp["years"],
            "quarters": unemp["quarters"],
            "source": "Table 1.6 " + unemp["source"],
        },
    }


def efo_psnb(path: Path) -> dict:
    row = read_efo_row(path, r"Components of net borrowing", "Net borrowing")
    return {"fiscal": row["fiscal"], "source": "Table 6.5 " + row["source"]}


def load_manifest(obr_dir: Path) -> dict:
    path = obr_dir / "MANIFEST.json"
    return json.loads(path.read_text()) if path.exists() else {"files": []}
