"""Baseline mean and standard deviation, and z-scores (PLAN.md section 5).

- The default window is 2016-19 (2016-01 to 2019-12); 2015-19 and 2010-19
  are the alternatives under Advanced options.
- SD is the *sample* standard deviation (ddof = 1). The browser must use the
  same convention when it recomputes another window.
- A series needs at least 24 monthly or 8 quarterly transformed observations
  inside the window. If its first observation falls inside the window it is
  flagged "Short baseline: <first year>-19". Below the minimum it is not
  coloured and carries "No pre-2020 baseline".
- A per-row SD floor stops near-constant baselines (Bank Rate, quoted rates)
  from giving extreme z-scores. The colour scale clamps at +/-3.
"""

from __future__ import annotations

import math

from . import periods

WINDOWS = {
    "2016-19": ("2016-01", "2019-12"),
    "2015-19": ("2015-01", "2019-12"),
    "2010-19": ("2010-01", "2019-12"),
}
DEFAULT_WINDOW = "2016-19"
MIN_OBS = {"M": 24, "Q": 8}
CLAMP = 3.0


def _grid_month(period: str, convention: str = "point") -> str | None:
    return periods.to_grid_month(period, convention)


def stats(
    transformed: list[dict],
    frequency: str,
    window: str = DEFAULT_WINDOW,
    sd_floor: float | None = None,
    convention: str = "point",
) -> dict:
    start, end = WINDOWS[window]
    values = []
    first_in = None
    for o in transformed:
        g = _grid_month(o["period"], convention)
        if g is None or o["value"] is None:
            continue
        if start <= g <= end:
            values.append(o["value"])
            if first_in is None:
                first_in = g
    n = len(values)
    freq = "Q" if frequency == "Q" else "M"
    has_before = any(
        o["value"] is not None
        and (_grid_month(o["period"], convention) or "9999") < start
        for o in transformed
    )
    enough = n >= MIN_OBS[freq]
    mean = sum(values) / n if n else None
    sd = math.sqrt(sum((v - mean) ** 2 for v in values) / (n - 1)) if n > 1 else None
    short = bool(enough and not has_before and first_in and first_in > start)
    flags = []
    if not enough:
        flags.append("No pre-2020 baseline")
    elif short:
        flags.append(f"Short baseline: {first_in[:4]}-{end[2:4]}")
    return {
        "window": window,
        "start": start,
        "end": end,
        "mean": _round(mean),
        "sd": _round(sd),
        "n": n,
        "short": short,
        "sd_floor": sd_floor,
        "coloured": enough and sd is not None and (sd > 0 or bool(sd_floor)),
        "flags": flags,
    }


def zscore(value: float | None, base: dict) -> float | None:
    if value is None or not base.get("coloured"):
        return None
    sd = base["sd"] or 0.0
    if base.get("sd_floor"):
        sd = max(sd, base["sd_floor"])
    if sd <= 0:
        return None
    return round((value - base["mean"]) / sd, 2)


def clamp(z: float | None) -> float | None:
    if z is None:
        return None
    return max(-CLAMP, min(CLAMP, z))


def _round(x: float | None, nd: int = 4) -> float | None:
    return None if x is None else round(x, nd)
