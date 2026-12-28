"""Each heat-map row holds the months before its tab's grid, so Overview can
show tabs that end in different months side by side."""

import json
from datetime import date

import pytest
from country_diagnostic_data import build as uk_build
from country_diagnostic_data import periods
from country_diagnostic_data.paths import REPO_ROOT
from country_diagnostic_data.registry import load as load_uk
from country_diagnostic_data.us import build as us_build
from country_diagnostic_data.us import calendar as us_calendar
from country_diagnostic_data.us.registry import load as load_us


@pytest.mark.parametrize(
    "country, build, load",
    [
        ("uk", uk_build.build_heatmaps, load_uk),
        ("us", us_build.build_heatmaps, load_us),
    ],
)
def test_rows_hold_six_months_before_the_grid(
    country, build, load, tmp_path, monkeypatch
):
    monkeypatch.setattr(uk_build, "REPO_ROOT", tmp_path)
    data = REPO_ROOT / "public" / "data" / country
    registry = load()
    payloads = {
        s.id: json.loads(path.read_text())
        for s in registry.series
        if (path := data / "series" / f"{s.id}.json").exists()
    }
    build(registry, payloads, tmp_path, "2026-12-27T00:00:00Z", uk_build.Report())
    files = sorted((tmp_path / "heatmap").glob("*.json"))
    assert files
    for path in files:
        tab = json.loads(path.read_text())
        assert len(tab["columns"]) == 12
        first = periods.add_months(tab["columns"][0], -6)
        for row in (r for g in tab["groups"] for r in g["rows"]):
            assert [c["period"] for c in row["cells"]] == [
                periods.add_months(first, k) for k in range(18)
            ]
            # an empty month is one the series has no value for
            held = {
                periods.to_grid_month(o["period"], row["period_convention"])
                for o in payloads[row["series"]]["transformed"]
                if o["value"] is not None
            }
            for c in row["cells"]:
                assert (c["value"] is not None) == (c["period"] in held)


def test_us_labels_name_the_level_not_the_heat_maps_change():
    """Cards, tooltips and downloads print these labels over published levels;
    the heat map adds its own "12-month change"."""
    wrong = [s.id for s in load_us().series if ", change on a year" in s.label]
    assert not wrong


def test_the_fomc_dates_only_the_target_range():
    assert us_calendar.FOMC_SERIES == ["fed_target_lower", "fed_target_upper"]
    # the first run after the change: the committed file still has an FOMC date
    s = next(s for s in load_us().series if s.id == "fed_funds")
    none = {"last_release": None, "next_release": None}
    before = {
        "data_through": "2026-11",
        "release": {"last_release": "2026-12-09", "next_release": "2027-01-27"},
    }
    status = uk_build.staleness(s, "2026-11", none, before, date(2026, 12, 28))
    assert status == ("ok", None)
    # a series that stops is still caught by its age
    status, _ = uk_build.staleness(s, "2026-11", none, None, date(2027, 4, 30))
    assert status == "stale"
