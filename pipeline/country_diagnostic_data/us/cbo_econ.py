"""CBO's economic projections from US-CBO/cbo-data (public domain, 17 USC
105). Only the economic projections are read here; CBO's budget baselines
belong to the public-finances module.

``data/economic/economic_projections/calendar_YYYY-MM.csv``: columns
``date, variable, value, estimate_type`` (``actual`` or ``projected``),
calendar-year values. Vintages are listed from the GitHub contents API, so
a new CBO vintage is picked up without a code change.
"""

from __future__ import annotations

import csv
import hashlib
import io
import re

from ..http import FetchError

REPO = "US-CBO/cbo-data"
DIR = "data/economic/economic_projections"
LIST = f"https://api.github.com/repos/{REPO}/contents/{DIR}"
RAW = f"https://raw.githubusercontent.com/{REPO}/main/{DIR}/{{name}}"
FILE = re.compile(r"^calendar_(\d{4})-(\d{2})\.csv$")
MONTHS = [
    "January", "February", "March", "April", "May", "June", "July",
    "August", "September", "October", "November", "December",
]  # fmt: skip


def list_vintages(fetcher, known: list[str] | None = None) -> list[str]:
    """The published vintages, from GitHub's API. The API refuses callers
    that share a busy address (GitHub's own runners do): the vintages already
    in the dashboard (``known``) are used then, so a new one waits for a run
    that gets an answer."""
    try:
        items = fetcher.get_json(LIST, max_age=12 * 3600)
    except FetchError:
        if known:
            return sorted(known)
        raise
    names = [i["name"] for i in items if FILE.match(i.get("name", ""))]
    return sorted(f"{m.group(1)}-{m.group(2)}" for m in map(FILE.match, names))


def parse(text: str) -> dict:
    """{'values': {variable: {year: value}}, 'type': {variable: {year: kind}}}."""
    values: dict[str, dict[str, float]] = {}
    kinds: dict[str, dict[str, str]] = {}
    for r in csv.DictReader(io.StringIO(text)):
        try:
            v = float(r["value"])
        except (TypeError, ValueError):
            continue
        year = str(r["date"]).strip()[:4]
        values.setdefault(r["variable"], {})[year] = v
        kinds.setdefault(r["variable"], {})[year] = (
            r.get("estimate_type") or ""
        ).strip()
    return {"values": values, "type": kinds}


def label(vintage: str) -> str:
    return f"{MONTHS[int(vintage[5:7]) - 1]} {vintage[:4]}"


def fetch_vintage(fetcher, vintage: str) -> dict:
    name = f"calendar_{vintage}.csv"
    raw = fetcher.get_bytes(RAW.format(name=name), max_age=12 * 3600)
    out = parse(raw.decode("utf-8-sig"))
    out.update(
        id=vintage,
        label=label(vintage),
        file=f"{DIR}/{name}",
        sha256=hashlib.sha256(raw).hexdigest(),
    )
    return out


def first_projected_year(vintage: dict, variable: str) -> str | None:
    kinds = vintage["type"].get(variable, {})
    years = sorted(y for y, k in kinds.items() if k == "projected")
    return years[0] if years else None
