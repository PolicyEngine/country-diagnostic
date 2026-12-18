"""What a refresh run changed, for the commit the refresh workflow makes.

``kind``: "data" when any data file under public/data changed; "checked" when
only manifest.json and calendar.json changed (the daily "checked" stamp and
release statuses); "none" when nothing changed. For the US, "checked" also
covers files whose values are the same as before and only their stamps or
release dates moved (``_us_quiet``).

``message``: "Data refresh: CPI October 2026 → November 2026; Labour market
…", one entry per release topic (or series, for sources without a release
calendar) whose latest period moved, read from the series files against HEAD.
US commits say "Data update (US): …" and "Data check (US) <date>: …".
"""

from __future__ import annotations

import json
import subprocess
from datetime import date

from . import registry as reg
from .calendar import GOVUK_TOPICS, ONS_TOPICS, series_for
from .paths import PUBLIC_DATA, REPO_ROOT, US_PUBLIC_DATA

DATA_PREFIX = "public/data/"
UK_PREFIX = "public/data/uk/"
STAMP_FILES = {"public/data/uk/manifest.json", "public/data/uk/calendar.json"}
US_PREFIX = "public/data/us/"
US_STAMP_FILES = {f"{US_PREFIX}manifest.json", f"{US_PREFIX}calendar.json"}
# Written from the series files, so they hold no change of their own
US_DERIVED_FILES = {f"{US_PREFIX}all-data.xlsx", f"{US_PREFIX}all-data.csv.zip"}
# Keys that move without the data moving: run stamps, the dates of a series'
# last and next release, and the wording of a fetch error
US_QUIET_KEYS = {
    "as_of", "checked", "content_hash", "fetched_at", "generated_at", "release",
    "status_note", "updated",
}  # fmt: skip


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


def _us_quiet(rel: str) -> bool:
    """Whether a changed US file says nothing new: a stamp file, a download
    made from the series files, or a JSON file equal to HEAD's apart from
    ``US_QUIET_KEYS``."""
    if rel in US_STAMP_FILES or rel in US_DERIVED_FILES:
        return True
    path = REPO_ROOT / rel
    old = _at_head(rel)
    if not rel.startswith(US_PREFIX) or old is None or not path.exists():
        return False

    def strip(x):
        if isinstance(x, dict):
            return {k: strip(v) for k, v in x.items() if k not in US_QUIET_KEYS}
        return [strip(v) for v in x] if isinstance(x, list) else x

    return strip(old) == strip(json.loads(path.read_text()))


def kind(paths: list[str], country: str = "uk") -> str:
    if not paths:
        return "none"
    if country == "us":
        return "checked" if all(_us_quiet(p) for p in paths) else "data"
    if all(p in STAMP_FILES or _same_hash(p) for p in paths):
        return "checked"
    return "data"


def _same_hash(rel: str) -> bool:
    """A UK JSON file rewritten with the content hash it has at HEAD: only
    dates moved (Bank Rate's latest day, build.write_quiet)."""
    path = REPO_ROOT / rel
    if not rel.endswith(".json") or not path.exists():
        return False
    old, new = _at_head(rel), json.loads(path.read_text())
    return (
        old is not None
        and old != new
        and old.get("content_hash") is not None
        and old.get("content_hash") == new.get("content_hash")
    )


def _at_head(rel: str) -> dict | None:
    try:
        return json.loads(_git("show", f"HEAD:{rel}"))
    except (subprocess.CalledProcessError, ValueError):
        return None


def topic_of(country: str = "uk") -> dict[str, str]:
    """series id -> the release label it belongs to."""
    if country == "us":
        from .us.calendar import series_labels

        return series_labels()
    r = reg.load()
    out: dict[str, str] = {}
    for topic in ONS_TOPICS + GOVUK_TOPICS:
        label = "Quarterly GDP" if topic["label"].startswith("GDP ") else topic["label"]
        for sid in series_for(topic, r):
            out.setdefault(sid, label)
    return out


def _registry(country: str):
    if country == "us":
        from .us.registry import load

        return load()
    return reg.load()


def moves(paths: list[str], country: str = "uk") -> list[tuple[str, str, str]]:
    """(label, old period, new period) for each topic whose series moved on,
    taking the first moved series of each topic."""
    topics = topic_of(country)
    r = _registry(country)
    prefix, data_dir = (
        (US_PREFIX, US_PUBLIC_DATA) if country == "us" else (UK_PREFIX, PUBLIC_DATA)
    )
    seen: dict[str, tuple[str, str, str]] = {}
    for s in r.series:
        rel = f"{prefix}series/{s.id}.json"
        if rel not in paths:
            continue
        new = json.loads((data_dir / "series" / f"{s.id}.json").read_text())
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


def new_decisions(paths: list[str], country: str = "uk") -> list[str]:
    """'Bank Rate decision 17 December 2026: held at 4%' for each rate
    decision a series file holds now and did not at HEAD."""
    from .decisions import words

    prefix = US_PREFIX if country == "us" else UK_PREFIX
    name = "FOMC decision" if country == "us" else "Bank Rate decision"
    seen: dict[str, str] = {}
    for rel in paths:
        if not (rel.startswith(f"{prefix}series/") and rel.endswith(".json")):
            continue
        path = REPO_ROOT / rel
        if not path.exists():
            continue
        had = {d["date"] for d in (_at_head(rel) or {}).get("decisions") or []}
        for d in json.loads(path.read_text()).get("decisions") or []:
            if d["date"] not in had:
                day = date.fromisoformat(d["date"])
                when = f"{day.day} {day.strftime('%B %Y')}"
                seen.setdefault(d["date"], f"{name} {when}: {words(d)}")
    return [seen[k] for k in sorted(seen)]


def _span(old: str, new: str) -> str:
    """'October 2026 → November 2026' as 'October → November 2026'."""
    if not old:
        return f"(new series, to {new})"
    o, n = old.rsplit(" ", 1), new.rsplit(" ", 1)
    if len(o) == 2 and len(n) == 2 and o[1] == n[1] and o[1].isdigit():
        return f"{o[0]} → {new}"
    return f"{old} → {new}"


def _us_revised(rel: str) -> bool:
    """Whether a US series file's observations differ from HEAD's (a file
    can also change because its source failed or recovered)."""
    old = _at_head(rel) or {}
    new = json.loads((REPO_ROOT / rel).read_text())
    return old.get("observations") != new.get("observations")


def message(paths: list[str], today: str, country: str = "uk") -> str:
    k = kind(paths, country)
    us = country == "us"
    start = "Data update (US)" if us else "Data refresh"
    if k == "none":
        return ""
    if k == "checked":
        return f"Data check {'(US) ' if us else ''}{today}: no new data"
    moved = moves(paths, country)
    decided = new_decisions(paths, country)
    if decided and not moved:
        return f"{start}: " + "; ".join(decided)
    if not moved:
        prefix = US_PREFIX if us else UK_PREFIX
        series = [p for p in paths if p.startswith(f"{prefix}series/")]
        if us:
            series = [p for p in series if not _us_quiet(p)]
            revised = [p for p in series if _us_revised(p)]
            if series and not revised:
                return f"{start}: source status of {len(series)} series"
            series = revised
        return (
            f"{start}: revisions to {len(series)} series"
            if series
            else f"{start}: derived files updated"
        )
    parts = decided + [f"{label} {_span(old, new)}" for label, old, new in moved]
    head = "; ".join(parts[:4]) + (
        f"; and {len(parts) - 4} more" if len(parts) > 4 else ""
    )
    return f"{start}: {head}"
