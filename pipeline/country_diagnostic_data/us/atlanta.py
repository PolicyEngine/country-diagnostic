"""Federal Reserve Bank of Atlanta: the Wage Growth Tracker, the median
12-month change in the hourly wage of the same people, as a 3-month moving
average (not adjusted for inflation).

The workbook's address comes from the tracker's page on every run, since the
Bank has moved the file before. Its ``data_overall`` sheet has a title row
that says the figures are 3-month moving averages, a header row and a row a
month from January 1997. A month the Bank could not compute holds ``.``
(October 2025 and October 2026, after the 2025 federal shutdown): it stays in
the series with no value.
"""

from __future__ import annotations

import html
import re
from datetime import date, datetime
from urllib.parse import urljoin, urlparse

from ..http import FetchError

PAGE = "https://www.atlantafed.org/research-and-data/data/wage-growth-tracker"
HOST = "www.atlantafed.org"
FILE = re.compile(r"/wage-growth-data[^/]*\.xlsx$", re.I)
SHEET = "data_overall"
COLUMN = "Overall"  # all workers, unweighted: the Bank's headline figure
AVERAGE = "3-month moving average"
MISSING = {"", ".", None}


def workbook_url(page: str) -> str:
    """The data workbook's address, from the links on the tracker's page."""
    links = {
        urljoin(PAGE, html.unescape(h))
        for h in re.findall(r"""href\s*=\s*["']([^"']+)["']""", page)
    }
    found = sorted(
        u for u in links if urlparse(u).netloc == HOST and FILE.search(urlparse(u).path)
    )
    if len(found) != 1:
        raise FetchError(
            f"expected one wage-growth-data workbook linked from {PAGE}, found {found}"
        )
    return found[0]


def parse(rows: list[list]) -> list[dict]:
    header_i = next(
        (i for i, r in enumerate(rows) if COLUMN in [str(c).strip() for c in r]), None
    )
    if header_i is None:
        raise FetchError(f"no {COLUMN!r} column in the {SHEET} sheet")
    title = " ".join(str(c) for r in rows[:header_i] for c in r)
    if AVERAGE not in title.lower():
        raise FetchError(f"the {SHEET} sheet no longer says {AVERAGE!r}")
    j = [str(c).strip() for c in rows[header_i]].index(COLUMN)
    out = []
    for r in rows[header_i + 1 :]:
        month, value = r[0], r[j] if j < len(r) else None
        if isinstance(value, str):
            value = value.strip()
        if not isinstance(month, (date, datetime)):
            if value in MISSING:
                continue  # a blank row or a footnote
            raise FetchError(f"{SHEET}: a value with no month ({month!r}: {value!r})")
        if value in MISSING:
            value = None
        elif isinstance(value, bool) or not isinstance(value, (int, float)):
            raise FetchError(f"{SHEET}: {month:%Y-%m} is {value!r}, not a number")
        out.append(
            {
                "period": f"{month.year}-{month.month:02d}",
                "value": None if value is None else float(value),
                "label": None,
            }
        )
    return sorted(out, key=lambda o: o["period"])


def fetch(fetcher) -> list[dict]:
    from python_calamine import CalamineWorkbook

    path = fetcher.get_file(workbook_url(fetcher.get_text(PAGE)))
    wb = CalamineWorkbook.from_path(str(path))
    if SHEET not in wb.sheet_names:
        raise FetchError(f"no {SHEET!r} sheet in the workbook: {wb.sheet_names}")
    return parse(wb.get_sheet_by_name(SHEET).to_python())
