"""Keyless file sources: FHFA house prices, Census Business Formation
Statistics, and the Department of Labor's weekly unemployment insurance
claims.

The claims report (oui.doleta.gov/unemploy/claims.asp) is a form: a POST with
the first and last year answers with the national weekly figures as XML. Weeks
not yet published are listed with a seasonal factor and no figure."""

from __future__ import annotations

import csv
import io
import xml.etree.ElementTree as ET
from datetime import date, datetime

from ..http import FetchError

FHFA = "https://www.fhfa.gov/hpi/download/monthly/hpi_master.csv"
BFS = "https://www.census.gov/econ/bfs/csv/bfs_monthly.csv"
CLAIMS = "https://oui.doleta.gov/unemploy/wkclaims/report.asp"
CLAIMS_FIRST = 1967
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


def parse_claims(content: bytes) -> dict[str, list[tuple[str, float]]]:
    """{measure: [(week ending, seasonally adjusted number)]}, for the measures
    ``InitialClaims`` and ``ContinuedClaims``."""
    try:
        root = ET.fromstring(content)
    except ET.ParseError as error:
        raise FetchError(f"weekly claims: not the XML report ({error})") from error
    out: dict[str, list[tuple[str, float]]] = {
        "InitialClaims": [],
        "ContinuedClaims": [],
    }
    for week in root.iter("week"):
        try:
            ending = datetime.strptime(week.findtext("weekEnded", ""), "%m/%d/%Y")
        except ValueError as error:
            raise FetchError(f"weekly claims: {error}") from error
        for measure, rows in out.items():
            v = _num(week.findtext(f"{measure}/SA"))
            if v is not None:
                rows.append((ending.date().isoformat(), v))
    for measure, rows in out.items():
        if not rows or min(rows)[0][:7] != f"{CLAIMS_FIRST}-01":
            raise FetchError(f"weekly claims: {measure} is missing or cut short")
    return out


def monthly_mean(rows: list[tuple[str, float]], today: date) -> list[dict]:
    """The mean of the weeks ending in each completed month."""
    by_month: dict[str, list[float]] = {}
    for d, v in rows:
        by_month.setdefault(d[:7], []).append(v)
    current = f"{today.year}-{today.month:02d}"
    return [
        {"period": m, "value": round(sum(v) / len(v), 3), "label": None}
        for m, v in sorted(by_month.items())
        if m < current
    ]


def fetch_claims(fetcher, today: date) -> dict[str, list[tuple[str, float]]]:
    fields = {
        "level": "us",
        "strtdate": str(CLAIMS_FIRST),
        "enddate": str(today.year),
        "filetype": "xml",
    }
    return fetcher.post_form(CLAIMS, fields, parse_claims, max_age=6 * 3600)
