"""What a person has to look at again (.github/workflows/review-due.yml).

- Release dates entered by hand (``release_dates.yaml``): every week.
- Published amounts entered by hand (``households.yaml``,
  ``published_amounts.yaml``): every month.
- CBO's two GitHub repos: has either moved past the commit pinned in
  ``sources/cbo.py``? This only reports; moving a pin is done by hand.

Every ``checked:`` date in those files is read, wherever it sits, so a new
entry is covered without a change here. An entry stays on the list until its
``checked:`` date is updated. A repo that could not be read is listed as "could
not check", never as up to date.
"""

from __future__ import annotations

import os
import re
import time
from collections.abc import Callable, Iterator
from dataclasses import dataclass, field
from datetime import date
from pathlib import Path

import httpx
import yaml

from .http import USER_AGENT, FetchError
from .paths import CONFIG_ROOT, REPO_ROOT
from .sources.cbo import (
    CBO_DATA_COMMIT,
    CBO_DATA_REPO,
    EVAL_PROJECTIONS_COMMIT,
    EVAL_PROJECTIONS_REPO,
)
from .us_build import NEW_BASELINE

# Due once the last check is more than this many days ago. The job runs on
# Mondays, so 6 lists an entry checked last Monday again this Monday.
CALENDAR_DAYS = 6
AMOUNTS_DAYS = 31

CALENDAR_FILES = ("release_dates.yaml",)
AMOUNTS_FILES = ("households.yaml", "published_amounts.yaml")

# A block with one of these holds hand-entered values, so it needs a
# ``checked:`` date too
VALUE_KEYS = {"dates", "items", "amounts"}

COUNTRIES = {"uk": "UK", "us": "US"}
API = "https://api.github.com"
# GitHub's compare endpoint lists at most this many files
MAX_FILES = 300
TEN_YEAR_FILE = re.compile(
    r"^data/budget/ten_year_budget/annual_fy_(\d{4}-\d{2})\.csv$"
)
TOO_MANY_FILES = (
    "The repo has moved. Too many files changed to list them all, so look for a "
    "new baseline by hand."
)


class ReviewError(ValueError):
    """The hand-kept files do not look as expected: nothing can be reported."""


@dataclass
class Entry:
    country: str
    file: str
    label: str
    source: str | None
    note: str | None
    checked: date | None  # None: missing, or not a date

    def is_due(self, today: date, days: int) -> bool:
        # a date in the future is a typing mistake that would hide the entry
        return (
            self.checked is None
            or self.checked > today
            or (today - self.checked).days > days
        )


@dataclass
class Pin:
    repo: str
    commit: str
    state: str  # current | moved | unknown
    detail: str = ""
    url: str | None = None
    commits: list[str] = field(default_factory=list)


@dataclass
class Review:
    today: date
    calendar: list[Entry]
    amounts: list[Entry]
    pins: list[Pin]

    @property
    def needed(self) -> bool:
        """Whether the issue is open: something is due, a repo has moved, or a
        repo could not be checked."""
        return bool(
            self.calendar
            or self.amounts
            or any(p.state != "current" for p in self.pins)
        )


# --- the hand-kept files ----------------------------------------------------


def _as_date(value) -> date | None:
    """YAML reads an unquoted date as a date and a quoted one as text."""
    try:
        return date.fromisoformat(str(value))
    except ValueError:
        return None


def _blocks(node, path: tuple[str, ...] = ()) -> Iterator[tuple[tuple[str, ...], dict]]:
    if isinstance(node, dict):
        if "checked" in node or VALUE_KEYS & node.keys():
            yield path, node
        for key, value in node.items():
            yield from _blocks(value, (*path, str(key)))
    elif isinstance(node, list):
        for value in node:
            yield from _blocks(value, path)


def _entry(country: str, file: str, path: tuple[str, ...], block: dict) -> Entry:
    names = [str(block[k]) for k in ("publisher", "label") if block.get(k)]
    url = block.get("source_url") or block.get("source")
    return Entry(
        country=country,
        file=file,
        label=": ".join(names) or " ".join(path),
        source=str(url) if url else None,
        note=block.get("maintainer_note"),
        checked=_as_date(block.get("checked")),
    )


def read_entries(names: tuple[str, ...], root: Path = CONFIG_ROOT) -> list[Entry]:
    """Every entry with a ``checked:`` date in these files, for each country."""
    out = []
    for name in names:
        # not every country has every file, but each kind exists somewhere
        paths = sorted(root.glob(f"*/{name}"))
        if not paths:
            raise ReviewError(f"no {name} under {root}")
        for path in paths:
            shown = path.relative_to(REPO_ROOT if root == CONFIG_ROOT else root)
            found = [
                _entry(path.parent.name, str(shown), keys, block)
                for keys, block in _blocks(yaml.safe_load(path.read_text()))
            ]
            if not found:
                raise ReviewError(f"{shown}: no `checked:` date found")
            out += found
    return out


def due(entries: list[Entry], today: date, days: int) -> list[Entry]:
    return [e for e in entries if e.is_due(today, days)]


# --- CBO's repos ------------------------------------------------------------


def github_json(url: str, tries: int = 3) -> dict:
    """One GitHub API answer, never cached: an old one could look up to date."""
    headers = {"User-Agent": USER_AGENT, "Accept": "application/vnd.github+json"}
    token = os.environ.get("GH_TOKEN")
    if token:
        headers["Authorization"] = f"Bearer {token}"
    error = ""
    for n in range(tries):
        if n:
            time.sleep(5 * n)
        try:
            response = httpx.get(
                url, headers=headers, timeout=30, follow_redirects=True
            )
        except httpx.HTTPError as e:
            error = type(e).__name__
            continue
        if response.status_code == 200:
            try:
                return response.json()
            except ValueError as e:
                raise FetchError("the answer was not JSON") from e
        error = f"HTTP {response.status_code}"
        if response.status_code < 500 and response.status_code != 429:
            break
    raise FetchError(error)


def _code(text: str) -> str:
    """Text from outside as a code span: no links, mentions or markup."""
    return "`" + " ".join(text.replace("`", "'").split())[:120] + "`"


def _what_moved(repo: str, answer: dict) -> str:
    """Says "new baseline" only on evidence of one: CBO also corrects old files."""
    files = [f["filename"] for f in answer["files"]]
    if repo == CBO_DATA_REPO:
        new = sorted(
            m[1] for f in files if (m := TEN_YEAR_FILE.match(f)) and m[1] > NEW_BASELINE
        )
        if new:
            return (
                f"New baseline: the changes include ten-year budget projections for "
                f"{', '.join(new)} (the dashboard uses {NEW_BASELINE})."
            )
        if len(files) >= MAX_FILES:
            return TOO_MANY_FILES
        return (
            "The repo has moved. No ten-year budget file newer than "
            f"{NEW_BASELINE} is among the changes, so this does not look like a "
            "new baseline."
        )
    if "input_data/baselines.csv" in files:
        return (
            "The repo has moved, and `input_data/baselines.csv` changed. That can be "
            "a new baseline or a correction to an old one: see the commits."
        )
    if len(files) >= MAX_FILES:
        return TOO_MANY_FILES
    return (
        "The repo has moved. `input_data/baselines.csv` did not change, so this does "
        "not look like a new baseline."
    )


def check_pin(repo: str, commit: str, get: Callable[[str], dict] = github_json) -> Pin:
    try:
        answer = get(f"{API}/repos/{repo}/compare/{commit}...HEAD")
        status = answer["status"]
        if status == "identical":
            return Pin(repo, commit, "current")
        if status not in ("ahead", "behind", "diverged"):
            raise FetchError(f"unexpected status {str(status)[:40]!r}")
        if status == "ahead":
            detail = _what_moved(repo, answer)
        else:
            detail = (
                "The repo's history has changed: its latest commit no longer "
                "follows the pinned one. Look for a new baseline by hand."
            )
        subjects = [
            _code(c["commit"]["message"].strip().split("\n")[0])
            for c in answer["commits"]
        ]
    except FetchError as error:
        return Pin(repo, commit, "unknown", str(error))
    except (KeyError, TypeError, AttributeError) as error:
        return Pin(
            repo, commit, "unknown", f"unexpected answer ({type(error).__name__})"
        )
    return Pin(
        repo,
        commit,
        "moved",
        detail,
        f"https://github.com/{repo}/compare/{commit}...HEAD",
        subjects[-5:],  # the latest: GitHub lists the oldest first
    )


# --- the report -------------------------------------------------------------


def review(
    today: date,
    root: Path = CONFIG_ROOT,
    get: Callable[[str], dict] = github_json,
) -> Review:
    return Review(
        today=today,
        calendar=due(read_entries(CALENDAR_FILES, root), today, CALENDAR_DAYS),
        amounts=due(read_entries(AMOUNTS_FILES, root), today, AMOUNTS_DAYS),
        pins=[
            check_pin(CBO_DATA_REPO, CBO_DATA_COMMIT, get),
            check_pin(EVAL_PROJECTIONS_REPO, EVAL_PROJECTIONS_COMMIT, get),
        ],
    )


def _day(d: date) -> str:
    return f"{d.day} {d:%B %Y}"


def _when(entry: Entry, today: date) -> str:
    if entry.checked is None:
        return "no valid `checked:` date"
    if entry.checked > today:
        return f"`checked:` is in the future ({_day(entry.checked)})"
    days = (today - entry.checked).days
    return f"last checked {_day(entry.checked)}, {days} days ago"


def _section(title: str, task: str, entries: list[Entry], today: date) -> list[str]:
    lines = [f"## {title}", "", task, ""]
    for file in dict.fromkeys(e.file for e in entries):
        group = [e for e in entries if e.file == file]
        country = COUNTRIES.get(group[0].country, group[0].country)
        lines += [f"**{country}** (`{file}`)", ""]
        for e in group:
            lines.append(f"- {e.label}: {_when(e, today)}")
            if e.source:
                lines.append(f"  - Source: {e.source}")
            if e.note:
                lines.append(f"  - Note: {e.note}")
        lines.append("")
    return lines


def markdown(result: Review) -> str:
    """The issue's text."""
    lines = [f"As of {_day(result.today)}.", ""]
    if result.calendar:
        lines += _section(
            f"Release dates ({len(result.calendar)})",
            "Compare the dates with the source page, correct them if needed, then "
            "update `checked:` (and any note that gives the date).",
            result.calendar,
            result.today,
        )
    if result.amounts:
        lines += _section(
            f"Published amounts ({len(result.amounts)})",
            "Compare the amounts with the source page, look for newer ones, then "
            "update `checked:`.",
            result.amounts,
            result.today,
        )
    if not result.calendar and not result.amounts:
        lines += ["No release dates or published amounts are due.", ""]

    lines += ["## CBO's data", ""]
    for p in result.pins:
        pinned = f"pinned at `{p.commit[:12]}`"
        if p.state == "current":
            lines.append(f"- `{p.repo}`: no new commits ({pinned}).")
        elif p.state == "unknown":
            lines.append(
                f"- `{p.repo}`: could not check ({p.detail}); {pinned}. "
                f"Look at https://github.com/{p.repo}/commits"
            )
        else:
            lines.append(f"- `{p.repo}`: {p.detail} ({pinned}; [changes]({p.url}))")
            lines += [f"  - {c}" for c in p.commits]
    if any(p.state == "moved" for p in result.pins):
        lines += [
            "",
            "The pins are in `pipeline/country_diagnostic_data/sources/cbo.py`; "
            "they are moved by hand, with the baselines in `us_build.py`.",
        ]
    lines += [
        "",
        "This text is rewritten every Monday. An entry "
        "leaves the list when its `checked:` date is updated on main.",
    ]
    return "\n".join(lines) + "\n"
