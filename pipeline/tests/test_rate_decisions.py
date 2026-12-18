"""Rate decisions read from the daily data: Bank Rate and the FOMC range."""

import json
from datetime import date, datetime, timezone

from country_diagnostic_data import build, calendar, decisions, refresh
from country_diagnostic_data.sources import boe
from country_diagnostic_data.us import calendar as us_calendar
from country_diagnostic_data.us import nyfed

DAILY = [("2026-12-15", 4.0), ("2026-12-16", 4.0)]


def test_bank_rate_hold_counts_only_once_the_decision_day_is_read():
    assert decisions.outcome(DAILY, "2026-12-17", same_day=True) is None
    held = decisions.outcome(DAILY + [("2026-12-17", 4.0)], "2026-12-17", True)
    assert held == {
        "date": "2026-12-17",
        "effective": "2026-12-17",
        "rate": 4.0,
        "previous": 4.0,
        "change": 0.0,
        "decision": "held",
    }
    cut = decisions.outcome(DAILY + [("2026-12-17", 3.75)], "2026-12-17", True)
    assert (cut["decision"], cut["change"]) == ("cut", -0.25)
    assert decisions.words(cut) == "cut to 3.75%"


def test_fomc_range_takes_effect_the_next_day():
    points = [("2026-10-30", (3.75, 4.0)), ("2026-12-09", (3.75, 4.0))]
    assert decisions.outcome(points, "2026-12-09", same_day=False) is None
    cut = decisions.outcome(
        points + [("2026-12-10", (3.5, 3.75))], "2026-12-09", same_day=False
    )
    assert cut["rate"] == [3.5, 3.75] and cut["previous"] == [3.75, 4.0]
    assert (cut["effective"], cut["decision"]) == ("2026-12-10", "cut")
    assert decisions.words(cut) == "cut to 3.50-3.75%"
    # a hold: a later day read, same range; a later change does not leak in
    held = decisions.outcome(
        points + [("2027-01-28", (3.5, 3.75))], "2026-12-09", same_day=False
    )
    assert (held["decision"], held["rate"]) == ("held", [3.75, 4.0])


def test_effr_points_hold_every_change_and_the_latest_day():
    rows = [
        {"effectiveDate": d, "targetRateFrom": lo, "targetRateTo": hi}
        for d, lo, hi in [
            ("2026-12-08", 3.75, 4.0),
            ("2026-12-09", 3.75, 4.0),
            ("2026-12-10", 3.5, 3.75),
            ("2026-12-11", 3.5, 3.75),
            ("2026-12-14", 3.5, 3.75),
        ]
    ]
    out = nyfed.parse_effr({"refRates": rows})
    assert out["points"] == [
        ("2026-12-08", (3.75, 4.0)),
        ("2026-12-10", (3.5, 3.75)),
        ("2026-12-14", (3.5, 3.75)),
    ]


def test_latest_daily_dates_are_not_data():
    a = boe.latest_daily([(date(2026, 12, 16), 4.0)])
    b = boe.latest_daily([(date(2026, 12, 16), 4.0), (date(2026, 12, 17), 4.0)])
    assert b["as_of_label"] == "Bank Rate on 17 Dec 2026"
    assert build.content_hash({"latest_daily": a}) == build.content_hash(
        {"latest_daily": b}
    )
    c = boe.latest_daily([(date(2026, 12, 17), 3.75)])
    assert build.content_hash({"latest_daily": a}) != build.content_hash(
        {"latest_daily": c}
    )


def _mpc(day="2026-12-17"):
    return {
        "id": f"bank-of-england-bank-rate-decision-{day}",
        "date": day,
        "time": "12:00",
        "label": "Bank Rate decision",
        "publisher": "Bank of England",
        "series": ["bank_rate"],
    }


def test_the_uk_calendar_marks_a_decision_from_the_daily_value_not_the_date():
    now = datetime(2026, 12, 18, 9, tzinfo=timezone.utc)
    before = {"bank_rate": {"data_through": "2026-11", "decisions": []}}
    cal = calendar.assign_status({"releases": [_mpc()]}, before, now)
    r = cal["releases"][0]
    assert (r["status"], r["outcome"]) == ("awaiting", None)
    held = DAILY + [("2026-12-17", 4.0)]
    after = {
        "bank_rate": {
            "data_through": "2026-11",
            "decisions": decisions.outcomes(held, ["2026-12-17"], True),
        }
    }
    r = calendar.assign_status({"releases": [_mpc()]}, after, now)["releases"][0]
    assert r["status"] == "in_dashboard"
    assert r["outcome"] == {
        "rate": 4.0,
        "previous": 4.0,
        "change": 0.0,
        "decision": "held",
        "effective": "2026-12-17",
    }
    ahead = calendar.assign_status({"releases": [_mpc("2027-02-04")]}, after, now)
    assert ahead["releases"][0]["outcome"] is None


def test_the_us_calendar_marks_an_fomc_decision_once_the_next_day_is_read():
    now = datetime(2026, 12, 10, 12, tzinfo=timezone.utc)
    r = {
        "id": "federal-reserve-fomc-statement-2026-12-09",
        "date": "2026-12-09",
        "time": "14:00",
        "label": "FOMC statement",
        "publisher": "Federal Reserve",
        "series": ["fed_target_lower", "fed_target_upper"],
    }
    none = {"fed_target_upper": {"data_through": "2026-12", "decisions": []}}
    out = us_calendar.assign_status({"releases": [dict(r)]}, none, now)
    assert out["releases"][0]["status"] == "awaiting"
    pts = [("2026-12-09", (3.75, 4.0)), ("2026-12-10", (3.5, 3.75))]
    some = {
        "fed_target_upper": {
            "data_through": "2026-12",
            "decisions": decisions.outcomes(pts, ["2026-12-09"], False),
        }
    }
    got = us_calendar.assign_status({"releases": [dict(r)]}, some, now)["releases"][0]
    assert got["status"] == "in_dashboard"
    assert got["outcome"]["decision"] == "cut"


def test_a_new_day_alone_is_a_check_and_a_decision_is_a_data_commit(
    tmp_path, monkeypatch
):
    rel = "public/data/uk/series/bank_rate.json"
    head = {"value": 1, "latest_daily": {"value": 4.0, "as_of": "2026-12-16"}}
    head["content_hash"] = build.content_hash(head)
    path = tmp_path / rel
    path.parent.mkdir(parents=True)
    monkeypatch.setattr(refresh, "REPO_ROOT", tmp_path)
    monkeypatch.setattr(refresh, "_at_head", lambda r: head if r == rel else None)
    moved = dict(head, latest_daily={"value": 4.0, "as_of": "2026-12-17"})
    path.write_text(json.dumps(moved))
    assert refresh.kind([rel]) == "checked"
    decided = dict(
        moved,
        decisions=decisions.outcomes(
            DAILY + [("2026-12-17", 4.0)], ["2026-12-17"], True
        ),
    )
    decided["content_hash"] = build.content_hash(decided)
    path.write_text(json.dumps(decided))
    assert refresh.kind([rel]) == "data"
    assert refresh.new_decisions([rel]) == [
        "Bank Rate decision 17 December 2026: held at 4%"
    ]
