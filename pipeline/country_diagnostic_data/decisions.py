"""Rate decisions as the data show them: the Bank of England's Bank Rate
(IUDBEDR, daily) and the FOMC's target range (New York Fed, daily).

A decision counts as known only once a daily value dated on or after the day
the new rate takes effect has been read, so a hold counts too (same value,
later date). Bank Rate changes take effect on the day of the announcement
(the Bank's "Date Changed" list uses the announcement dates); an FOMC change
takes effect the next day.
"""

from __future__ import annotations

from bisect import bisect_right
from datetime import date, timedelta

# how far after a decision the effective value is read (covers weekends)
EFFECT_WINDOW_DAYS = 7


def _value_at(points: list[tuple[str, object]], day: str):
    i = bisect_right([p[0] for p in points], day)
    return points[i - 1][1] if i else None


def _shift(day: str, days: int) -> str:
    return (date.fromisoformat(day) + timedelta(days=days)).isoformat()


def _key(v) -> float:
    return v[-1] if isinstance(v, (list, tuple)) else v


def outcome(points: list[tuple[str, object]], day: str, same_day: bool) -> dict | None:
    """``points``: sorted (ISO date, value) for every day, or for every change
    plus the latest day; a value is a rate or a [lower, upper] range."""
    if not points:
        return None
    latest = points[-1][0]
    if (latest < day) if same_day else (latest <= day):
        return None
    if same_day:
        effective = next(d for d, _ in points if d >= day)
        rate, previous = _value_at(points, day), _value_at(points, _shift(day, -1))
    else:
        after = [d for d, _ in points if d > day]
        effective = min(after[0], _shift(day, EFFECT_WINDOW_DAYS))
        rate, previous = _value_at(points, effective), _value_at(points, day)
    if rate is None or previous is None:
        return None
    change = round(_key(rate) - _key(previous), 4)
    return {
        "date": day,
        "effective": effective,
        "rate": list(rate) if isinstance(rate, tuple) else rate,
        "previous": list(previous) if isinstance(previous, tuple) else previous,
        "change": change,
        "decision": "held" if change == 0 else ("raised" if change > 0 else "cut"),
    }


def outcomes(points, days: list[str], same_day: bool) -> list[dict]:
    return [o for d in sorted(days) if (o := outcome(points, d, same_day))]


def merge(previous: list[dict] | None, new: list[dict] | None) -> list[dict]:
    """Decisions already read stay, so a failed fetch loses none."""
    out = {d["date"]: d for d in previous or []}
    out.update({d["date"]: d for d in new or []})
    return [out[k] for k in sorted(out)]


def words(d: dict, unit: str = "%") -> str:
    """'held at 4%', 'cut to 3.50-3.75%'."""
    r = d["rate"]
    shown = f"{r[0]:.2f}-{r[1]:.2f}{unit}" if isinstance(r, list) else f"{r:g}{unit}"
    return {"held": "held at", "raised": "raised to", "cut": "cut to"}[
        d["decision"]
    ] + f" {shown}"
