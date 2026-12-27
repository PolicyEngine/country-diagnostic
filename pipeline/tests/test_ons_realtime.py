"""GDP growth as first published, from ONS's real-time database."""

import shutil
from datetime import date

import pytest
from country_diagnostic_data import build, fetch, registry
from country_diagnostic_data.http import FetchError
from country_diagnostic_data.paths import PUBLIC_DATA
from country_diagnostic_data.sources import ons_realtime as rt


def _levels(**years):
    """{"y2012": [q1..q4]} -> {"2012-Q1": ...}, leaving out None."""
    return {
        f"{y[1:]}-Q{i}": v
        for y, qs in years.items()
        for i, v in enumerate(qs, 1)
        if v is not None
    }


COLUMNS = [
    {"published": "2012-12", "values": _levels(y2011=[100] * 4, y2012=[100] * 3)},
    {
        "published": "2013-01",
        "values": _levels(y2011=[100] * 4, y2012=[100, 100, 100, 99.9]),
    },
    # a new price base: every level doubles, and 2012 is revised up
    {"published": "2013-09", "values": _levels(y2011=[200] * 4, y2012=[204] * 4)},
    {
        "published": "2014-01",
        "values": _levels(y2011=[200] * 4, y2012=[204] * 4, y2013=[208.08] * 4),
    },
]


@pytest.mark.parametrize(
    "label, month",
    [
        ("Sep-61 [1954 prices]", "1961-09"),
        ("Dec-99", "1999-12"),
        ("Jan-13\nM1", "2013-01"),
        ("Nov-24  1st", "2024-11"),
        ("May- 2026 1st", "2026-05"),
        ("June-26 QNA", "2026-06"),
        ("Aug- 26 1st ", "2026-08"),
        ("Sep-26 [2024 prices]\nQNA", "2026-09"),
        ("Publication date and time period ", None),
    ],
)
def test_publication_month_reads_every_label_style(label, month):
    assert rt.publication_month(label) == month


def test_growth_is_from_the_first_publication_with_the_fourth_quarter():
    rows = rt.first_annual_growth(COLUMNS)
    # 2012 is as first published, not as revised; 2013 is within the new base
    assert rows == [
        {"period": "2012", "value": 0.0, "published": "2013-01"},
        {"period": "2013", "value": 2.0, "published": "2014-01"},
    ]
    assert str(rows[0]["value"]) == "0.0"  # -0.025% is 0.0, never -0.0


def test_years_published_before_the_database_began_are_left_out():
    # the database's first column holds years published before it began
    assert [r["period"] for r in rt.first_annual_growth(COLUMNS[1:])] == ["2013"]


@pytest.mark.parametrize("published", [None, "2003-01", "2013-09"])
def test_a_first_estimate_with_a_wrong_date_is_an_error_not_a_gap(published):
    with pytest.raises(FetchError, match="no first estimate for 2012"):
        rt.first_annual_growth([COLUMNS[0], dict(COLUMNS[1], published=published)])


def test_a_first_estimate_missing_a_quarter_is_an_error():
    gap = {k: v for k, v in COLUMNS[1]["values"].items() if k != "2011-Q2"}
    with pytest.raises(FetchError, match="no first estimate for 2012"):
        rt.first_annual_growth([COLUMNS[0], dict(COLUMNS[1], values=gap)])


def test_columns_are_read_across_the_sheets(monkeypatch):
    head = [
        ["Real-time database", "", ""],
        ["Publication date and time period", "", ""],
    ]
    sheets = {
        "Cover_sheet": [],
        "2018 - ": [head[0], [head[1][0], "Feb-19\n1st", ""], ["Q4 2018", 3.0, ""]],
        "2004 - 2017": [head[0], [head[1][0], "Jan-04\nM1", "Feb-04\nM2"], ["Q4 2003", 1.0, 2.0], ["Q1 2004", "", ""]],
    }  # fmt: skip
    monkeypatch.setattr(rt, "sheet_names", lambda path: list(sheets))
    monkeypatch.setattr(rt, "read_sheet", lambda path, name: sheets[name])
    assert rt.parse_columns("x.xlsx") == [
        {"published": "2004-01", "values": {"2003-Q4": 1.0}},
        {"published": "2004-02", "values": {"2003-Q4": 2.0}},
        {"published": "2019-02", "values": {"2018-Q4": 3.0}},
    ]
    del sheets["2018 - "], sheets["2004 - 2017"]
    with pytest.raises(FetchError):
        rt.parse_columns("x.xlsx")


def test_committed_first_estimates_match_what_ons_announced():
    """The annual growth ONS stated in each year's first quarterly GDP bulletin
    (27 January 2015, then February 2021 and 2023 to 2026), and for 2012 as
    the press quoted the 25 January 2013 release: "flat"."""
    data = build.read_json(PUBLIC_DATA / "vintages" / "gdp.json")
    first = {o["period"]: o["value"] for o in data["outturn_first_release"]}
    announced = {
        "2012": 0.0, "2014": 2.6, "2020": -9.9, "2022": 4.0,
        "2023": 0.1, "2024": 0.9, "2025": 1.3,
    }  # fmt: skip
    assert {y: first[y] for y in announced} == announced
    # every year from the first the chart draws, without a gap
    assert list(first) == [str(y) for y in range(1982, int(max(first)) + 1)]


class _DownFetcher:
    def __getattr__(self, name):
        def down(*args, **kwargs):
            raise FetchError("ONS is down")

        return down


def test_a_failed_source_keeps_the_last_data_and_blocks_nothing(tmp_path, monkeypatch):
    r = registry.load()
    failed = fetch.fetch_all(
        r, _DownFetcher(), date(2026, 12, 27), {fetch.GDP_FIRST_RELEASE}
    )[fetch.GDP_FIRST_RELEASE]
    assert failed.status == "failed"
    committed = build.read_json(PUBLIC_DATA / "vintages" / "gdp.json")
    payloads = {
        s.id: build.read_json(PUBLIC_DATA / "series" / f"{s.id}.json") for s in r.series
    }
    shutil.copytree(PUBLIC_DATA / "vintages", tmp_path / "vintages")
    monkeypatch.setattr(build, "REPO_ROOT", tmp_path)
    report = build.Report()
    build.build_vintages(
        payloads,
        build.latest_efo(),
        tmp_path,
        "2026-12-27T00:00:00Z",
        date(2026, 12, 27),
        report,
        first_release=failed,
    )
    after = build.read_json(tmp_path / "vintages" / "gdp.json")
    assert after["outturn_first_release"] == committed["outturn_first_release"]
    assert after["outturn"]
    assert report.errors == []
    assert any("ONS is down" in note for note in report.notes)


def test_a_file_cut_short_keeps_the_last_data():
    committed = build.read_json(PUBLIC_DATA / "vintages" / "gdp.json")
    short = fetch.Fetched(
        observations=[{"period": "2025", "value": 1.3, "published": "2026-02"}]
    )
    report = build.Report()
    kept = build.gdp_first_release(short, committed, report)
    assert kept["outturn_first_release"] == committed["outturn_first_release"]
    assert "years missing: 1982" in report.notes[0] and report.errors == []
    # nothing fetched and nothing held: no list, so the page shows no toggle
    assert build.gdp_first_release(None, None, report) == {}


def test_a_first_estimate_held_is_never_changed():
    committed = build.read_json(PUBLIC_DATA / "vintages" / "gdp.json")
    held = committed["outturn_first_release"]
    rows = [{k: o[k] for k in ("period", "value", "published")} for o in held]
    rows[-1]["value"] += 1
    rows.append({"period": "2026", "value": 1.2, "published": "2027-02"})
    report = build.Report()
    out = build.gdp_first_release(fetch.Fetched(observations=rows), committed, report)[
        "outturn_first_release"
    ]
    assert out[:-1] == held and out[-1]["value"] == 1.2
    assert len(report.notes) == 1 and held[-1]["period"] in report.notes[0]


def test_a_problem_is_reported_for_the_stale_data_issue(tmp_path, monkeypatch):
    import json
    from types import SimpleNamespace

    from country_diagnostic_data import calendar, cli

    report = build.Report()
    monkeypatch.setattr(fetch, "fetch_all", lambda *a, **k: {})
    monkeypatch.setattr(fetch, "add_first_published", lambda *a, **k: None)
    monkeypatch.setattr(calendar, "build_calendar", lambda *a, **k: {})
    monkeypatch.setattr(build, "build_all", lambda *a, **k: report)
    out = tmp_path / "summary.json"
    args = SimpleNamespace(
        country="uk", today="2026-12-27", max_age=0, offline=True, summary=str(out)
    )
    assert cli.cmd_build(args) == 0
    assert json.loads(out.read_text())["stale_sources"] == {}
    build.gdp_first_release(fetch._fail(FetchError("HTTP 503")), None, report)
    assert cli.cmd_build(args) == 0
    stale = json.loads(out.read_text())["stale_sources"]
    assert list(stale) == ["GDP as first published"]
    assert "HTTP 503" in stale["GDP as first published"]
