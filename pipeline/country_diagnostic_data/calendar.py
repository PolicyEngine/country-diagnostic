"""Release tracking: every release that updates the dashboard, from 21 days
back to 45 days ahead, and whether the dashboard holds it yet.

Sources:
- the ONS release calendar API (upcoming and recently published releases);
- gov.uk statistics announcements for HMRC tax receipts, Insolvency Service
  company insolvencies and MHCLG housing supply (an announcement disappears
  once published, so past ones are carried over from the previous calendar);
- hand-entered Bank of England MPC and OBR dates
  (pipeline/config/release_dates.yaml).

Each release lists the series ids it updates. ``assign_status`` marks it
"upcoming" (its time is still ahead), "in_dashboard" (released, and at least
one of its series now carries that release) or "awaiting" (released, not yet
in the dashboard).
"""

from __future__ import annotations

import re
from datetime import date, datetime, time, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

import yaml

from .http import Fetcher
from .paths import RELEASE_DATES_FILE

UK = ZoneInfo("Europe/London")
PAST_DAYS = 21
AHEAD_DAYS = 45
OBR = "Office for Budget Responsibility"

ONS_CALENDAR = (
    "https://api.beta.ons.gov.uk/v1/search/releases?release-type={kind}"
    "&fromDate={start}&toDate={end}&limit=200"
)
GOVUK_ANNOUNCEMENTS = (
    "https://www.gov.uk/api/search.json?filter_format=statistics_announcement"
    "&filter_organisations={organisation}&filter_release_timestamp=from:{start},to:{end}"
    "&order=release_timestamp&count=100"
    "&fields=title,release_timestamp,link,statistics_announcement_state"
)

# ONS release titles the dashboard tracks, by title prefix (case-insensitive),
# with the tabs they feed and the registry series they update: a series
# matches by ONS dataset, by source kind or by id.
ONS_TOPICS = [
    {
        "pattern": r"^UK Labour Market:",
        "label": "Labour market",
        "tabs": ["jobs", "pay"],
        "datasets": ["LMS", "UNEM"],
        "kinds": ["ons_rti"],
    },
    {
        "pattern": r"^Consumer price inflation, UK:",
        "label": "CPI",
        "tabs": ["prices"],
        "datasets": ["MM23"],
    },
    {
        "pattern": r"^Producer price inflation, UK:",
        "label": "Producer prices",
        "tabs": ["prices"],
        "datasets": ["PPI"],
    },
    {
        "pattern": r"^Private rent and house prices, UK:",
        "label": "Private rents and house prices",
        "tabs": ["money_housing"],
        "kinds": ["ons_pipr", "hmlr"],
        "ids": ["afford"],
    },
    {
        "pattern": r"^GDP monthly estimate, UK:",
        "label": "Monthly GDP",
        "tabs": ["growth"],
        "datasets": ["MGDP"],
    },
    {
        "pattern": r"^GDP first quarterly estimate, UK:",
        "label": "GDP first quarterly estimate",
        "tabs": ["growth"],
        "datasets": ["PN2"],
    },
    {
        "pattern": r"^GDP quarterly national accounts, UK:",
        "label": "GDP quarterly national accounts",
        "tabs": ["growth", "pay"],
        "datasets": ["PN2", "UKEA"],
    },
    {
        "pattern": r"^Public sector finances, UK:",
        "label": "Public finances",
        "tabs": ["public_finances"],
        "datasets": ["PUSF"],
    },
    {
        "pattern": r"^Retail sales[,;] Great Britain:",
        "label": "Retail sales",
        "tabs": ["growth"],
        "datasets": ["DRSI"],
    },
    {
        "pattern": r"^Household Costs Indices for UK household groups",
        "label": "Household Costs Indices",
        "tabs": ["prices"],
        "kinds": ["ons_hci"],
    },
]

# gov.uk statistics announcements the dashboard tracks
GOVUK_TOPICS = [
    {
        "organisation": "hm-revenue-customs",
        "pattern": r"^HMRC tax receipts and National Insurance contributions for the UK",
        "label": "Tax receipts",
        "publisher": "HMRC",
        "tabs": ["public_finances"],
        "kinds": ["hmrc"],
    },
    {
        "organisation": "insolvency-service",
        "pattern": r"^Company insolvencies",
        "label": "Company insolvencies",
        "publisher": "Insolvency Service",
        "tabs": ["growth"],
        "kinds": ["insolvency"],
    },
    {
        "organisation": "ministry-of-housing-communities-local-government",
        "pattern": r"^Housing supply: indicators of new supply",
        "label": "Housing starts",
        "publisher": "MHCLG",
        "tabs": ["money_housing"],
        "kinds": ["mhclg"],
    },
]

# Hand-entered blocks in release_dates.yaml: the series each one updates and
# the usual announcement time (UK)
HAND_SERIES = {"bank_of_england_mpc": ["bank_rate"], "obr_efo": []}
HAND_TIMES = {"bank_of_england_mpc": "12:00", "obr_efo": None}

# Hours after a release before the refresh job reports that the dashboard
# does not hold it. None: no report (the Bank's daily database has a
# decision day's value from the next working day).
ALERT_AFTER_HOURS = {"Bank of England": None}

# Topics the context strip must always show: each has at least one ONS release
# in any 45-day window, so none ahead means the fetch or the filter is broken.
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


def _slug(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")


def release_id(r: dict) -> str:
    """Stable id: publisher, topic and date (the id of a release from a
    calendar written before ids existed is rebuilt the same way)."""
    prefix = "ons" if r["publisher"] == "ONS" else _slug(r["publisher"])
    return f"{prefix}-{_slug(r['label'])}-{r['date']}"


def _complete(r: dict, registry) -> dict:
    """A release from an earlier calendar, with the fields this version adds
    (id, time, series) filled in where that calendar lacked them."""
    r = dict(r)
    r.setdefault("id", release_id(r))
    r.setdefault("time", None)
    if "series" not in r:
        topic = next(
            (t for t in ONS_TOPICS + GOVUK_TOPICS if t["label"] == r["label"]), None
        )
        r["series"] = (
            series_for(topic, registry)
            if topic
            else (["bank_rate"] if r["label"] == "Bank Rate decision" else [])
        )
    return r


def followed(releases: list[dict], registry) -> list[dict]:
    """The releases that move a series the tracker holds, each with only those
    series. The OBR's forecasts move no series file and always count."""
    if registry is None:
        return releases
    held = {s.id for s in registry.series}
    out = [
        dict(r, series=[i for i in r.get("series") or [] if i in held])
        for r in releases
    ]
    return [r for r in out if r["series"] or r["publisher"] == OBR]


def series_for(topic: dict, registry) -> list[str]:
    if registry is None:
        return []
    return [
        s.id
        for s in registry.series
        if s.source.get("dataset") in topic.get("datasets", [])
        or s.source.get("kind") in topic.get("kinds", [])
        or s.id in topic.get("ids", [])
    ]


def uk_date_time(stamp: str) -> tuple[str, str | None]:
    """An ISO timestamp as a UK date and HH:MM (None for gov.uk's 23:59:59
    placeholder, which means 'some time that day or month')."""
    when = datetime.fromisoformat(stamp.replace("Z", "+00:00")).astimezone(UK)
    hhmm = when.strftime("%H:%M")
    return when.date().isoformat(), None if hhmm == "23:59" else hhmm


def release_datetime(r: dict) -> datetime:
    """When a release is out, as an aware datetime. With no time, the end of
    its day (UK)."""
    d = date.fromisoformat(r["date"])
    hh, mm = (int(x) for x in (r.get("time") or "23:59").split(":"))
    return datetime.combine(d, time(hh, mm), UK)


def missing_core_topics(releases: list[dict], today: date | None = None) -> list[str]:
    """Core topics with no ONS release from ``today`` on (any date if None)."""
    labels = {
        r["label"]
        for r in releases
        if r.get("publisher") == "ONS"
        and (today is None or r["date"] >= today.isoformat())
    }
    return [
        topic for topic, chips in CORE_TOPICS.items() if not labels.intersection(chips)
    ]


def parse_ons_calendar(data: dict, registry=None) -> list[dict]:
    out = []
    for r in data.get("releases") or []:
        d = r.get("description") or {}
        title = (d.get("title") or "").strip()
        if "time series" in title.lower() or "timeseries" in title.lower():
            continue
        if d.get("cancelled") or not d.get("release_date"):
            continue
        for topic in ONS_TOPICS:
            if re.search(topic["pattern"], title, re.I):
                day, hhmm = uk_date_time(d["release_date"])
                out.append(
                    {
                        "id": release_id(
                            {"publisher": "ONS", "label": topic["label"], "date": day}
                        ),
                        "date": day,
                        "time": hhmm,
                        "label": topic["label"],
                        "title": title,
                        "publisher": "ONS",
                        "tabs": topic["tabs"],
                        "series": series_for(topic, registry),
                        "provisional": bool(d.get("provisional_date")),
                        "source": "https://www.ons.gov.uk"
                        + (r.get("uri") or "/releasecalendar"),
                    }
                )
                break
    return out


def parse_govuk_announcements(data: dict, topic: dict, registry=None) -> list[dict]:
    out = []
    for r in data.get("results") or []:
        title = (r.get("title") or "").strip()
        if not r.get("release_timestamp") or not re.search(
            topic["pattern"], title, re.I
        ):
            continue
        day, hhmm = uk_date_time(r["release_timestamp"])
        out.append(
            {
                "id": release_id(
                    {
                        "publisher": topic["publisher"],
                        "label": topic["label"],
                        "date": day,
                    }
                ),
                "date": day,
                "time": hhmm,
                "label": topic["label"],
                "title": title,
                "publisher": topic["publisher"],
                "tabs": topic["tabs"],
                "series": series_for(topic, registry),
                "provisional": r.get("statistics_announcement_state") != "confirmed"
                or hhmm is None,
                "source": "https://www.gov.uk" + (r.get("link") or ""),
            }
        )
    return out


def hand_dates(path: Path = RELEASE_DATES_FILE) -> list[dict]:
    raw = yaml.safe_load(path.read_text()) or {}
    out = []
    for key, block in raw.items():
        for item in block.get("dates") or []:
            day = str(item["date"])
            out.append(
                {
                    "id": release_id(
                        {
                            "publisher": block["publisher"],
                            "label": block["label"],
                            "date": day,
                        }
                    ),
                    "date": day,
                    "time": item.get("time") or HAND_TIMES.get(key),
                    "label": block["label"],
                    "title": block["label"]
                    + (f" ({item['note']})" if item.get("note") else ""),
                    "publisher": block["publisher"],
                    "tabs": ["money_housing"]
                    if key == "bank_of_england_mpc"
                    else ["public_finances"],
                    "series": list(HAND_SERIES.get(key, [])),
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
    days: int = AHEAD_DAYS,
    previous: dict | None = None,
    registry=None,
    past_days: int = PAST_DAYS,
) -> dict:
    """Releases from ``past_days`` back to ``days`` ahead. If the ONS fetch
    fails, or returns none of the tracked topics ahead, the status says so and
    the previous calendar's ONS releases in the window are kept. Statuses come
    later, from ``assign_status`` (they need the built series)."""
    start, end = today - timedelta(days=past_days), today + timedelta(days=days)

    def in_window(r: dict) -> bool:
        return start.isoformat() <= r["date"] <= end.isoformat()

    previous_releases = [
        _complete(r, registry) for r in (previous or {}).get("releases") or []
    ]
    status, ons, responses, failures = "ok", [], 0, []
    if fetcher is None:
        failures.append("not fetched")
    else:
        for kind, a, b in (
            ("type-published", start, today),
            ("type-upcoming", today, end),
        ):
            try:
                data = fetcher.get_json(
                    ONS_CALENDAR.format(
                        kind=kind, start=a.isoformat(), end=b.isoformat()
                    )
                )
            except Exception as error:  # noqa: BLE001
                failures.append(f"{kind}: {error}")
                continue
            responses += len(data.get("releases") or [])
            ons += parse_ons_calendar(data, registry)
    missing = missing_core_topics(ons, today)
    if failures:
        status = "failed: " + "; ".join(failures)
    elif missing:
        status = (
            "failed: ONS returned no upcoming releases for "
            + ", ".join(missing)
            + f" ({responses} releases in the responses)"
        )
    # keep the previous calendar's ONS releases the responses lack: all of
    # them in the window if the fetch failed, past ones otherwise (so a
    # release stays tracked until the dashboard holds it)
    have = {x["id"] for x in ons}
    kept = [
        r
        for r in previous_releases
        if r.get("publisher") == "ONS"
        and in_window(r)
        and r["id"] not in have
        and (status != "ok" or r["date"] <= today.isoformat())
    ]
    ons += kept
    if status != "ok" and previous:
        status += (
            f"; kept {len(kept)} ONS releases from the calendar of "
            f"{previous.get('generated_at', 'the last run')}"
        )

    govuk, govuk_status = [], "ok"
    if fetcher is None:
        govuk_status = "failed: not fetched"
    else:
        for topic in GOVUK_TOPICS:
            try:
                data = fetcher.get_json(
                    GOVUK_ANNOUNCEMENTS.format(
                        organisation=topic["organisation"],
                        start=today.isoformat(),
                        end=end.isoformat(),
                    )
                )
                govuk += parse_govuk_announcements(data, topic, registry)
            except Exception as error:  # noqa: BLE001
                govuk_status = f"failed: {error}"
    # announcements vanish once published: keep the previous calendar's
    # gov.uk releases still in the window (and all of them if the fetch failed)
    publishers = {t["publisher"] for t in GOVUK_TOPICS}
    have = {r["id"] for r in govuk}
    govuk += [
        r
        for r in previous_releases
        if r.get("publisher") in publishers
        and in_window(r)
        and r["id"] not in have
        and (r["date"] <= today.isoformat() or govuk_status != "ok")
    ]

    unique: dict[str, dict] = {}
    for r in sorted(
        followed(ons + govuk + [r for r in hand_dates() if in_window(r)], registry),
        key=lambda r: (r["date"], r.get("time") or "", r["label"]),
    ):
        base = {
            k: v
            for k, v in r.items()
            if k not in ("status", "reflected_at", "reflected_by", "outcome")
        }
        unique.setdefault(r["id"], base)
    return {
        "today": today.isoformat(),  # the build's date (UK): the window is from-to
        "from": start.isoformat(),
        "to": end.isoformat(),
        "ons_status": status,
        "govuk_status": govuk_status,
        "ons_core_topics": list(CORE_TOPICS),
        "hand_entered": hand_entered(today, end),
        "releases": list(unique.values()),
    }


def _stamp(when: datetime) -> str:
    return when.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _changed_at(p: dict) -> datetime | None:
    """When a series file's data last changed (its ``fetched_at``)."""
    fetched = p.get("fetched_at")
    return datetime.fromisoformat(fetched.replace("Z", "+00:00")) if fetched else None


def _reflected(
    r: dict, payloads: dict, latest_vintage: str | None
) -> tuple[str, datetime | None] | None:
    """(how the dashboard shows it holds release ``r``, when its data changed
    to do so if known), or None if it does not hold it yet.

    - OBR forecast: the forecast vintages hold a forecast from that month.
    - Bank Rate decision: the Bank Rate series covers the decision's month
      (the series is monthly, so a decision shows once its month is published).
    - Otherwise: one of its series names a last release on or after the
      release date, or (for sources that give no release date) its data
      changed after the release time.
    """
    if r["publisher"] == OBR:
        if latest_vintage and latest_vintage >= r["date"][:7]:
            return f"forecast vintages hold {latest_vintage}", None
        return None
    released_at = release_datetime(r)
    for sid in r.get("series") or []:
        p = payloads.get(sid) or {}
        changed = _changed_at(p)
        when = changed if changed and changed >= released_at else None
        if r["label"] == "Bank Rate decision":
            known = next(
                (d for d in p.get("decisions") or [] if d["date"] == r["date"]), None
            )
            if known:
                return f"{sid}: daily value for {known['effective']} read", when
            # a decision before the daily reading began: a later month is in
            through = p.get("data_through") or ""
            if through > r["date"][:7]:
                return f"{sid}: data through {through}", when
            continue
        last = (p.get("release") or {}).get("last_release")
        if last:
            if last >= r["date"]:
                return f"{sid}: last released {last}", when
            continue
        if when:
            return f"{sid}: data changed after the release ({_stamp(when)})", when
    return None


def decision_outcome(r: dict, payloads: dict) -> dict | None:
    """rate, previous, change and held/raised/cut, once the data show it."""
    for sid in r.get("series") or []:
        for d in (payloads.get(sid) or {}).get("decisions") or []:
            if d["date"] == r["date"]:
                return {
                    k: d[k]
                    for k in ("rate", "previous", "change", "decision", "effective")
                }
    return None


def assign_status(
    calendar: dict,
    payloads: dict,
    now: datetime,
    previous: dict | None = None,
    latest_vintage: str | None = None,
) -> dict:
    """Mark each release upcoming, in_dashboard or awaiting. ``reflected_at``
    is when the dashboard first held it: kept from the previous calendar once
    set, else when the series data changed after the release, else ``now``."""
    before = {r["id"]: r for r in (previous or {}).get("releases") or [] if r.get("id")}
    for r in calendar["releases"]:
        r["alert_after_hours"] = ALERT_AFTER_HOURS.get(r["publisher"], 24)
        if release_datetime(r) > now:
            r.update(status="upcoming", reflected_at=None, reflected_by=None)
            if r["label"] == "Bank Rate decision":
                r["outcome"] = None
            continue
        found = _reflected(r, payloads, latest_vintage)
        if r["label"] == "Bank Rate decision":
            r["outcome"] = decision_outcome(r, payloads)
        if found:
            how, when = found
            old = before.get(r["id"]) or {}
            kept = old.get("status") == "in_dashboard" and old.get("reflected_at")
            r.update(
                status="in_dashboard",
                reflected_at=kept or _stamp(when or now),
                reflected_by=how,
            )
        else:
            r.update(status="awaiting", reflected_at=None, reflected_by=None)
    return calendar


def latest_and_next(calendar: dict | None) -> tuple[dict | None, dict | None]:
    """The most recent release the dashboard holds, and the next one due."""
    releases = (calendar or {}).get("releases") or []
    done = [r for r in releases if r.get("status") == "in_dashboard"]
    ahead = [r for r in releases if r.get("status") == "upcoming"]
    latest = max(done, key=release_datetime, default=None)
    nxt = min(ahead, key=release_datetime, default=None)
    return (
        {k: latest[k] for k in ("label", "publisher", "date", "series")}
        if latest
        else None,
        {k: nxt[k] for k in ("label", "publisher", "date", "time")} if nxt else None,
    )


def awaiting_overdue(calendar: dict | None, now: datetime) -> list[dict]:
    """Releases the dashboard still does not hold ``alert_after_hours`` (24)
    after they came out (an "upcoming" one counts too, when the file is older
    than the release). Releases with no alert time are left out."""
    out = []
    for r in (calendar or {}).get("releases") or []:
        hours = r.get("alert_after_hours", 24)
        if (
            r.get("status") != "in_dashboard"
            and hours is not None
            and release_datetime(r) + timedelta(hours=hours) < now
        ):
            out.append(r)
    return out
