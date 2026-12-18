"""What a refresh run changed, for the commit the refresh workflow makes.

``kind``: "data" when any data file under public/data changed; "checked" when
only manifest.json and calendar.json changed (the daily "checked" stamp and
release statuses); "none" when nothing changed.

``message``: "Data refresh: CPI October 2026 → November 2026; Labour market
…", one entry per release topic (or series, for sources without a release
calendar) whose latest period moved, read from the series files against HEAD.
"""

from __future__ import annotations

import json
import subprocess

from . import registry as reg
from .calendar import GOVUK_TOPICS, ONS_TOPICS, series_for
from .paths import PUBLIC_DATA, REPO_ROOT

DATA_PREFIX = "public/data/"
UK_PREFIX = "public/data/uk/"
STAMP_FILES = {"public/data/uk/manifest.json", "public/data/uk/calendar.json"}


def _git(*args: str) -> str:
    return subprocess.run(
        ["git", *args], cwd=REPO_ROOT, capture_output=True, text=True, check=True
    ).stdout


def changed_paths() -> list[str]:
    """Paths under public/data that differ from HEAD, including new files."""
    out = []
    for line in _git(
        "status", "--porcelain", "--untracked-files=all", "--", DATA_PREFIX
    ).splitlines():
        path = line[3:].strip()
        if " -> " in path:
            path = path.split(" -> ", 1)[1]
        out.append(path.strip('"'))
    return sorted(set(out))


def kind(paths: list[str]) -> str:
    if not paths:
        return "none"
    if set(paths) <= STAMP_FILES:
        return "checked"
    return "data"


def _at_head(rel: str) -> dict | None:
    try:
        return json.loads(_git("show", f"HEAD:{rel}"))
    except (subprocess.CalledProcessError, ValueError):
        return None


def topic_of() -> dict[str, str]:
    """series id -> the release label it belongs to."""
    r = reg.load()
    out: dict[str, str] = {}
    for topic in ONS_TOPICS + GOVUK_TOPICS:
        label = "Quarterly GDP" if topic["label"].startswith("GDP ") else topic["label"]
        for sid in series_for(topic, r):
            out.setdefault(sid, label)
    return out


def moves(paths: list[str]) -> list[tuple[str, str, str]]:
    """(label, old period, new period) for each topic whose series moved on,
    taking the first moved series of each topic."""
    topics = topic_of()
    r = reg.load()
    seen: dict[str, tuple[str, str, str]] = {}
    for s in r.series:
        rel = f"{UK_PREFIX}series/{s.id}.json"
        if rel not in paths:
            continue
        new = json.loads((PUBLIC_DATA / "series" / f"{s.id}.json").read_text())
        old = _at_head(rel) or {}
        if new.get("data_through") == old.get("data_through"):
            continue
        label = topics.get(s.id, s.short_label)
        seen.setdefault(
            label,
            (
                label,
                old.get("data_through_label") or "",
                new.get("data_through_label") or new.get("data_through") or "?",
            ),
        )
    return list(seen.values())


def _span(old: str, new: str) -> str:
    """'October 2026 → November 2026' as 'October → November 2026'."""
    if not old:
        return f"(new series, to {new})"
    o, n = old.rsplit(" ", 1), new.rsplit(" ", 1)
    if len(o) == 2 and len(n) == 2 and o[1] == n[1] and o[1].isdigit():
        return f"{o[0]} → {new}"
    return f"{old} → {new}"


def message(paths: list[str], today: str) -> str:
    k = kind(paths)
    if k == "none":
        return ""
    if k == "checked":
        return f"Data check {today}: no new data"
    moved = moves(paths)
    if not moved:
        series = [p for p in paths if p.startswith(f"{DATA_PREFIX}series/")]
        return (
            f"Data refresh: revisions to {len(series)} series"
            if series
            else "Data refresh: derived files updated"
        )
    parts = [f"{label} {_span(old, new)}" for label, old, new in moved]
    head = "; ".join(parts[:4]) + (
        f"; and {len(parts) - 4} more" if len(parts) > 4 else ""
    )
    return f"Data refresh: {head}"
