"""The US registry (pipeline/config/us/series.yaml): the UK loader plus the
tab and group lists, which the US file carries in its header."""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path

import yaml

from .. import registry as uk_registry
from .paths import US_REGISTRY_FILE


@dataclass
class USRegistry(uk_registry.Registry):
    tabs: list[str] | None = None
    tab_labels: dict | None = None
    groups: dict | None = None
    heatmap_tabs: list[str] | None = None
    public_finances_ids: list[str] | None = None
    dial_mark_ids: list[str] | None = None
    folded_groups: dict | None = None


def load(path: Path = US_REGISTRY_FILE) -> USRegistry:
    raw = yaml.safe_load(Path(path).read_text())
    base = uk_registry.load(path)
    return USRegistry(
        series=base.series,
        excluded=base.excluded,
        baseline=base.baseline,
        tabs=raw["tabs"],
        tab_labels=raw["tab_labels"],
        groups=raw["groups"],
        heatmap_tabs=raw["heatmap_tabs"],
        public_finances_ids=raw.get("public_finances_ids", []),
        dial_mark_ids=raw.get("dial_mark_ids", []),
        folded_groups=raw.get("folded_groups", {}),
    )


def in_downloads(s) -> bool:
    return s.extra.get("downloads", True) is not False


def required_key(s) -> str | None:
    return s.extra.get("requires_key")
