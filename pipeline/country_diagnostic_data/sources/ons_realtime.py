"""ONS's real-time database for GDP (ABMI): every quarter's real GDP as it
stood at each publication since 1961.

One row per quarter ("Q4 2012"), one column per publication ("Jan-13\\nM1"),
split over sheets by publication date ("2004 - 2017", "2018 - "). Before July
2018 ONS published three estimates a quarter, the first (M1, preliminary)
about 25 days after the quarter; since then two, the first about 40 days
after it.

Levels in different columns can be in different price bases, so growth is
only ever worked out within one column.
"""

from __future__ import annotations

import re
from pathlib import Path

from .. import periods
from ..http import Fetcher, FetchError
from .files import resolve_ons_dataset
from .sheets import cell_number, norm, read_sheet, sheet_names

LANDING = "/economy/grossdomesticproductgdp/datasets/realtimedatabaseforukgdpabmi"
SOURCE = "ONS real-time database for GDP (ABMI)"
# The first year the forecast vintages chart draws (the November 1983
# Treasury forecast starts from 1982)
FIRST_YEAR = 1982

SHEET = re.compile(r"^\d{4} ?-( ?\d{4})?$")
QUARTER = re.compile(r"^Q([1-4]) (\d{4})$")
# "Jan-13 M1", "May- 2026 1st", "June-26 QNA", "Sep-26 [2024 prices] QNA"
HEADER = re.compile(r"^([A-Za-z]{3})[a-z]*- ?(\d{4}|\d{2})\b")


def publication_month(header) -> str | None:
    """'Jan-13\\nM1' -> '2013-01'; None for a label that is not a date."""
    m = HEADER.match(norm(header))
    if not m or m.group(1).upper() not in periods.MONTHS:
        return None
    year = int(m.group(2))
    if year < 100:  # the database runs from 1961
        year += 1900 if year > 60 else 2000
    return periods.month(year, periods.MONTHS.index(m.group(1).upper()) + 1)


def parse_columns(path: Path) -> list[dict]:
    """[{published, values {"2012-Q4": £ million}}], in publication order: the
    sheets' and columns' own order, as a few date labels are mistyped."""
    names = [n for n in sheet_names(path) if SHEET.match(n.strip())]
    if not names:
        raise FetchError("GDP real-time database: no sheet of publication dates")
    out = []
    for name in sorted(names):
        rows = read_sheet(path, name)
        header = next(
            (i for i, r in enumerate(rows) if norm(r[0]).startswith("Publication")),
            None,
        )
        if header is None:
            raise FetchError(f"GDP real-time database {name}: no publication dates")
        quarters = [
            (periods.quarter(int(m.group(2)), int(m.group(1))), r)
            for r in rows[header + 1 :]
            if (m := QUARTER.match(norm(r[0])))
        ]
        for j, label in enumerate(rows[header]):
            if j == 0 or not norm(label):
                continue
            values = {q: v for q, r in quarters if (v := cell_number(r[j])) is not None}
            out.append({"published": publication_month(label), "values": values})
    return out


def annual_growth(values: dict[str, float], year: int) -> float | None:
    """The four quarters of ``year`` over the four before, in per cent, from
    one publication's levels; None unless it has all eight."""
    now, before = (
        [values.get(periods.quarter(y, q)) for q in (1, 2, 3, 4)]
        for y in (year, year - 1)
    )
    if None in now or None in before:
        return None
    return (sum(now) / sum(before) - 1) * 100


def first_annual_growth(
    columns: list[dict], first_year: int = FIRST_YEAR
) -> list[dict]:
    """[{period, value, published}]: each year's growth in the first
    publication that has its fourth quarter, to one decimal as ONS states it.

    Years already in the database's first column are left out: when they
    were first published is not known. Any other year whose first publication
    lacks one of the eight quarters, or is not dated in the first half of the
    next year, is an error, so a mistyped label is seen, not a year dropped.
    """
    seen = set(columns[0]["values"]) if columns else set()
    out = []
    for column in columns[1:]:
        new = sorted(q for q in column["values"] if q not in seen)
        seen.update(new)
        for q4 in (q for q in new if q.endswith("-Q4")):
            year = periods.parse_quarter(q4)[0]
            if year < first_year:
                continue
            growth = annual_growth(column["values"], year)
            published = column["published"] or ""
            in_time = f"{year + 1}-01" <= published <= f"{year + 1}-06"
            if growth is None or not in_time:
                raise FetchError(
                    f"GDP real-time database: no first estimate for {year} in the "
                    f"publication dated {published or 'with an unreadable label'}"
                )
            # + 0.0: 2012 was -0.03%, which ONS gave as 0.0%, not -0.0%
            value = round(growth, 1) + 0.0
            out.append({"period": str(year), "value": value, "published": published})
    return out


def fetch_first_annual_growth(fetcher: Fetcher) -> tuple[list[dict], dict, str]:
    """(first_annual_growth rows, release dates, file URL)."""
    url, release = resolve_ons_dataset(fetcher, LANDING)
    rows = first_annual_growth(parse_columns(fetcher.get_file(url)))
    if not rows:
        raise FetchError("GDP real-time database: no first annual estimate found")
    return rows, release, url
