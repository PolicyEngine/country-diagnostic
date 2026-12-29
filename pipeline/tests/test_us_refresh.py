"""The refresh workflow with two countries: the slot table and its clocks,
what counts as new US data, and what a failed US source does."""

from __future__ import annotations

import json
import shutil
import subprocess
import sys
from datetime import UTC, date, datetime, timedelta

import pytest
import yaml
from country_diagnostic_data import build as uk_build
from country_diagnostic_data import due, refresh
from country_diagnostic_data.fetch import Fetched
from country_diagnostic_data.http import FetchError
from country_diagnostic_data.paths import REPO_ROOT
from country_diagnostic_data.us import bls, build, calendar, cbo_econ, export, validate
from country_diagnostic_data.us import households as us_households
from country_diagnostic_data.us import registry as us_registry
from country_diagnostic_data.us.paths import US_DATA
from country_diagnostic_data.us.registry import load

WORKFLOW = yaml.load(
    (REPO_ROOT / ".github/workflows/refresh-data.yml").read_text(), yaml.BaseLoader
)
CRONS = [x["cron"] for x in WORKFLOW["on"]["schedule"]]


def _release(**kw):
    base = {
        "id": "bls-cpi",
        "date": "2027-01-13",
        "time": "08:30",
        "label": "Consumer Price Index",
        "publisher": "BLS",
        "series": ["cpi"],
        "status": "upcoming",
    }
    return {**base, **kw}


# --- the gate -------------------------------------------------------------------------


def test_the_slot_table_is_the_workflows_cron_list():
    assert list(due.SLOTS) == CRONS
    assert len(CRONS) == len(set(CRONS)) == 12
    assert [c for c in CRONS if due.SLOTS[c][0] == "uk"] == CRONS[:8]


def _firings(cron: str, day: date) -> list[datetime]:
    minute, hours, _, _, weekdays = cron.split()
    if weekdays == "1-5" and day.weekday() > 4:
        return []
    return [
        datetime(day.year, day.month, day.day, int(h), int(minute), tzinfo=UTC)
        for h in hours.split(",")
    ]


# both winter; both summer; US summer, UK winter; UK winter, US summer
WEEKS = {
    "winter": date(2027, 1, 11),
    "spring, only the US has changed": date(2027, 3, 15),
    "summer": date(2027, 7, 12),
    "autumn, only the UK has changed": date(2027, 11, 1),
    "winter again": date(2027, 11, 8),
}


@pytest.mark.parametrize("monday", WEEKS.values(), ids=WEEKS)
@pytest.mark.parametrize(
    ("country", "daily", "release_times", "slots"),
    [
        (
            "uk",
            "07:20",
            ["07:00", "09:30", "12:00"],
            ["07:05", "07:30", "09:00", "09:35", "10:00", "12:00", "13:00"],
        ),
        ("us", "06:40", ["08:30", "10:00", "14:00"], ["08:45", "10:20", "14:20"]),
    ],
)
def test_each_slot_runs_at_its_local_time_all_year(
    monday, country, daily, release_times, slots
):
    tz = due.COUNTRIES[country]["tz"]
    for offset in range(7):
        day = monday + timedelta(days=offset)
        firings = sorted(
            (t, c)
            for c in CRONS
            if due.SLOTS[c][0] == country
            for t in _firings(c, day)
        )
        # the daily check runs once, at its local time
        checked = {"checked": f"{day - timedelta(days=1)}T15:00:00Z"}
        ran = []
        for t, c in firings:
            if due.SLOTS[c][1] == "daily" and due.decide(c, t, {}, checked)[0]:
                ran.append(f"{t.astimezone(tz):%H:%M}")
                checked = {"checked": t.isoformat()}
        assert ran == [daily], day
        # a release is picked up at the first slot after it, and then held
        for at in release_times:
            cal = {"releases": [_release(date=day.isoformat(), time=at)]}
            runs = [
                f"{t.astimezone(tz):%H:%M}"
                for t, c in firings
                if due.SLOTS[c][1] == "release" and due.decide(c, t, cal, checked)[0]
            ]
            assert bool(runs) == (day.weekday() < 5)
            if runs:
                assert runs[0] == min(s for s in slots if s >= at), (day, at)


def test_us_gate_ignores_untracked_and_held_releases():
    slot, now = "45 12,13 * * 1-5", datetime(2027, 1, 13, 13, 45, tzinfo=UTC)
    assert due.decide(slot, now, {"releases": [_release()]}, {})[0]
    for kw in (
        {"tracked": False},
        {"status": "not_tracked"},
        {"status": "in_dashboard"},
    ):
        assert not due.decide(slot, now, {"releases": [_release(**kw)]}, {})[0], kw
    # 8:30 is New York time: 12:45 UTC is 7:45 there in winter
    assert not due.decide(slot, now.replace(hour=12), {"releases": [_release()]}, {})[0]


def test_first_of_day_is_the_countrys_own_day():
    stamp = {"checked": "2027-01-13T02:00:00Z"}  # still the 12th in New York
    now = datetime(2027, 1, 13, 11, 40, tzinfo=UTC)
    assert due.first_of_day(stamp, now, due.ET) and not due.first_of_day(stamp, now)


def test_manual_country_choice():
    assert due.countries_for(None, "") == ["uk"] == due.countries_for(None, None)
    assert due.countries_for(None, "us") == ["us"]
    assert due.countries_for(None, "both") == ["uk", "us"]
    # a schedule belongs to its slot's country whatever the input says
    assert due.countries_for(due.US_DAILY_CRON, "uk") == ["us"]
    options = WORKFLOW["on"]["workflow_dispatch"]["inputs"]["country"]
    assert options["options"] == ["uk", "us", "both"] and options["default"] == "uk"


def test_the_gate_runs_on_the_sparse_checkout_with_the_standard_library(tmp_path):
    """The files the workflow checks out for the gate, and no site-packages."""
    paths = WORKFLOW["jobs"]["gate"]["steps"][0]["with"]["sparse-checkout"].split()
    for rel in paths:
        src, dst = REPO_ROOT / rel, tmp_path / rel
        dst.parent.mkdir(parents=True, exist_ok=True)
        (shutil.copytree if src.is_dir() else shutil.copy)(src, dst)
    run = subprocess.run(
        [sys.executable, "-S", "-m", "country_diagnostic_data.due"],
        cwd=tmp_path,
        env={
            "PYTHONPATH": "pipeline",
            "COUNTRY": "both",
            "GITHUB_OUTPUT": str(tmp_path / "out"),
            "NOW": "2000-01-01T12:00:00Z",
        },
        capture_output=True,
        text=True,
    )
    assert run.returncode == 0, run.stderr
    out = dict(x.split("=", 1) for x in (tmp_path / "out").read_text().splitlines())
    # not the first of the day: both manifests were found and read
    assert json.loads(out["matrix"]) == [
        {"country": "uk", "first_of_day": False},
        {"country": "us", "first_of_day": False},
    ]


# --- what changed ------------------------------------------------------------------------


def test_us_kind_and_wording(tmp_path, monkeypatch):
    monkeypatch.setattr(refresh, "REPO_ROOT", tmp_path)
    monkeypatch.setattr(refresh, "US_PUBLIC_DATA", tmp_path / "public/data/us")
    rel = "public/data/us/series/cpi.json"
    path = tmp_path / rel
    path.parent.mkdir(parents=True)
    # as after a good fetch: the committed file says "failed" on a day BLS did not answer
    head = {**json.loads((REPO_ROOT / rel).read_text()), "status": "ok"}
    monkeypatch.setattr(refresh, "_at_head", lambda r: head if r == rel else None)

    def check(changed: dict, others=()):
        path.write_text(json.dumps({**head, **changed}))
        paths = sorted([rel, *others])
        return refresh.kind(paths, "us"), refresh.message(paths, "2027-01-13", "us")

    stamps = ["public/data/us/manifest.json", "public/data/us/calendar.json"]
    quiet = ("checked", "Data check (US) 2027-01-13: no new data")
    assert refresh.kind(stamps, "us") == "checked"
    # new release dates and stamps are not new data, nor is a rebuilt download
    moved = {"release": {"last_release": "x"}, "fetched_at": "y", "content_hash": "z"}
    assert check(moved, [*stamps, "public/data/us/all-data.xlsx"]) == quiet
    new = [*head["observations"], {"period": "2027-01", "value": 1.0, "label": None}]
    old_label = head["data_through_label"]
    assert check(
        {"observations": new, "data_through": "x", "data_through_label": "January 2027"}
    ) == (
        "data",
        f"Data update (US): Consumer Price Index {refresh._span(old_label, 'January 2027')}",
    )
    assert check({"observations": new}) == (
        "data",
        "Data update (US): revisions to 1 series",
    )
    assert check({"status": "failed"}) == (
        "data",
        "Data update (US): source status of 1 series",
    )


# --- releases -----------------------------------------------------------------------------


def test_bea_breakdowns_and_last_years_page_are_left_out():
    row = (
        'release-date">{}</div>\n<small class="x">8:30 AM</small>'
        '<td class="release-title">{}</td>'
    )
    page = "".join(
        row.format(*x)
        for x in (
            ("January 22", "Gross Domestic Product, 3rd Quarter 2025"),
            ("January 23", "Gross Domestic Product by State, 3rd Quarter 2025"),
            ("February 5", "GDP by County and Personal Income by County, 2024"),
            ("February 20", "GDP (Advance Estimate), 4th Quarter and Year 2025"),
        )
    )
    dates = [r["date"] for r in calendar.parse_bea(page, 2026)]
    assert dates == ["2026-01-22", "2026-02-20"]
    # read on 1 January 2027, before BEA posts the new year
    assert calendar.parse_bea(page, 2027) == []


def test_bea_dates_file_adds_the_dates_after_the_page():
    data = {
        "Gross Domestic Product": {
            "release_dates": ["2026-12-23T13:30:00+00:00", "2027-01-28T13:30:00+00:00"]
        },
        "Personal Income and Outlays": {"release_dates": ["2027-03-31T12:30:00+00:00"]},
        "Gross Domestic Product by County": {
            "release_dates": ["2027-12-01T13:30:00+00:00"]
        },
        "Arts and Cultural Production Satellite Account": {"release_dates": []},
    }
    got = calendar.parse_bea_dates(data, after="2026-12-23")
    # 8:30 in Washington, in winter and summer time alike
    assert [(r["label"], r["date"], r["time"]) for r in got] == [
        ("Gross domestic product", "2027-01-28", "08:30"),
        ("Personal income and outlays", "2027-03-31", "08:30"),
    ]


def test_retail_sales_never_alerts_without_a_census_key(monkeypatch, fixtures):
    # the US list before it was cut to the model inputs, which had Census series
    full = us_registry.load(fixtures / "us_series_before_trim.yaml")
    monkeypatch.setattr(us_registry, "load", lambda: full)

    class Offline:
        def get_text(self, url, max_age=None):
            if url != calendar.CENSUS_PAGE:
                raise FetchError("offline")
            row = '<tr><td><i id="A{0}0830"></i><a href="#">{1}</a></td></tr>'
            return row.format(
                "20270115", "Advance Monthly Sales for Retail and Food Services"
            ) + row.format("20270113", "Business Formation Statistics")

    later = datetime(2027, 1, 20, 12, tzinfo=UTC)

    def overdue():
        cal = calendar.build_calendar(Offline(), date(2027, 1, 18))
        calendar.assign_status(cal, {}, later)
        cal["releases"] = [
            r for r in cal["releases"] if r["publisher"] == "Census Bureau"
        ]
        return [r["label"] for r in calendar.awaiting_overdue(cal, later)]

    monkeypatch.delenv("CENSUS_API_KEY", raising=False)
    # business formation is tracked: its file (bfs_monthly.csv) needs no key
    assert overdue() == ["Business formation"]
    monkeypatch.setenv("CENSUS_API_KEY", "test")
    assert overdue() == ["Business formation", "Retail sales"]


def test_treasury_statement_out_before_its_rule_date_is_held():
    r = _release(publisher="Treasury", date="2027-01-13", time="14:00", series=["d"])
    p = {"d": {"data_through": "2026-12", "fetched_at": "2027-01-12T20:00:00Z"}}
    assert calendar._reflected(r, p)
    p["d"]["data_through"] = "2026-11"
    assert calendar._reflected(r, p) is None


def test_a_release_later_today_is_still_the_next_one():
    cal = {"releases": [_release()]}
    day = date(2027, 1, 13)
    before = datetime(2027, 1, 13, 11, 40, tzinfo=UTC)
    assert calendar.series_releases(cal, day, before)["cpi"] == {
        "last_release": None,
        "next_release": "2027-01-13",
    }
    after = calendar.series_releases(cal, day, before + timedelta(hours=3))["cpi"]
    assert after["last_release"] == "2027-01-13"


# --- failed sources ------------------------------------------------------------------------


@pytest.fixture
def us_copy(tmp_path, monkeypatch):
    """A copy of public/data/us that the US build can write to."""
    for module in (uk_build, build, export):
        monkeypatch.setattr(module, "REPO_ROOT", tmp_path)
    out = tmp_path / "public/data/us"
    shutil.copytree(US_DATA, out)
    return out


class Down:
    """Every request fails, as from a blocked address."""

    def __getattr__(self, name):
        def refuse(*args, **kwargs):
            raise FetchError("HTTP 403")

        return refuse


def test_with_every_source_down_the_data_stay_and_nothing_is_held(us_copy):
    # far in the future: later than any change the committed files can hold
    reg = load()
    derived = {s.id for s in reg.series if s.source["kind"] == "derived"}
    before = {
        p.stem: json.loads(p.read_text()) for p in (us_copy / "series").glob("*.json")
    }
    manifest = json.loads((us_copy / "manifest.json").read_text())
    dials = json.loads((us_copy / "dials.json").read_text())
    cal = {
        "source_status": {"bls": "failed: HTTP 403"},
        "releases": [_release(date="2099-12-30", tabs=["prices"], source="x")],
    }
    report = build.build_all(
        reg,
        {s.id: Fetched(status="failed", error="HTTP 403") for s in reg.series},
        date(2099, 12, 30),
        fetcher=Down(),
        out_dir=us_copy,
        calendar=cal,
        now="2099-12-30T13:45:00Z",
        checked=True,
    )
    assert report.errors == []  # nothing blocks
    for sid, old in before.items():
        new = json.loads((us_copy / "series" / f"{sid}.json").read_text())
        if sid not in derived:  # those are worked out again from the others
            assert new["observations"] == old["observations"], sid
            assert new["fetched_at"] == old["fetched_at"], sid
        assert new["status"] == "failed", sid
    # rewritten files do not make the release look held
    assert cal["releases"][0]["status"] == "awaiting"
    after = json.loads((us_copy / "manifest.json").read_text())
    for key in ("vintages", "public_finances"):
        assert after[key] == manifest[key]
    for a, b in zip(
        dials["dials"], json.loads((us_copy / "dials.json").read_text())["dials"],
        strict=True,
    ):  # fmt: skip
        assert a["references"] == b["references"]
    assert validate.check_lost("HEAD", us_copy) == []

    from country_diagnostic_data.us.cli import not_updated

    stale = not_updated(reg, report.statuses, cal)
    assert any(k.startswith("BLS (") for k in stale)
    assert {"CBO economic projections", "forecast vintages"} <= set(stale)
    assert "release calendar: bls" in stale


def test_validate_catches_a_tab_that_lost_its_data(us_copy):
    assert validate.check_lost("HEAD", us_copy) == []

    def edit(rel, fn):
        path = us_copy / rel
        data = json.loads(path.read_text())
        fn(data)
        path.write_text(json.dumps(data))

    (us_copy / "series/payrolls.json").unlink()
    edit("series/cpi.json", lambda d: d.update(observations=d["observations"][-24:]))
    edit("heatmap/jobs.json", lambda d: d.update(groups=[]))
    edit("dials.json", lambda d: d["dials"].pop())
    edit("vintages/cpi_spf.json", lambda d: d.update(vintages=[]))
    edit(
        "households.json",
        lambda d: d["indexing"]["poverty_guidelines"].update(rows=[]),
    )
    errors = "\n".join(validate.check_lost("HEAD", us_copy))
    for expected in (
        "payrolls:", "cpi:", "heatmap jobs:", "the growth dial is gone",
        "vintages/cpi_spf.json: fewer vintages", "indexing/poverty_guidelines/rows",
    ):  # fmt: skip
        assert expected in errors


def test_households_keep_committed_files_when_bls_is_down(us_copy, monkeypatch):
    monkeypatch.setattr(us_households, "USFetcher", lambda **kw: Down())
    monkeypatch.setattr(us_households, "policyengine_values", lambda: (None, None))
    before = (us_copy / "households.json").read_bytes()
    report = us_households.build(date(2026, 12, 30), out_dir=us_copy)
    assert (us_copy / "households.json").read_bytes() == before
    assert report.changed == [] and "Households tab" in report.statuses


def test_cbo_vintages_fall_back_to_the_ones_held():
    assert cbo_econ.list_vintages(Down(), ["2026-02", "2025-01"]) == [
        "2025-01",
        "2026-02",
    ]
    with pytest.raises(FetchError):
        cbo_econ.list_vintages(Down())


def test_bls_quota_running_out_keeps_the_series_that_came(tmp_path, monkeypatch):
    monkeypatch.delenv("BLS_API_KEY", raising=False)

    class Quota:
        """Answers one query, then refuses."""

        calls = 0

        def post_cache_path(self, url, body):
            return tmp_path / "none"

        def post_json(self, url, body, cache_body=None):
            self.calls += 1
            if self.calls > 1:
                return {"status": "REQUEST_NOT_PROCESSED", "message": ["threshold"]}
            rows = [{"year": "2026", "period": "M11", "value": "1"}]
            series = [{"seriesID": i, "data": rows} for i in body["seriesid"]]
            return {"status": "REQUEST_SUCCEEDED", "Results": {"series": series}}

    ids = [f"S{i}" for i in range(60)]
    out = bls.fetch_api(Quota(), ids, 2025, 2026, [])
    assert [i for i in ids if "error" not in out[i]] == ids[:25]
    assert "REQUEST_NOT_PROCESSED" in out["S59"]["error"]
    # a backfill in two windows is all or nothing
    with pytest.raises(FetchError):
        bls.fetch_api(Quota(), ids[:5], 2007, 2026, [])


def test_bls_queries_per_run_stay_under_the_keyless_limit():
    """PLAN-US.md section 11, Load: 25 queries a day without a key."""
    n = sum(s.source["kind"] == "bls" for s in load().series)
    assert -(-n // bls.LIMITS["v1"]["series"]) * 4 <= 25  # four runs a day
