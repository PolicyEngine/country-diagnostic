"""Ofgem's energy price cap: the typical dual-fuel bill, paying by Direct Debit.

The source is "Annex 9", the final (levelised) cap rates model, linked from
the cap levels page. The similar "pre-levelised rates model" leaves out the
levelisation allowance added in April 2024, so its figure is a few pounds below
the one Ofgem announces.

Sheet "1c Consumption adjusted levels" works out every cap period at one typical
use, the latest. Sheet "1b" uses the typical use of each time, which Ofgem has
lowered twice, so its history is not on one basis. "Other Payment Method" is
the licence's name for Direct Debit.

Both the file and the figures are found by their labels. Anything missing, or a
latest figure that differs from sheet 1a's headline, raises FetchError: the
series is marked failed and keeps its committed file.
"""

from __future__ import annotations

import html
import re
from datetime import date, datetime
from pathlib import Path
from urllib.parse import urljoin

from .. import periods
from ..http import Fetcher, FetchError
from .sheets import cell_number, norm, read_sheet

PAGE = (
    "https://www.ofgem.gov.uk/energy-regulation/domestic-and-non-domestic/"
    "energy-pricing-rules/energy-price-cap/energy-price-cap-default-tariff-levels"
)
HEADLINE_SHEET = "1a Levelised DTC"
HISTORY_SHEET = "1c Consumption adjusted levels"
DIRECT_DEBIT = "Other Payment Method"
DUAL_FUEL = "Dual fuel (implied)"
INC_VAT = "Total inc VAT"

# The cap began on 1 January 2019, part way through the workbook's "Oct 2018 -
# Mar 2019" column. Ofgem's earlier values are what a cap would have been
FIRST_QUARTER = "2019-Q1"
# A year's bill outside this range is a misread cell (the highest cap was £4,279)
PLAUSIBLE = (500, 10_000)

_MONTHS = {m[:3].title(): i + 1 for i, m in enumerate(periods.MONTHS)}
_LINK = re.compile(r'<a\b[^>]*\bhref="([^"]+\.xlsx)"[^>]*>(.*?)</a>', re.S | re.I)
_MODEL = re.compile(r"levelised cap rates model.*annex 9", re.I)
_LINK_END = re.compile(r"\bto \d{1,2} ([A-Z][a-z]+) (\d{4})")
# "Apr 2023 - June 2023", "Jul 2023 - Sept 2023", "April 2024 - June 2024"
_SPAN = re.compile(r"^([A-Z][a-z]{2})[a-z]* (\d{4}) - ([A-Z][a-z]{2})[a-z]* (\d{4})$")


def latest_model_link(page: str) -> tuple[str, str]:
    """(URL, last month covered) of the newest final cap model on the page."""
    found = []
    for href, inner in _LINK.findall(page):
        text = norm(html.unescape(re.sub(r"<[^>]+>", " ", inner)))
        end = _LINK_END.search(text)
        if _MODEL.search(text) and end and end[1][:3] in _MONTHS:
            month = periods.month(int(end[2]), _MONTHS[end[1][:3]])
            found.append((month, urljoin(PAGE, html.unescape(href))))
    if not found:
        raise FetchError("Ofgem: no 'Final levelised cap rates model (Annex 9)' link")
    month, url = max(found, key=lambda f: f[0])
    return url, month


def _span(text) -> tuple[str, str] | None:
    """'Jul 2023 - Sept 2023' -> ('2023-07', '2023-09')."""
    m = _SPAN.match(norm(text))
    if not m or m[1] not in _MONTHS or m[3] not in _MONTHS:
        return None
    return (
        periods.month(int(m[2]), _MONTHS[m[1]]),
        periods.month(int(m[4]), _MONTHS[m[3]]),
    )


def _row(rows: list[list], start: int, col: int, label: str, sheet: str) -> int:
    """The first row from ``start`` with ``label`` in column ``col``."""
    for i in range(start, len(rows)):
        if norm(rows[i][col]) == label:
            return i
    raise FetchError(f"Ofgem {sheet}: no {label!r} row")


def _label_column(rows: list[list], label: str, sheet: str) -> int:
    for r in rows:
        for j, cell in enumerate(r):
            if norm(cell) == label:
                return j
    raise FetchError(f"Ofgem {sheet}: no {label!r}")


def _column(row: list, label: str, sheet: str) -> int:
    col = next((j for j, cell in enumerate(row) if norm(cell) == label), None)
    if col is None:
        raise FetchError(f"Ofgem {sheet}: no {label!r} column")
    return col


def parse_headline(path: Path) -> tuple[tuple[str, str], float]:
    """Sheet 1a: the current cap period, and its Direct Debit dual-fuel level."""
    sheet = HEADLINE_SHEET
    rows = read_sheet(path, sheet)
    col = _label_column(rows, DIRECT_DEBIT, sheet)
    at = _row(rows, 0, col, "28AD Charge Restriction Period:", sheet)
    span = next((s for s in map(_span, rows[at]) if s), None)
    if span is None:
        raise FetchError(f"Ofgem {sheet}: no cap period")
    block = _row(rows, 0, col, DIRECT_DEBIT, sheet)
    head = _row(rows, block, col, "Charge Restriction Region", sheet)
    dual = _column(rows[head], DUAL_FUEL, sheet)
    # Under it, "Nil kWh" and then the bill at typical ("benchmark") use
    use = next(
        (
            j
            for j in range(dual, len(rows[head]))
            if "benchm" in norm(rows[head + 1][j])
        ),
        None,
    )
    if use is None:
        raise FetchError(f"Ofgem {sheet}: no dual-fuel column at typical use")
    # Some editions add the rate: "GB average, inc VAT (at 5%)"
    total = next(
        (
            i
            for i in range(head, len(rows))
            if norm(rows[i][col]).startswith("GB average, inc VAT")
        ),
        None,
    )
    if total is None:
        raise FetchError(f"Ofgem {sheet}: no 'GB average, inc VAT' row")
    value = cell_number(rows[total][use])
    if value is None:
        raise FetchError(f"Ofgem {sheet}: the headline level is blank")
    return span, value


def parse_history(path: Path) -> tuple[list[tuple[str, str, float]], dict[str, float]]:
    """Sheet 1c: [(first month, last month, £ a year)] for each cap period, and
    the typical use behind every one of them, in kWh a year."""
    sheet = HISTORY_SHEET
    rows = read_sheet(path, sheet)
    col = _label_column(rows, DIRECT_DEBIT, sheet)
    kwh = {}
    for fuel, label in (("electricity", "Electricity: Single-rate"), ("gas", "Gas")):
        # The column beside the label is the one the tables below use
        mwh = cell_number(rows[_row(rows, 0, col, label, sheet)][col + 1])
        if mwh is None:
            raise FetchError(f"Ofgem {sheet}: no typical use for {fuel}")
        kwh[fuel] = round(mwh * 1000)

    block = _row(rows, 0, col, DIRECT_DEBIT, sheet)
    fuels = next((r for r in rows[block + 1 :] if any(norm(c) for c in r)), rows[block])
    dual = _column(fuels, DUAL_FUEL, sheet)
    head = _row(rows, block, dual, "Typical consumption", sheet)
    total = _row(rows, head, dual, INC_VAT, sheet)
    # Not the total of the next payment method's table
    following = next(
        (i for i in range(head, len(rows)) if norm(rows[i][col]) == "Standard Credit"),
        len(rows),
    )
    if total > following:
        raise FetchError(f"Ofgem {sheet}: no {INC_VAT!r} row for Direct Debit")
    out = []
    for j in range(dual + 1, len(rows[head])):
        label = norm(rows[head][j])
        if not label:
            continue
        span, value = _span(label), cell_number(rows[total][j])
        if span is None:
            raise FetchError(f"Ofgem {sheet}: unknown cap period {label!r}")
        if value is None:
            raise FetchError(f"Ofgem {sheet}: no level for {label}")
        out.append((*span, value))
    if not out:
        raise FetchError(f"Ofgem {sheet}: no cap periods")
    return out, kwh


def quarterly(caps: list[tuple[str, str, float]]) -> list[dict]:
    """Each cap's level in every quarter it covers, from January 2019. The
    label is the cap period itself, in the form the page reads ("2019 APR-SEP")."""
    out = []
    for start, end, value in caps:
        if not PLAUSIBLE[0] <= value <= PLAUSIBLE[1]:
            raise FetchError(f"Ofgem: implausible cap {value} for {start} to {end}")
        first_month = max(start, "2019-01")
        year, month = periods.parse_month(first_month)
        label = (
            f"{year} {periods.MONTHS[month - 1]}-"
            f"{periods.MONTHS[periods.parse_month(end)[1] - 1]}"
        )
        quarter = periods.quarter_of_month(start)
        while quarter <= periods.quarter_of_month(end):
            if quarter >= FIRST_QUARTER:
                out.append(
                    {"period": quarter, "value": round(value, 2), "label": label}
                )
            quarter = periods.add_quarters(quarter, 1)
    expected = FIRST_QUARTER
    for o in out:
        if o["period"] != expected:
            raise FetchError(f"Ofgem: {o['period']} where {expected} was expected")
        expected = periods.add_quarters(expected, 1)
    return out


def published_on(path: Path) -> str | None:
    """The newest date in the front sheet's version table."""
    dates = [
        (c.date() if isinstance(c, datetime) else c).isoformat()
        for r in read_sheet(path, "Front sheet")
        for c in r
        if isinstance(c, date)
    ]
    return max(dates, default=None)


def fetch_cap(fetcher: Fetcher, today: date) -> dict:
    """The series, its release date, its file and a note on the typical use."""
    url, last_month = latest_model_link(fetcher.get_text(PAGE))
    path = fetcher.get_file(url)
    caps, kwh = parse_history(path)
    span, headline = parse_headline(path)
    start, end, latest = caps[-1]
    if (start, end) != span or abs(latest - headline) > 0.5:
        raise FetchError(
            f"Ofgem: sheet 1c ends at {start} to {end}, £{latest:.2f}, but sheet 1a "
            f"has {span[0]} to {span[1]}, £{headline:.2f}"
        )
    if end != last_month:
        raise FetchError(f"Ofgem: the file ends in {end}, its link says {last_month}")
    if periods.period_end_date(end) < today:
        raise FetchError(f"Ofgem: no cap on the page for a period after {end}")
    return {
        "observations": quarterly(caps),
        "release": {"last_release": published_on(path), "next_release": None},
        "source_file": url,
        "notes": [
            f"Every value uses today's typical use: {kwh['electricity']:,} kWh of "
            f"electricity and {kwh['gas']:,} kWh of gas a year."
        ],
    }
