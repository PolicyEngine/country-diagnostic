"""Survey of Professional Forecasters (Federal Reserve Bank of Philadelphia),
``medianLevel.xlsx``: one row per quarterly survey (YEAR, QUARTER) and, per
variable sheet, quarterly columns 1-6 (1 = the quarter before the survey)
and annual columns A, B, C, D (the survey year and the years after).

What the annual columns are (SPF documentation):
- RGDP: annual-average levels (chained dollars of the base year at the time).
- UNEMP: annual-average rates.
- CPI, PCE: fourth quarter on fourth quarter rates (not annual averages).

The survey is published in the middle month of each quarter, so a survey is
identified by that month (2026 Q4 -> ``2026-11``).
"""

from __future__ import annotations

import hashlib

URL = (
    "https://www.philadelphiafed.org/-/media/frbp/assets/surveys-and-data/"
    "survey-of-professional-forecasters/historical-data/medianlevel.xlsx"
)
SURVEY_MONTH = {1: "02", 2: "05", 3: "08", 4: "11"}


def _num(x) -> float | None:
    if isinstance(x, (int, float)):
        return float(x)
    try:
        return float(str(x).strip())
    except ValueError:
        return None


def parse_sheet(rows: list[list], var: str) -> list[dict]:
    header = [str(h).strip() for h in rows[0]]
    out = []
    for r in rows[1:]:
        if not r or _num(r[0]) is None or _num(r[1]) is None:
            continue
        year, q = int(_num(r[0])), int(_num(r[1]))
        cols = {h: _num(r[i]) if i < len(r) else None for i, h in enumerate(header)}
        out.append(
            {
                "id": f"{year}-{SURVEY_MONTH[q]}",
                "year": year,
                "quarter": q,
                "label": f"{year} Q{q} survey",
                "quarterly": [cols.get(f"{var}{k}") for k in range(1, 7)],
                "annual": [cols.get(f"{var}{c}") for c in "ABCD"],
            }
        )
    return out


def fetch(fetcher, sheets=("RGDP", "UNEMP", "CPI", "PCE")) -> dict:
    from python_calamine import CalamineWorkbook

    raw = fetcher.get_bytes(URL, max_age=24 * 3600)
    path = fetcher.get_file(URL, max_age=24 * 3600)
    wb = CalamineWorkbook.from_path(str(path))
    return {
        "sha256": hashlib.sha256(raw).hexdigest(),
        "sheets": {
            s: parse_sheet(wb.get_sheet_by_name(s).to_python(), s) for s in sheets
        },
    }
