"""Inflation breadth from BEA's PCE detail (NIPA Tables 2.4.4U and 2.4.5U,
monthly, in ``NipaDataM.txt``).

For each month: the 12-month price change of each of the pinned lowest-level
categories (``pipeline/config/us/pce_breadth.yaml``), and the share of
spending in categories above a threshold (or below zero). Weights are each
category's nominal spending in the same month; categories with no price a
year earlier or non-positive spending are left out of that month.
"""

from __future__ import annotations

from pathlib import Path

import yaml

from .. import periods
from .paths import US_PCE_BREADTH_FILE as CONFIG

MEASURES = {
    "above_3": lambda x: x > 3.0,
    "above_4": lambda x: x > 4.0,
    "below_0": lambda x: x < 0.0,
}


def categories(path: Path = CONFIG) -> list[dict]:
    return yaml.safe_load(path.read_text())["categories"]


def wanted(cats: list[dict]) -> set[str]:
    return {c["price"] for c in cats} | {c["nominal"] for c in cats}


def compute(data: dict[str, list[dict]], cats: list[dict], measure: str) -> list[dict]:
    """Monthly spending-weighted shares (percent) for ``measure``."""
    test = MEASURES[measure]
    price = {
        c["price"]: {o["period"]: o["value"] for o in data.get(c["price"], [])}
        for c in cats
    }
    nominal = {
        c["nominal"]: {o["period"]: o["value"] for o in data.get(c["nominal"], [])}
        for c in cats
    }
    months = sorted({p for v in price.values() for p in v})
    out = []
    for m in months:
        prev = periods.add_months(m, -12)
        total = hit = 0.0
        n = 0
        for c in cats:
            p, p0 = price[c["price"]].get(m), price[c["price"]].get(prev)
            w = nominal[c["nominal"]].get(m)
            if p is None or not p0 or w is None or w <= 0:
                continue
            n += 1
            total += w
            if test((p / p0 - 1) * 100):
                hit += w
        if n >= 0.9 * len(cats) and total > 0:
            out.append(
                {
                    "period": m,
                    "value": round(hit / total * 100, 3),
                    "label": f"{n} categories",
                }
            )
    return out
