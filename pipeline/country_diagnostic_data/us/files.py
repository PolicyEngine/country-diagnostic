"""Keyless file sources: FHFA house prices and Census Business Formation
Statistics."""

from __future__ import annotations

import csv
import io

FHFA = "https://www.fhfa.gov/hpi/download/monthly/hpi_master.csv"
BFS = "https://www.census.gov/econ/bfs/csv/bfs_monthly.csv"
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


def fetch_fhfa(fetcher) -> list[dict]:
    return parse_fhfa(fetcher.get_text(FHFA, max_age=12 * 3600))


def fetch_bfs(fetcher, series: str) -> list[dict]:
    return parse_bfs(fetcher.get_text(BFS, max_age=12 * 3600), series)
