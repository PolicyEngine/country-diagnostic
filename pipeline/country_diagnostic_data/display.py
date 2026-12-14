"""Readable period names for the page ("October 2026", "July to September
2026") and the "little changed" rule for change text."""

from __future__ import annotations

from . import periods


def _span(first: str, last: str) -> str:
    y1, m1 = periods.parse_month(first)
    y2, m2 = periods.parse_month(last)
    a, b = periods.MONTH_NAMES[m1 - 1], periods.MONTH_NAMES[m2 - 1]
    if y1 == y2:
        return f"{a} to {b} {y2}"
    return f"{a} {y1} to {b} {y2}"


def period_name(period: str, convention: str = "point", frequency: str = "M") -> str:
    if frequency == "F" or convention == "fiscal_year":
        return period
    if periods.QUARTERLY.match(period):
        end = periods.quarter_end_month(period)
        return _span(periods.add_months(end, -2), end)
    if periods.ANNUAL.match(period):
        return period
    if convention == "middle_month_of_rolling_quarter":
        return _span(periods.add_months(period, -1), periods.add_months(period, 1))
    if convention == "end_month_of_3m_average":
        return _span(periods.add_months(period, -2), period)
    return periods.describe_month(period)


def short_month(period: str) -> str:
    """2026-09 -> 'September 2026'."""
    return periods.describe_month(period)


UNIT_SUFFIX = {"percent": "%", "percent_of_gdp": "% of GDP"}


def format_value(value: float, unit: str, decimals: int) -> str:
    text = f"{value:,.{decimals}f}"
    if unit == "percent":
        return text + "%"
    return text


def change_text(
    value: float,
    previous: float | None,
    previous_period_name: str | None,
    unit: str,
    decimals: int,
    flat_threshold: float = 0.15,
) -> tuple[str, str | None]:
    """('little changed from 3.5% in September 2026', 'little_changed')."""
    if previous is None or previous_period_name is None:
        return "", None
    shown = format_value(previous, unit, decimals)
    diff = value - previous
    if abs(diff) < flat_threshold:
        return (
            f"Little changed from {shown} in {previous_period_name}",
            "little_changed",
        )
    direction = "up" if diff > 0 else "down"
    return f"{direction.capitalize()} from {shown} in {previous_period_name}", direction
