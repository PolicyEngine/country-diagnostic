"""Federal Reserve Bank of Atlanta: GDPNow, a model estimate of real GDP
growth for a quarter whose official figure is not out yet. It is one marked
tick on the Growth dial, never a series, a heat-map row or a download.

The source is GDPNow's RSS feed (about 15 KB; the Bank's page is 2.4 MB and
its workbook 11 MB). Each item states the value, the quarter and the day of
one update, and usually the day of the next.

When the tick is shown (``reference``):

- its quarter is the one right after the dial's latest official quarter, so
  it goes as soon as the official figure arrives and is never carried into
  another quarter;
- BEA's calendar has no passed release of that quarter's GDP, in case the
  official figure is out and could not be fetched;
- it is less than ``MAX_AGE_DAYS`` old. The longest gap between two updates
  for one quarter since May 2014 is 13 days (the workbook's TrackingArchives
  sheet), so an older one means the feed has stopped;
- when the feed cannot be read, the tick already shown stays until the day
  the Bank set for its next update. From then on it may be out of date.

``expires`` is the moment the calendar and age rules end the tick. The page
applies it too, so a refresh that stops running cannot leave an old one up.
"""

from __future__ import annotations

import re
import xml.etree.ElementTree as ET
from datetime import date, datetime, time, timedelta, timezone
from email.utils import parsedate_to_datetime
from zoneinfo import ZoneInfo

from ..http import FetchError

FEED = "https://www.atlantafed.org/rss/GDPNow"
PAGE = "https://www.atlantafed.org/research-and-data/data/gdpnow"
SOURCE = "Federal Reserve Bank of Atlanta, GDPNow"
KIND = "nowcast"
MAX_AGE_DAYS = 21
MAX_ABS = 60  # percent; the extreme so far is about -53 (2020 Q2)
ET_ZONE = ZoneInfo("America/New_York")

QUARTERS = {"first": 1, "second": 2, "third": 3, "fourth": 4}
NUMBER = r"([-−–]?\d+(?:\.\d+)?)"
ESTIMATE = re.compile(
    r"estimate for real GDP growth \(seasonally adjusted annual rate\) in the "
    rf"(first|second|third|fourth) quarter of (\d{{4}}) is {NUMBER} percent on "
    r"([A-Z][a-z]+ \d{1,2})\b"
)
TITLE = re.compile(
    rf"(First|Second|Third|Fourth)-Quarter GDP Growth Estimate:? {NUMBER} ?(?:Percent|%)",
    re.I,
)
NEXT = re.compile(
    r"(?:next GDPNow update is|first GDPNow forecast for the \w+ quarter will be on)"
    r" (?:[A-Z][a-z]+day, )?([A-Z][a-z]+ \d{1,2})\b"
)
# "GDP (Advance Estimate), 4th Quarter and Year 2025" on BEA's schedule
RELEASE_QUARTER = re.compile(r"([1-4])(?:st|nd|rd|th) Quarter(?: and Year)? (\d{4})")


def _number(text: str) -> float:
    return float(text.replace("−", "-").replace("–", "-"))


def _nearest(month_day: str, near: date) -> date:
    """ "January 4" in the year that puts it closest to ``near``."""
    options = []
    for year in (near.year - 1, near.year, near.year + 1):
        try:
            options.append(datetime.strptime(f"{month_day} {year}", "%B %d %Y").date())
        except ValueError:  # not a month, or 29 February in another year
            continue
    if not options:
        raise FetchError(f"GDPNow feed: {month_day!r} is not a date")
    return min(options, key=lambda d: abs((d - near).days))


def _next_quarter(period: str) -> str:
    year, q = int(period[:4]), int(period[-1])
    return f"{year + q // 4}-Q{q % 4 + 1}"


def _quarter_end(period: str) -> date:
    first_after = _next_quarter(period)
    start = date(int(first_after[:4]), 3 * int(first_after[-1]) - 2, 1)
    return start - timedelta(days=1)


def parse(feed: str) -> dict:
    """The feed's latest update: ``{value, period, date, next_update}``. The
    day comes from the text: several items can share one publication stamp."""
    try:
        items = ET.fromstring(feed.strip()).findall("./channel/item")
    except ET.ParseError as error:
        raise FetchError(f"the GDPNow feed is not XML: {error}") from error
    found, unread = [], []
    for item in items:
        words = {
            k: " ".join((item.findtext(k) or "").split())
            for k in ("title", "description", "pubDate")
        }
        try:
            stamped = parsedate_to_datetime(words["pubDate"]).date()
        except (TypeError, ValueError) as error:
            raise FetchError(f"GDPNow feed: no date in {words['pubDate']!r}") from error
        m = ESTIMATE.search(words["description"])
        if not m:
            unread.append((stamped, words["title"]))
            continue
        day = _nearest(m[4], stamped)
        after = NEXT.search(words["description"], m.end())
        coming = _nearest(after[1], day) if after else None
        found.append(
            {
                "value": _number(m[3]),
                "period": f"{m[2]}-Q{QUARTERS[m[1]]}",
                "date": day,
                "next_update": coming if coming and coming > day else None,
                "title": words["title"],
            }
        )
    if not found:
        raise FetchError("no estimate in the GDPNow feed")
    latest = max(found, key=lambda x: x["date"])
    for stamped, title in unread:  # an older item we cannot read does not matter
        if stamped >= latest["date"]:
            raise FetchError(f"GDPNow feed: the newest item is not read ({title!r})")
    title = TITLE.search(latest.pop("title"))
    if (
        not title
        or _number(title[2]) != latest["value"]
        or QUARTERS[title[1].lower()] != int(latest["period"][-1])
    ):
        raise FetchError("GDPNow feed: an item's title and text do not agree")
    if abs(latest["value"]) > MAX_ABS:
        raise FetchError(f"GDPNow feed: {latest['value']}% is out of bounds")
    return latest


def fetch(fetcher, moment: datetime) -> dict:
    latest = parse(fetcher.get_text(FEED))
    today = moment.astimezone(ET_ZONE).date()
    age = (today - latest["date"]).days
    if not 0 <= age < MAX_AGE_DAYS:
        raise FetchError(f"the newest GDPNow estimate is dated {latest['date']}")
    return latest


def official_release(period: str, calendar: dict | None) -> datetime | None:
    """When BEA first publishes the quarter's GDP, from the release calendar:
    the first GDP release after the quarter ends, unless its title says it is
    about another quarter (a shutdown can push one back)."""
    from .calendar import release_datetime

    moments = []
    for r in (calendar or {}).get("releases") or []:
        if r.get("label") != "Gross domestic product" or r.get("publisher") != "BEA":
            continue
        if r["date"] <= _quarter_end(period).isoformat():
            continue
        named = RELEASE_QUARTER.search(r.get("title") or "")
        if named and f"{named[2]}-Q{named[1]}" != period:
            continue
        moments.append(release_datetime(r))
    return min(moments, default=None)


def reference(
    latest: dict | None,
    held: dict | None,
    official: str,
    calendar: dict | None,
    moment: datetime,
) -> dict | None:
    """The dial's mark, or None when it cannot be shown to be current.
    ``latest`` is what ``fetch`` returned (None when it failed), ``held`` the
    mark already in dials.json, ``official`` the dial's latest quarter."""
    if latest is None:
        if not held or not held.get("next_update"):
            return None
        latest = {
            "value": held["value"],
            "period": held["period"],
            "date": date.fromisoformat(held["date"]),
            "next_update": date.fromisoformat(held["next_update"]),
        }
        if moment.astimezone(ET_ZONE).date() >= latest["next_update"]:
            return None
    period, day, coming = latest["period"], latest["date"], latest["next_update"]
    if period != _next_quarter(official):
        return None
    expires = datetime.combine(
        day + timedelta(days=MAX_AGE_DAYS), time(0), tzinfo=ET_ZONE
    )
    release = official_release(period, calendar)
    if release:
        expires = min(expires, release)
    if moment >= expires:
        return None
    return {
        "kind": KIND,
        "value": latest["value"],
        "period": period,
        "label": f"Atlanta Fed GDPNow for {period[-2:]} {period[:4]} "
        f"(model estimate, {day.day} {day:%b %Y})",
        "source": SOURCE,
        "url": PAGE,
        "date": day.isoformat(),
        "next_update": coming.isoformat() if coming else None,
        "expires": expires.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
    }
