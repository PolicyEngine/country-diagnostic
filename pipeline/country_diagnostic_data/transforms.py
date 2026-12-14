"""Heat-map transforms: every trending level is turned into a growth rate or
a ratio before it is scored (PLAN.md section 5)."""

from __future__ import annotations

from . import periods

TRANSFORM_UNITS = {
    "level": None,  # the series' own unit
    "pct_change_12m": "percent",
    "pct_change_3m_on_3m": "percent",
    "pct_change_4q": "percent",
    "change_12m": None,  # the series' own unit (pp for rates)
    "rolling_12m_sum_pct_gdp": "percent_of_gdp",
    "pct_change_12m_3m_sum": "percent",
    "rolling_12m_sum_pct_change_12m": "percent",
}

TRANSFORM_LABELS = {
    "level": "As published",
    "pct_change_12m": "Percentage change on a year earlier",
    "pct_change_3m_on_3m": "Percentage change, 3 months on the previous 3 months",
    "pct_change_4q": "Percentage change on the same quarter a year earlier",
    "change_12m": "Change on a year earlier",
    "rolling_12m_sum_pct_gdp": "Sum over the latest 12 months, as a percentage of nominal GDP over the same months",
    "pct_change_12m_3m_sum": "Sum over the latest 3 months, percentage change on the same 3 months a year earlier",
    "rolling_12m_sum_pct_change_12m": "Sum over the latest 12 months, percentage change on a year earlier",
}


def _pct(a: float | None, b: float | None) -> float | None:
    if a is None or b is None or b == 0:
        return None
    return (a / b - 1) * 100


def _lagged(values: dict[str, float | None], lag: int, freq: str):
    step = periods.add_months if freq == "M" else periods.add_quarters
    return {p: values.get(step(p, -lag)) for p in values}


def _window_sum(values: dict[str, float | None], p: str, n: int) -> float | None:
    total = 0.0
    for k in range(n):
        v = values.get(periods.add_months(p, -k))
        if v is None:
            return None
        total += v
    return total


def monthly_gdp(
    ngdp_quarterly: list[dict], extend_to: str | None = None
) -> tuple[dict[str, float], str | None]:
    """Quarterly nominal GDP spread evenly over its months. Months after the
    latest quarter (up to ``extend_to``, at most 6 months) hold the latest
    quarter flat; returns the first held month, if any."""
    out: dict[str, float] = {}
    last = None
    for o in ngdp_quarterly:
        if o["value"] is None:
            continue
        end = periods.quarter_end_month(o["period"])
        for k in range(3):
            out[periods.add_months(end, -k)] = o["value"] / 3
        last = end
    held = None
    if last and extend_to and periods.months_between(last, extend_to) > 0:
        n = min(periods.months_between(last, extend_to), 6)
        for k in range(1, n + 1):
            out[periods.add_months(last, k)] = out[last]
        held = periods.add_months(last, 1)
    return out, held


def apply(
    transform: str,
    obs: list[dict],
    frequency: str,
    gdp_monthly: dict[str, float] | None = None,
) -> list[dict]:
    """Transformed observations ``[{period, value, label}]`` (value None where
    the inputs are missing); periods and labels are the input's."""
    values = {o["period"]: o["value"] for o in obs}
    out_values: dict[str, float | None]
    if transform == "level":
        out_values = dict(values)
    elif transform in ("pct_change_12m", "pct_change_4q"):
        lag = 12 if frequency == "M" else 4
        prev = _lagged(values, lag, frequency)
        out_values = {p: _pct(values[p], prev[p]) for p in values}
    elif transform == "change_12m":
        prev = _lagged(values, 12 if frequency == "M" else 4, frequency)
        out_values = {
            p: (values[p] - prev[p])
            if values[p] is not None and prev[p] is not None
            else None
            for p in values
        }
    elif transform == "pct_change_3m_on_3m":
        out_values = {
            p: _pct(
                _window_sum(values, p, 3),
                _window_sum(values, periods.add_months(p, -3), 3),
            )
            for p in values
        }
    elif transform == "pct_change_12m_3m_sum":
        out_values = {
            p: _pct(
                _window_sum(values, p, 3),
                _window_sum(values, periods.add_months(p, -12), 3),
            )
            for p in values
        }
    elif transform == "rolling_12m_sum_pct_change_12m":
        out_values = {
            p: _pct(
                _window_sum(values, p, 12),
                _window_sum(values, periods.add_months(p, -12), 12),
            )
            for p in values
        }
    elif transform == "rolling_12m_sum_pct_gdp":
        if gdp_monthly is None:
            raise ValueError("rolling_12m_sum_pct_gdp needs nominal GDP")
        out_values = {}
        for p in values:
            num = _window_sum(values, p, 12)
            den = _window_sum(gdp_monthly, p, 12)
            out_values[p] = num / den * 100 if num is not None and den else None
    else:
        raise ValueError(f"unknown transform {transform!r}")
    labels = {o["period"]: o.get("label") for o in obs}
    return [
        {"period": p, "value": out_values[p], "label": labels.get(p)}
        for p in sorted(values, key=periods.sort_key)
    ]


def fytd_sum(obs: list[dict]) -> list[dict]:
    """Financial-year-to-date sums of a monthly flow (April to March)."""
    out = []
    running: dict[str, float] = {}
    for o in sorted(obs, key=lambda o: o["period"]):
        fy = periods.fiscal_year_of_month(o["period"])
        if o["value"] is None:
            continue
        running[fy] = running.get(fy, 0.0) + o["value"]
        out.append({"period": o["period"], "value": running[fy], "fiscal_year": fy})
    return out


def match_ratio(num: list[dict], den: list[dict], scale: float = 1.0) -> list[dict]:
    """num / (den * scale) matched on the same period (and label)."""
    d = {o["period"]: o for o in den}
    out = []
    for o in num:
        other = d.get(o["period"])
        if other is None or o["value"] is None or not other["value"]:
            continue
        if o.get("label") and other.get("label") and o["label"] != other["label"]:
            raise ValueError(
                f"label mismatch at {o['period']}: {o['label']!r} vs {other['label']!r}"
            )
        out.append(
            {
                "period": o["period"],
                "value": o["value"] / (other["value"] * scale),
                "label": o.get("label"),
            }
        )
    return out
