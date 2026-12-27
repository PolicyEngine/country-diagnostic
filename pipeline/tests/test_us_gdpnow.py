"""The Atlanta Fed's GDPNow tick on the Growth dial: what is read from the
feed, and when the tick may be shown."""

import json
from datetime import date, datetime, timezone
from html import escape
from zoneinfo import ZoneInfo

import pytest
from country_diagnostic_data.http import FetchError
from country_diagnostic_data.us import gdpnow
from country_diagnostic_data.us import registry as us_registry
from country_diagnostic_data.us.build import _without_nowcast
from country_diagnostic_data.us.paths import US_DATA, US_SCHEMAS_DIR
from jsonschema import Draft202012Validator

NY = ZoneInfo("America/New_York")
WORDS = {1: "First", 2: "Second", 3: "Third", 4: "Fourth"}


def item(value, quarter, day, stamp, tail="", title=None, year=2026):
    text = (
        f"The GDPNow model estimate for real GDP growth (seasonally adjusted annual rate) in the "
        f"{WORDS[quarter].lower()} quarter of {year} is  {value} percent on {day}, down from 1.5 percent "
        f"on December 17. The nowcast of investment growth decreased from 9.9 percent to 8.5 percent. {tail}"
    )
    title = (
        title or f"Latest {WORDS[quarter]}-Quarter GDP Growth Estimate {value} Percent"
    )
    return f"<item><title>{title}</title><pubDate>{stamp}</pubDate><description>{escape(text)}</description></item>"


def feed(*items):
    return f'\n\n<rss version="2.0"><channel>{"".join(items)}</channel></rss>'


NEXT = (
    'The next GDPNow update is  Monday, January 4. Please see the "Release Dates" tab.'
)
DEC23 = item("0.8", 4, "December 23", "Wed, 23 Dec 2026 11:33:00 EST", NEXT)
DEC17 = item("1.5", 4, "December 17", "Thu, 17 Dec 2026 09:35:00 EST")


def at(y, m, d, hh=6, mm=40):
    return datetime(y, m, d, hh, mm, tzinfo=NY)


def gdp(day, title="Gross Domestic Product"):
    return {"label": "Gross domestic product", "publisher": "BEA", "date": day, "time": "08:30", "title": title}  # fmt: skip


CALENDAR = {
    "releases": [
        gdp("2026-12-23", "GDP (Third Estimate), 3rd Quarter 2026"),
        gdp("2027-01-28"),
    ]
}


class Site:
    def __init__(self, text):
        self.text = text

    def get_text(self, url, max_age=None):
        assert url == gdpnow.FEED
        return self.text


def mark(latest, moment, held=None, official="2026-Q3", calendar=CALENDAR):
    return gdpnow.reference(latest, held, official, calendar, moment)


LATEST = gdpnow.parse(feed(DEC23, DEC17))
SHOWN = mark(LATEST, at(2026, 12, 27))


# --- the feed ---------------------------------------------------------------------------


def test_reads_the_value_quarter_and_days():
    assert LATEST == {
        "value": 0.8,
        "period": "2026-Q4",
        "date": date(2026, 12, 23),
        "next_update": date(2027, 1, 4),  # the year after the estimate's
    }


def test_the_latest_day_in_the_text_wins_over_the_feeds_order():
    # as the feed had it: three items stamped 27 October, the newest last
    stamp = "Tue, 27 Oct 2026 13:05:00 EST"
    last = "This is the last GDPNow forecast for the third quarter. The first GDPNow forecast for the fourth quarter will be on  Thursday, October 29."
    third = item("3.3", 3, "October 28", stamp, last)
    got = gdpnow.parse(feed(item("3.4", 3, "October 27", stamp), third))
    assert (got["period"], got["next_update"]) == ("2026-Q3", date(2026, 10, 29))
    got = gdpnow.parse(feed(third, item("3.2", 4, "October 29", stamp)))
    assert (got["period"], got["value"]) == ("2026-Q4", 3.2)


def test_a_negative_estimate_and_a_day_in_the_year_before_its_stamp():
    text = item("-2.8", 4, "December 31", "Mon, 04 Jan 2027 09:00:00 EST")
    got = gdpnow.parse(feed(text))
    assert (got["value"], got["date"]) == (-2.8, date(2026, 12, 31))
    assert got["next_update"] is None


@pytest.mark.parametrize(
    "text, message",
    [
        ("<html>moved", "not XML"),
        (feed(), "no estimate"),
        (feed(item("0.8", 4, "December 23", "soon")), "no date"),
        (feed(item("0.8", 4, "December 23", "Wed, 23 Dec 2026 11:33:00 EST", title="Latest Fourth-Quarter GDP Growth Estimate 1.8 Percent")), "do not agree"),
        (feed(item("0.8", 4, "December 23", "Wed, 23 Dec 2026 11:33:00 EST", title="Latest Third-Quarter GDP Growth Estimate 0.8 Percent")), "do not agree"),
        (feed(item("80", 4, "December 23", "Wed, 23 Dec 2026 11:33:00 EST")), "out of bounds"),
        # a newer item in other words: an older estimate must not pass for the latest
        (feed("<item><title>New wording</title><pubDate>Mon, 04 Jan 2027 11:00:00 EST</pubDate></item>", DEC23), "newest item is not read"),
    ],
)  # fmt: skip
def test_a_changed_feed_fails(text, message):
    with pytest.raises(FetchError, match=message):
        gdpnow.parse(text)


def test_an_older_item_in_other_words_does_not_matter():
    old = (
        "<item><title>x</title><pubDate>Tue, 01 Dec 2026 11:00:00 EST</pubDate></item>"
    )
    assert gdpnow.parse(feed(DEC23, old)) == LATEST


def test_a_feed_that_stopped_fails():
    site = Site(feed(DEC23))
    assert gdpnow.fetch(site, at(2027, 1, 12)) == LATEST
    with pytest.raises(FetchError, match="dated 2026-12-23"):
        gdpnow.fetch(site, at(2027, 1, 13))


# --- when the tick is shown ---------------------------------------------------------------


def test_the_mark_names_the_model_the_quarter_and_the_day():
    assert SHOWN == {
        "kind": "nowcast",
        "value": 0.8,
        "period": "2026-Q4",
        "label": "Atlanta Fed GDPNow for Q4 2026 (model estimate, 23 Dec 2026)",
        "source": "Federal Reserve Bank of Atlanta, GDPNow",
        "url": gdpnow.PAGE,
        "date": "2026-12-23",
        "next_update": "2027-01-04",
        "expires": "2027-01-13T05:00:00Z",  # 21 days on, midnight in New York
    }
    schema = json.loads((US_SCHEMAS_DIR / "dials.schema.json").read_text())
    item_ = schema["properties"]["dials"]["items"]["properties"]["references"]["items"]
    assert not list(Draft202012Validator(item_).iter_errors(SHOWN))


@pytest.mark.parametrize("official", ["2026-Q4", "2027-Q1", "2026-Q2"])
def test_only_the_quarter_after_the_official_one(official):
    assert mark(LATEST, at(2026, 12, 27), official=official) is None
    assert mark(None, at(2026, 12, 27), held=SHOWN, official=official) is None


def test_it_ends_when_bea_publishes_the_quarter_even_if_that_was_not_fetched():
    last = gdpnow.parse(
        feed(item("1.0", 4, "January 27", "Wed, 27 Jan 2027 11:00:00 EST"))
    )
    before = mark(last, at(2027, 1, 28, 6, 40))
    assert before["expires"] == "2027-01-28T13:30:00Z"
    assert mark(last, at(2027, 1, 28, 8, 45)) is None  # the dial still has Q3


def test_a_late_release_of_the_quarter_before_does_not_end_it():
    late = {"releases": [gdp("2027-01-07", "GDP, 3rd Quarter 2026"), gdp("2027-02-20")]}
    now = at(2027, 1, 8)
    assert mark(LATEST, now, calendar=late)["expires"] == SHOWN["expires"]
    named = {"releases": [gdp("2027-01-07", "GDP, 4th Quarter and Year 2026")]}
    assert mark(LATEST, now, calendar=named) is None


def test_after_a_failed_fetch_it_stays_until_the_next_update_is_due():
    assert mark(None, at(2027, 1, 3, 23, 59), held=SHOWN) == SHOWN
    assert mark(None, at(2027, 1, 4, 0, 1), held=SHOWN) is None
    # no day set for the next update: nothing shows it is still the latest
    assert mark(None, at(2026, 12, 24), held={**SHOWN, "next_update": None}) is None
    assert mark(None, at(2026, 12, 24)) is None


def test_no_calendar_leaves_the_other_rules():
    assert mark(LATEST, at(2026, 12, 27), calendar=None) == SHOWN
    assert mark(LATEST, datetime(2027, 1, 13, 5, tzinfo=timezone.utc)) is None


def test_it_is_a_mark_and_not_a_series():
    reg = us_registry.load()
    assert reg.dial_mark_ids == ["gdpnow"]
    assert "gdpnow" not in {s.plan_id for s in reg.series}
    assert "gdpnow" not in {e["plan_id"] for e in reg.excluded}


def test_a_new_estimate_on_its_own_is_not_a_data_update():
    dials = json.loads((US_DATA / "dials.json").read_text())["dials"]
    moved = json.loads(json.dumps(dials))
    growth = next(d for d in moved if d["id"] == "growth")
    growth["references"] = [
        r for r in growth["references"] if r["kind"] != "nowcast"
    ] + [{**SHOWN, "value": 2.2}]
    growth["how_it_works"]["references"] = "Other words."
    assert moved != dials
    assert _without_nowcast(moved) == _without_nowcast(dials)
    growth["value"] += 0.1  # the official figure is
    assert _without_nowcast(moved) != _without_nowcast(dials)
