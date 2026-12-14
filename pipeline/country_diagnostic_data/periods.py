"""Period codes used in every output file.

- monthly ``YYYY-MM``
- quarterly ``YYYY-Qn``
- calendar year ``YYYY``
- fiscal year ``YYYY-YY`` (April to March, e.g. ``2026-27``)

The heat map lays every observation on a monthly grid: a quarter sits in its
last month, and a rolling 3-month window that ONS dates by its middle month
(Labour Force Survey, vacancies) sits in the window's last month.
"""

from __future__ import annotations

import re
from datetime import date

MONTHS = [
    "JAN",
    "FEB",
    "MAR",
    "APR",
    "MAY",
    "JUN",
    "JUL",
    "AUG",
    "SEP",
    "OCT",
    "NOV",
    "DEC",
]
MONTH_NAMES = [
    "January",
    "February",
    "March",
    "April",
    "May",
    "June",
    "July",
    "August",
    "September",
    "October",
    "November",
    "December",
]

MONTHLY = re.compile(r"^(\d{4})-(\d{2})$")
QUARTERLY = re.compile(r"^(\d{4})-Q([1-4])$")
ANNUAL = re.compile(r"^(\d{4})$")
FISCAL = re.compile(r"^(\d{4})-(\d{2})$")


def month(year: int, m: int) -> str:
    return f"{year:04d}-{m:02d}"


def parse_month(period: str) -> tuple[int, int]:
    m = MONTHLY.match(period)
    if not m:
        raise ValueError(f"not a monthly period: {period!r}")
    return int(m.group(1)), int(m.group(2))


def add_months(period: str, n: int) -> str:
    y, m = parse_month(period)
    idx = y * 12 + (m - 1) + n
    return month(idx // 12, idx % 12 + 1)


def months_between(a: str, b: str) -> int:
    """b - a in months."""
    ya, ma = parse_month(a)
    yb, mb = parse_month(b)
    return (yb * 12 + mb) - (ya * 12 + ma)


def quarter(year: int, q: int) -> str:
    return f"{year:04d}-Q{q}"


def parse_quarter(period: str) -> tuple[int, int]:
    m = QUARTERLY.match(period)
    if not m:
        raise ValueError(f"not a quarterly period: {period!r}")
    return int(m.group(1)), int(m.group(2))


def add_quarters(period: str, n: int) -> str:
    y, q = parse_quarter(period)
    idx = y * 4 + (q - 1) + n
    return quarter(idx // 4, idx % 4 + 1)


def quarter_of_month(period: str) -> str:
    y, m = parse_month(period)
    return quarter(y, (m - 1) // 3 + 1)


def quarter_end_month(period: str) -> str:
    y, q = parse_quarter(period)
    return month(y, q * 3)


def fiscal_year_of_month(period: str) -> str:
    """2026-10 -> 2026-27; 2027-02 -> 2026-27."""
    y, m = parse_month(period)
    start = y if m >= 4 else y - 1
    return f"{start}-{str(start + 1)[-2:]}"


def to_grid_month(period: str, convention: str) -> str | None:
    """The heat-map column (a month) an observation belongs in."""
    if QUARTERLY.match(period):
        return quarter_end_month(period)
    if MONTHLY.match(period):
        if convention == "middle_month_of_rolling_quarter":
            return add_months(period, 1)
        return period
    return None


def period_end_date(period: str, frequency: str | None = None) -> date:
    """Last day of the period (for staleness)."""
    if frequency == "F":
        return date(int(period[:4]) + 1, 3, 31)
    if QUARTERLY.match(period):
        period = quarter_end_month(period)
    if MONTHLY.match(period):
        y, m = parse_month(period)
        nxt = date(y + (m // 12), m % 12 + 1, 1)
        return date.fromordinal(nxt.toordinal() - 1)
    if ANNUAL.match(period):
        return date(int(period), 12, 31)
    raise ValueError(period)


def ons_month_label(period: str) -> str:
    """2026-10 -> '2026 OCT'."""
    y, m = parse_month(period)
    return f"{y} {MONTHS[m - 1]}"


def describe_month(period: str) -> str:
    """2026-10 -> 'October 2026'."""
    y, m = parse_month(period)
    return f"{MONTH_NAMES[m - 1]} {y}"


def sort_key(period: str, frequency: str | None = None) -> tuple:
    """Chronological key. Fiscal years (``2011-12``) look like months, so a
    fiscal series must pass ``frequency="F"``."""
    if frequency == "F":
        m = FISCAL.match(period)
        if not m:
            raise ValueError(period)
        return (int(m.group(1)) + 1, 3, 3)
    if QUARTERLY.match(period):
        y, q = parse_quarter(period)
        return (y, q * 3, 0)
    if MONTHLY.match(period):
        y, m = parse_month(period)
        return (y, m, 1)
    if ANNUAL.match(period):
        return (int(period), 12, 2)
    raise ValueError(period)
