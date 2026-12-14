"""Next releases: the ONS release calendar API plus hand-entered Bank of
England and OBR dates (pipeline/config/release_dates.yaml)."""

from __future__ import annotations

import re
from datetime import date, timedelta
from pathlib import Path

import yaml

from .http import Fetcher
from .paths import RELEASE_DATES_FILE

ONS_CALENDAR = (
    "https://api.beta.ons.gov.uk/v1/search/releases?release-type=type-upcoming"
    "&fromDate={start}&toDate={end}&limit=200"
)

# ONS release titles the strip shows, by title prefix (case-insensitive)
ONS_TOPICS = [
    (r"^UK Labour Market:", "Labour market", ["jobs", "pay"]),
    (r"^Consumer price inflation, UK:", "CPI", ["prices"]),
    (r"^Producer price inflation, UK:", "Producer prices", ["prices"]),
    (
        r"^Private rent and house prices, UK:",
        "Private rents and house prices",
        ["money_housing"],
    ),
    (r"^GDP monthly estimate, UK:", "Monthly GDP", ["growth"]),
    (r"^GDP first quarterly estimate, UK:", "GDP first quarterly estimate", ["growth"]),
    (
        r"^GDP quarterly national accounts, UK:",
        "GDP quarterly national accounts",
        ["growth", "pay"],
    ),
    (r"^Public sector finances, UK:", "Public finances", ["public_finances"]),
    (r"^Retail sales[,;] Great Britain:", "Retail sales", ["growth"]),
    (r"^Household Costs Indices", "Household Costs Indices", ["prices"]),
]


# Topics the context strip must always show: each has at least one ONS release
# in any 45-day window, so none found means the fetch or the filter is broken.
CORE_TOPICS = {
    "CPI": ["CPI"],
    "Labour market": ["Labour market"],
    "GDP": [
        "Monthly GDP",
        "GDP first quarterly estimate",
        "GDP quarterly national accounts",
    ],
    "Public finances": ["Public finances"],
}


def missing_core_topics(releases: list[dict]) -> list[str]:
    labels = {r["label"] for r in releases if r.get("publisher") == "ONS"}
    return [
        topic for topic, chips in CORE_TOPICS.items() if not labels.intersection(chips)
    ]


def parse_ons_calendar(data: dict) -> list[dict]:
    out = []
    for r in data.get("releases") or []:
        d = r.get("description") or {}
        title = (d.get("title") or "").strip()
        if "time series" in title.lower() or "timeseries" in title.lower():
            continue
        if d.get("cancelled"):
            continue
        for pattern, chip, tabs in ONS_TOPICS:
            if re.search(pattern, title, re.I):
                out.append(
                    {
                        "date": (d.get("release_date") or "")[:10],
                        "label": chip,
                        "title": title,
                        "publisher": "ONS",
                        "tabs": tabs,
                        "provisional": bool(d.get("provisional_date")),
                        "source": "https://www.ons.gov.uk"
                        + (r.get("uri") or "/releasecalendar"),
                    }
                )
                break
    return out


def hand_dates(path: Path = RELEASE_DATES_FILE) -> list[dict]:
    raw = yaml.safe_load(path.read_text()) or {}
    out = []
    for key, block in raw.items():
        for item in block.get("dates") or []:
            out.append(
                {
                    "date": str(item["date"]),
                    "label": block["label"],
                    "title": block["label"]
                    + (f" ({item['note']})" if item.get("note") else ""),
                    "publisher": block["publisher"],
                    "tabs": ["money_housing"]
                    if key == "bank_of_england_mpc"
                    else ["public_finances"],
                    "provisional": False,
                    "source": block["source"],
                }
            )
    return out


def hand_entered(today: date, end: date, path: Path = RELEASE_DATES_FILE) -> list[dict]:
    """What the hand-maintained publishers have announced, so an empty list
    says 'nothing announced' rather than 'not looked at'."""
    raw = yaml.safe_load(path.read_text()) or {}
    out = []
    for block in raw.values():
        dates = [str(d["date"]) for d in block.get("dates") or []]
        upcoming = [d for d in dates if d >= today.isoformat()]
        in_window = [d for d in upcoming if d <= end.isoformat()]
        out.append(
            {
                "publisher": block["publisher"],
                "label": block["label"],
                "source": block["source"],
                "checked": str(block.get("checked")),
                "next_date": upcoming[0] if upcoming else None,
                "dates_in_window": len(in_window),
                # shown on the page
                "note": block.get("note")
                or (None if upcoming else "No date announced when last checked."),
                # for whoever keeps release_dates.yaml, not for the page
                "maintainer_note": block.get("maintainer_note"),
            }
        )
    return out


def build_calendar(
    fetcher: Fetcher | None,
    today: date,
    days: int = 45,
    previous: dict | None = None,
) -> dict:
    """ONS releases from the release calendar API, plus hand-entered Bank of
    England and OBR dates. If the ONS fetch fails, or returns none of the
    tracked topics, the status says so and the previous calendar's ONS
    releases still ahead are kept."""
    end = today + timedelta(days=days)
    releases, status = [], "ok"
    ons: list[dict] = []
    if fetcher is None:
        status = "failed: not fetched"
    else:
        try:
            data = fetcher.get_json(
                ONS_CALENDAR.format(start=today.isoformat(), end=end.isoformat())
            )
            ons = parse_ons_calendar(data)
            missing = missing_core_topics(ons)
            if missing:
                status = (
                    "failed: ONS returned no upcoming releases for "
                    + ", ".join(missing)
                    + f" ({len(data.get('releases') or [])} releases in the response)"
                )
        except Exception as error:  # noqa: BLE001
            status = f"failed: {error}"
    if status != "ok" and previous:
        kept = [
            r
            for r in previous.get("releases") or []
            if r.get("publisher") == "ONS"
            and today.isoformat() <= r["date"] <= end.isoformat()
        ]
        ons = ons + [r for r in kept if r not in ons]
        status += f"; kept {len(kept)} ONS releases from the calendar of {previous.get('generated_at', 'the last run')}"
    releases.extend(ons)
    releases.extend(
        r for r in hand_dates() if today.isoformat() <= r["date"] <= end.isoformat()
    )
    # one chip per label and date
    seen, unique = set(), []
    for r in sorted(releases, key=lambda r: (r["date"], r["label"])):
        key = (r["date"], r["label"])
        if key not in seen:
            seen.add(key)
            unique.append(r)
    return {
        "from": today.isoformat(),
        "to": end.isoformat(),
        "ons_status": status,
        "ons_core_topics": list(CORE_TOPICS),
        "hand_entered": hand_entered(today, end),
        "releases": unique,
    }
