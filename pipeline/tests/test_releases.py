"""Release tracking (calendar.json releases[]), the refresh gate and the
refresh commit message."""

from __future__ import annotations

import json
from datetime import date, datetime, timezone

from country_diagnostic_data import calendar, due, refresh
from country_diagnostic_data import registry as reg
from country_diagnostic_data.build import base_period, read_json, vintage_base
from country_diagnostic_data.paths import PUBLIC_DATA

UTC = timezone.utc


class _Fetcher:
    def __init__(self, ons, govuk=None):
        self.ons, self.govuk = ons, govuk or {}

    def get_json(self, url):
        if "gov.uk/api" in url:
            org = url.split("filter_organisations=")[1].split("&")[0]
            return self.govuk.get(org, {"results": []})
        return self.ons


def _release(**kw):
    base = {
        "id": "ons-cpi-2026-12-16",
        "date": "2026-12-16",
        "time": "07:00",
        "label": "CPI",
        "title": "Consumer price inflation, UK: November 2026",
        "publisher": "ONS",
        "tabs": ["prices"],
        "series": ["cpi"],
        "provisional": False,
        "source": "https://www.ons.gov.uk/releases/x",
    }
    return {**base, **kw}


def test_uk_time_handles_gmt_bst_and_placeholders():
    assert calendar.uk_date_time("2026-12-16T07:00:00.000Z") == ("2026-12-16", "07:00")
    assert calendar.uk_date_time("2026-06-17T06:00:00.000Z") == ("2026-06-17", "07:00")
    # gov.uk's "some time that day" placeholder has no time
    assert calendar.uk_date_time("2027-03-31T23:59:59.000+01:00") == (
        "2027-03-31",
        None,
    )


def test_calendar_releases_carry_ids_times_and_series(fixtures):
    data = json.loads((fixtures / "calendar_ons.json").read_text())
    govuk = {
        "hm-revenue-customs": {
            "results": [
                {
                    "title": "HMRC tax receipts and National Insurance contributions for the UK (monthly bulletin)",
                    "release_timestamp": "2026-12-22T07:00:00.000+00:00",
                    "link": "/government/statistics/announcements/hmrc-receipts",
                    "statistics_announcement_state": "confirmed",
                }
            ]
        }
    }
    cal = calendar.build_calendar(
        _Fetcher(data, govuk), date(2026, 12, 14), registry=reg.load()
    )
    assert cal["from"] == "2026-11-23" and cal["to"] == "2027-01-28"
    by_id = {r["id"]: r for r in cal["releases"]}
    cpi = by_id["ons-cpi-2026-12-16"]
    assert cpi["time"] == "07:00"
    assert "cpi" in cpi["series"] and "cpih" in cpi["series"]
    lms = by_id["ons-labour-market-2026-12-15"]
    assert {"unemp_rate", "awe_total", "v_u"} <= set(lms["series"])
    # a release that moves no series the tracker holds is not listed
    assert "hmrc-tax-receipts-2026-12-22" not in by_id
    assert all(r["series"] or r["publisher"] == calendar.OBR for r in cal["releases"])
    mpc = by_id["bank-of-england-bank-rate-decision-2026-12-17"]
    assert mpc["time"] == "12:00" and mpc["series"] == ["bank_rate"]
    # every topic mapped to a series before the list was cut to the model inputs
    full = reg.load(fixtures / "uk_series_before_trim.yaml")
    for topic in calendar.ONS_TOPICS + calendar.GOVUK_TOPICS:
        assert calendar.series_for(topic, full), topic["label"]


def test_published_govuk_releases_are_kept_from_the_previous_calendar(fixtures):
    data = json.loads((fixtures / "calendar_ons.json").read_text())
    past = _release(
        id="hmrc-tax-receipts-2026-11-21",
        date="2026-11-21",
        label="Tax receipts",
        publisher="HMRC",
        series=["receipts_vat"],
    )
    cal = calendar.build_calendar(
        _Fetcher(data),
        date(2026, 12, 1),
        previous={"releases": [past]},
        registry=reg.load(fixtures / "uk_series_before_trim.yaml"),
    )
    assert "hmrc-tax-receipts-2026-11-21" in {r["id"] for r in cal["releases"]}


def test_statuses_and_reflected_at():
    now = datetime(2026, 12, 17, 15, 0, tzinfo=UTC)
    cal = {
        "releases": [
            _release(),  # CPI, held
            _release(id="ons-cpi-2026-12-18", date="2026-12-18"),  # ahead
            _release(
                id="ons-labour-market-2026-12-15",
                date="2026-12-15",
                label="Labour market",
                series=["emp_rate"],
            ),
            _release(
                id="bank-of-england-bank-rate-decision-2026-12-17",
                date="2026-12-17",
                time="12:00",
                label="Bank Rate decision",
                publisher="Bank of England",
                series=["bank_rate"],
            ),
        ]
    }
    payloads = {
        "cpi": {
            "release": {"last_release": "2026-12-16"},
            "fetched_at": "2026-12-16T07:20:00Z",
        },
        "emp_rate": {
            "release": {"last_release": "2026-11-17"},
            "fetched_at": "2026-11-17T08:00:00Z",
        },
        "bank_rate": {"data_through": "2026-11", "fetched_at": "2026-12-01T08:00:00Z"},
    }
    calendar.assign_status(cal, payloads, now)
    s = {r["id"]: r for r in cal["releases"]}
    assert s["ons-cpi-2026-12-16"]["status"] == "in_dashboard"
    # reflected_at: when the data changed after the release
    assert s["ons-cpi-2026-12-16"]["reflected_at"] == "2026-12-16T07:20:00Z"
    assert s["ons-cpi-2026-12-18"]["status"] == "upcoming"
    assert s["ons-labour-market-2026-12-15"]["status"] == "awaiting"
    mpc = s["bank-of-england-bank-rate-decision-2026-12-17"]
    assert mpc["status"] == "awaiting" and mpc["alert_after_hours"] is None

    # more than 24 hours on, the labour market release is overdue; Bank Rate
    # (a monthly series) never raises the alert
    later = datetime(2026, 12, 16, 6, 0, tzinfo=UTC)
    assert calendar.awaiting_overdue(cal, later) == []
    overdue = calendar.awaiting_overdue(cal, now)
    assert [r["id"] for r in overdue] == ["ons-labour-market-2026-12-15"]

    # once held, reflected_at is when the data changed, and stays as first
    # recorded on later runs
    payloads["emp_rate"] = {
        "release": {"last_release": "2026-12-15"},
        "fetched_at": "2026-12-17T16:00:00Z",
    }
    calendar.assign_status(cal, payloads, datetime(2026, 12, 18, 9, tzinfo=UTC))
    previous = json.loads(json.dumps(cal))
    payloads["emp_rate"]["fetched_at"] = "2026-12-19T08:00:00Z"
    calendar.assign_status(
        cal, payloads, datetime(2026, 12, 19, 9, tzinfo=UTC), previous=previous
    )
    s = {r["id"]: r for r in cal["releases"]}
    assert s["ons-labour-market-2026-12-15"]["reflected_at"] == "2026-12-17T16:00:00Z"


def test_latest_and_next():
    cal = {
        "releases": [
            _release(status="in_dashboard"),
            _release(
                id="ons-labour-market-2026-12-15",
                date="2026-12-15",
                label="Labour market",
                status="in_dashboard",
            ),
            _release(
                id="ons-retail-sales-2026-12-18",
                date="2026-12-18",
                label="Retail sales",
                status="upcoming",
            ),
            _release(id="ons-cpi-2027-01-20", date="2027-01-20", status="upcoming"),
        ]
    }
    latest, nxt = calendar.latest_and_next(cal)
    assert latest == {
        "label": "CPI",
        "publisher": "ONS",
        "date": "2026-12-16",
        "series": ["cpi"],
    }
    assert nxt == {
        "label": "Retail sales",
        "publisher": "ONS",
        "date": "2026-12-18",
        "time": "07:00",
    }


def test_built_files_carry_release_tracking():
    cal = read_json(PUBLIC_DATA / "calendar.json")
    assert cal["releases"], "calendar.json has no releases"
    for r in cal["releases"]:
        assert r["status"] in ("upcoming", "in_dashboard", "awaiting")
        assert (r["reflected_at"] is not None) == (r["status"] == "in_dashboard")
        assert r["publisher"] == calendar.OBR or r["series"], r["id"]
    m = read_json(PUBLIC_DATA / "manifest.json")
    assert "latest_release" in m and "next_release" in m
    assert "checked" in m and "updated" in m


def test_refresh_gate():
    cal = {"releases": [_release(date="2026-12-16", time="07:00", status="upcoming")]}
    yesterday = {"checked": "2026-12-15T07:25:00Z"}
    today = {"checked": "2026-12-16T07:25:00Z"}
    gmt = lambda h, m: datetime(2026, 12, 16, h, m, tzinfo=UTC)  # noqa: E731
    # daily slot: 06:20 UTC is before 07:00 UK in winter; 07:20 UTC runs once
    assert not due.decide(due.DAILY_CRON, gmt(6, 20), cal, yesterday)[0]
    assert due.decide(due.DAILY_CRON, gmt(7, 20), cal, yesterday)[0]
    assert not due.decide(due.DAILY_CRON, gmt(7, 20), cal, today)[0]
    # summer: 06:20 UTC is 07:20 UK
    bst = datetime(2026, 6, 16, 6, 20, tzinfo=UTC)
    assert due.decide(due.DAILY_CRON, bst, {}, {"checked": "2026-06-15T06:25:00Z"})[0]
    # release slots: only after a release due today that the dashboard lacks
    slot = "5 6,7 * * 1-5"
    assert not due.decide(slot, gmt(6, 5), cal, today)[0]
    assert due.decide(slot, gmt(7, 5), cal, today)[0]
    held = {"releases": [dict(cal["releases"][0], status="in_dashboard")]}
    assert not due.decide(slot, gmt(7, 5), held, today)[0]
    # manual runs always run
    assert due.decide(None, gmt(3, 0), {}, today)[0]
    assert due.first_of_day(yesterday, gmt(7, 20))
    assert not due.first_of_day(today, gmt(9, 0))


def test_refresh_commit_kind_and_wording():
    assert refresh.kind([]) == "none"
    assert refresh.kind(["public/data/uk/manifest.json"]) == "checked"
    assert (
        refresh.kind(["public/data/uk/manifest.json", "public/data/uk/calendar.json"])
        == "checked"
    )
    assert (
        refresh.kind(["public/data/uk/series/cpi.json", "public/data/uk/manifest.json"])
        == "data"
    )
    assert refresh._span("October 2026", "November 2026") == "October → November 2026"
    assert (
        refresh._span("December 2025", "January 2026") == "December 2025 → January 2026"
    )
    assert refresh.message(["public/data/uk/manifest.json"], "2026-12-17") == (
        "Data check 2026-12-17: no new data"
    )


def test_vintage_base_is_the_year_before_the_first_forecast():
    assert base_period("2026-03", "calendar_year") == "2025"
    assert base_period("2026-10", "calendar_year") == "2025"
    assert base_period("2026-01", "calendar_year") == "2024"
    assert base_period("2026-03", "fiscal_year") == "2025-26"
    assert base_period("2025-11", "fiscal_year") == "2024-25"
    v = {
        "id": "2026-03",
        "publisher": "OBR",
        "source": "database",
        "values": [{"period": "2025", "value": 1.39}, {"period": "2026", "value": 1.1}],
    }
    assert vintage_base(v, "calendar_year") == {
        "period": "2025",
        "value": 1.39,
        "source": "OBR historical forecasts database",
    }
    assert vintage_base(dict(v, values=v["values"][1:]), "calendar_year") is None


def test_built_vintages_have_a_base_before_the_first_forecast():
    for var in ("gdp", "cpi", "unemployment", "psnb"):
        d = read_json(PUBLIC_DATA / "vintages" / f"{var}.json")
        with_base = [v for v in d["vintages"] if v.get("base")]
        assert len(with_base) >= len(d["vintages"]) * 0.8, var
        for v in with_base:
            assert v["base"]["period"] == base_period(v["id"], d["period_type"])
            own = {x["period"]: x["value"] for x in v["values"]}
            assert own[v["base"]["period"]] == v["base"]["value"]


def test_late_release_fails_stale_data_only_under_strict(monkeypatch, tmp_path, capsys):
    from country_diagnostic_data import validate

    late = _release(
        id="ons-retail-sales-2026-12-18", label="Retail sales", series=["retail"]
    )
    monkeypatch.setattr(validate, "check_releases", lambda now: [late])
    monkeypatch.setattr(validate, "check_stale", lambda *a, **k: ([], []))
    report = tmp_path / "report.json"
    # the refresh job: fails, and the report keeps it apart from blocking failures
    assert (
        validate.run(
            ["stale-data"], date(2026, 12, 20), None, strict=True, report=report
        )
        == 1
    )
    out = json.loads(report.read_text())
    assert out["blocking"] == []
    assert [r["id"] for r in out["awaiting_releases"]] == [
        "ons-retail-sales-2026-12-18"
    ]
    # a PR (no --strict): a warning, so CI does not go red with the clock
    assert validate.run(["stale-data"], date(2026, 12, 20), None, report=report) == 0
    out = json.loads(report.read_text())
    assert out["awaiting_releases"] == [] and len(out["warnings"]) == 1
    assert "::warning title=stale-data::" in capsys.readouterr().out


def test_failed_uk_sources_are_reported_on_the_first_run(monkeypatch, tmp_path):
    # refresh-data.yml opens an issue for the summary's stale_sources
    from types import SimpleNamespace

    from country_diagnostic_data import build, cli, fetch

    registry = reg.load()
    one, two = (s.id for s in registry.series[:2])
    ok = {"status": "ok", "error": None}
    statuses = {s.id: ok for s in registry.series}
    report = SimpleNamespace(
        statuses=statuses,
        changed=[],
        errors=[],
        flags=[],
        new_observations={},
        notes=[],
    )
    cal = {"ons_status": "ok", "govuk_status": "ok"}
    monkeypatch.setattr(fetch, "fetch_all", lambda *a, **k: {})
    monkeypatch.setattr(fetch, "add_first_published", lambda *a, **k: None)
    monkeypatch.setattr(calendar, "build_calendar", lambda *a, **k: cal)
    monkeypatch.setattr(build, "build_all", lambda *a, **k: report)
    out = tmp_path / "summary.json"
    args = SimpleNamespace(
        country="uk", today="2026-12-27", max_age=0, offline=True, summary=str(out)
    )

    def stale():
        assert cli.cmd_build(args) == 0  # a failed source never blocks the update
        return json.loads(out.read_text())["stale_sources"]

    assert stale() == {}
    statuses[one] = {"status": "failed", "error": "HTTP 503"}
    statuses[two] = {"status": "stale", "error": "no new observation"}
    cal["govuk_status"] = "failed: timed out"
    assert stale() == {
        one: "HTTP 503",
        two: "no new observation",
        "release calendar: GOV.UK": "failed: timed out",
    }
