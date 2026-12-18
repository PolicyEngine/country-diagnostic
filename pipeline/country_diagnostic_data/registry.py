"""The series registry (pipeline/config/series.yaml)."""

from __future__ import annotations

from dataclasses import dataclass, field
from pathlib import Path

import yaml

from .paths import REGISTRY_FILE

TABS = ["prices", "jobs", "pay", "growth", "money_housing", "public_finances"]
TAB_LABELS = {
    "prices": "Prices",
    "jobs": "Jobs",
    "pay": "Pay and incomes",
    "growth": "Growth and spending",
    "money_housing": "Money and housing",
    "public_finances": "Public finances",
    "households": "Households",
}
# Heat-map groups in page order (PLAN.md section 4; src/utils/views.js)
GROUPS = {
    "prices": [
        "Headline",
        "Underlying",
        "Essentials",
        "Pipeline",
        "Expectations",
        "Who it hits",
    ],
    "jobs": ["Employment", "Unemployment", "Inactivity", "Tightness"],
    "pay": ["Earnings", "Real pay", "Minimum wage", "Household income"],
    "growth": ["Output", "Spending", "Business"],
    "money_housing": ["Rates", "Mortgages", "Credit and saving", "Housing"],
    "public_finances": ["Borrowing", "Debt", "Receipts"],
}


# The values of a series' `good` field
GOOD = ("higher", "lower", "neutral")


@dataclass
class Series:
    id: str
    plan_id: str | None
    tab: str | None
    group: str | None
    label: str
    short_label: str
    unit: str
    decimals: int
    frequency: str
    period_convention: str
    transform: str
    heatmap: bool
    source: dict
    hard_bounds: list | None = None
    sd_floor: float | None = None
    first_published: bool = False
    dial: str | None = None
    # Which way counts as better for the heat map's and dials' colours:
    # "higher", "lower" or "neutral" (neither; the colour only says above or
    # below the baseline average). Required for every heat-map or dial series
    good: str | None = None
    release_frequency: str | None = None
    typical_lag: str | None = (
        None  # plan.yaml data_sources[].typical_lag, e.g. "~4-5 weeks"
    )
    extra: dict = field(default_factory=dict)


@dataclass
class Registry:
    series: list[Series]
    excluded: list[dict]
    baseline: dict

    def get(self, sid: str) -> Series:
        for s in self.series:
            if s.id == sid:
                return s
        raise KeyError(sid)

    @property
    def ids(self) -> list[str]:
        return [s.id for s in self.series]


def load(path: Path = REGISTRY_FILE) -> Registry:
    raw = yaml.safe_load(Path(path).read_text())
    known = set(Series.__dataclass_fields__) - {"extra"}
    series = []
    for item in raw["series"]:
        kwargs = {k: v for k, v in item.items() if k in known}
        extra = {k: v for k, v in item.items() if k not in known}
        series.append(Series(**kwargs, extra=extra))
    bad = [
        f"{s.id}: good={s.good!r}"
        for s in series
        if (s.good is not None or s.heatmap or s.dial) and s.good not in GOOD
    ]
    if bad:
        raise ValueError(
            f"heat-map and dial series need good: higher, lower or neutral: {bad}"
        )
    ids = [s.id for s in series]
    dupes = {i for i in ids if ids.count(i) > 1}
    if dupes:
        raise ValueError(f"duplicate series ids: {sorted(dupes)}")
    return Registry(
        series=series,
        excluded=raw.get("excluded", []),
        baseline=raw.get("baseline", {}),
    )
