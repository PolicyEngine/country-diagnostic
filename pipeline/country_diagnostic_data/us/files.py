"""Keyless file sources: FHFA house prices, Census Business Formation
Statistics, University of Michigan expectations and Freddie Mac's mortgage
rate survey."""

from __future__ import annotations

import csv
import io
from datetime import date, datetime

FHFA = "https://www.fhfa.gov/hpi/download/monthly/hpi_master.csv"
BFS = "https://www.census.gov/econ/bfs/csv/bfs_monthly.csv"
UMICH = "https://www.sca.isr.umich.edu/files/tbmpx1px5.csv"
PMMS = "https://www.freddiemac.com/pmms/docs/historicalweeklydata.xlsx"
MONTHS = [
    "jan",
    "feb",
    "mar",
    "apr",
    "may",
    "jun",
    "jul",
    "aug",
    "sep",
    "oct",
    "nov",
    "dec",
]
MONTH_NAMES = [
    "January", "February", "March", "April", "May", "June", "July",
    "August", "September", "October", "November", "December",
]  # fmt: skip


def _num(x) -> float | None:
    try:
        return float(str(x).replace(",", "").strip())
    except (TypeError, ValueError):
        return None


def parse_fhfa(text: str) -> list[dict]:
    """Purchase-only, monthly, United States, seasonally adjusted."""
    out = []
    for r in csv.DictReader(io.StringIO(text)):
        if (
            r["hpi_type"] == "traditional"
            and r["hpi_flavor"] == "purchase-only"
            and r["frequency"] == "monthly"
            and r["place_id"] == "USA"
        ):
            out.append(
                {
                    "period": f"{int(r['yr'])}-{int(r['period']):02d}",
                    "value": _num(r["index_sa"]),
                    "label": None,
                }
            )
    return sorted(out, key=lambda o: o["period"])


def parse_bfs(text: str, series: str) -> list[dict]:
    """Seasonally adjusted (sa = A), all sectors, United States."""
    out = []
    for r in csv.DictReader(io.StringIO(text)):
        if (
            r["sa"] == "A"
            and r["naics_sector"] == "TOTAL"
            and r["series"] == series
            and r["geo"] == "US"
        ):
            for i, m in enumerate(MONTHS):
                v = _num(r.get(m))
                if v is not None:
                    out.append(
                        {
                            "period": f"{int(r['year'])}-{i + 1:02d}",
                            "value": v,
                            "label": None,
                        }
                    )
    return sorted(out, key=lambda o: o["period"])


def parse_umich(text: str, column: str) -> list[dict]:
    out = []
    for r in csv.DictReader(io.StringIO(text)):
        name = (r.get("Month") or "").strip()
        if name not in MONTH_NAMES:
            continue
        out.append(
            {
                "period": f"{int(r['YYYY'])}-{MONTH_NAMES.index(name) + 1:02d}",
                "value": _num(r.get(column)),
                "label": None,
            }
        )
    return sorted(out, key=lambda o: o["period"])


def parse_pmms(rows: list[list], column: str, today: date) -> list[dict]:
    """Monthly averages of the weekly survey, completed months only.
    ``column``: '30' or '15' (fixed-rate term in years)."""
    header_i = next(i for i, r in enumerate(rows) if r and str(r[0]).strip() == "Week")
    j = 1 if column == "30" else 3
    by_month: dict[str, list[float]] = {}
    for r in rows[header_i + 1 :]:
        d = r[0] if r else None
        if isinstance(d, datetime):
            d = d.date()
        if not isinstance(d, date):
            continue
        v = _num(r[j]) if j < len(r) else None
        if v is None:
            continue
        by_month.setdefault(f"{d.year}-{d.month:02d}", []).append(v)
    current = f"{today.year}-{today.month:02d}"
    return [
        {
            "period": m,
            "value": round(sum(v) / len(v), 4),
            "label": f"{len(v)} weekly readings",
        }
        for m, v in sorted(by_month.items())
        if m < current
    ]


def fetch_fhfa(fetcher) -> list[dict]:
    return parse_fhfa(fetcher.get_text(FHFA, max_age=12 * 3600))


def fetch_bfs(fetcher, series: str) -> list[dict]:
    return parse_bfs(fetcher.get_text(BFS, max_age=12 * 3600), series)


def fetch_umich(fetcher, column: str) -> list[dict]:
    return parse_umich(fetcher.get_text(UMICH, max_age=12 * 3600), column)


def fetch_pmms(fetcher, column: str, today: date) -> list[dict]:
    from python_calamine import CalamineWorkbook

    path = fetcher.get_file(PMMS, max_age=12 * 3600)
    wb = CalamineWorkbook.from_path(str(path))
    return parse_pmms(
        wb.get_sheet_by_name(wb.sheet_names[0]).to_python(), column, today
    )
