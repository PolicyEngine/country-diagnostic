"""Transforms, the 2016-19 baseline, and staleness with a frozen clock."""

from datetime import date

import pytest
from country_diagnostic_data import baseline as bl
from country_diagnostic_data import build, periods, transforms
from country_diagnostic_data.registry import load


def _monthly(start, values):
    return [
        {"period": periods.add_months(start, i), "value": v, "label": None}
        for i, v in enumerate(values)
    ]


def test_pct_change_12m_and_3m_on_3m():
    obs = _monthly("2024-01", [100.0] * 12 + [110.0] * 12)
    tr = {o["period"]: o["value"] for o in transforms.apply("pct_change_12m", obs, "M")}
    assert tr["2024-12"] is None and tr["2025-01"] == pytest.approx(10.0)
    obs = _monthly("2025-01", [1, 1, 1, 2, 2, 2])
    tr = {
        o["period"]: o["value"]
        for o in transforms.apply("pct_change_3m_on_3m", obs, "M")
    }
    assert tr["2025-06"] == pytest.approx(100.0)


def test_rolling_sums_and_fiscal_year_to_date():
    obs = _monthly("2024-04", [10.0] * 24)
    gdp = {p: 100.0 for p in (periods.add_months("2024-04", i) for i in range(24))}
    tr = {
        o["period"]: o["value"]
        for o in transforms.apply("rolling_12m_sum_pct_gdp", obs, "M", gdp)
    }
    assert tr["2025-03"] == pytest.approx(10.0) and tr["2025-02"] is None
    fytd = transforms.fytd_sum(obs)
    assert fytd[0] == {"period": "2024-04", "value": 10.0, "fiscal_year": "2024-25"}
    assert [o["value"] for o in fytd if o["period"] in ("2025-03", "2025-04")] == [
        120.0,
        10.0,
    ]


def test_ratio_matches_on_label():
    num = [{"period": "2026-08", "value": 700.0, "label": "2026 JUL-SEP"}]
    den = [{"period": "2026-08", "value": 1750.0, "label": "2026 JUL-SEP"}]
    assert transforms.match_ratio(num, den)[0]["value"] == pytest.approx(0.4)
    den[0]["label"] = "2026 AUG-OCT"
    with pytest.raises(ValueError):
        transforms.match_ratio(num, den)


def test_plan_cpi_example():
    """PLAN.md: October 2026 CPI 3.6% is 2.0 SD above the 2016-19 mean (1.91, sample SD 0.86)."""
    import json

    from country_diagnostic_data.paths import PUBLIC_DATA

    series = json.loads((PUBLIC_DATA / "series" / "cpi.json").read_text())
    base = bl.stats(series["transformed"], "M")
    assert base["n"] == 48 and not base["short"] and base["coloured"]
    assert round(base["mean"], 2) == 1.91 and round(base["sd"], 2) == 0.86
    assert round(bl.zscore(3.6, base), 1) == 2.0


def test_baseline_sample_sd_short_history_and_minimum():
    full = [
        {"period": periods.add_months("2016-01", i), "value": float(i % 2)}
        for i in range(48)
    ]
    base = bl.stats(full, "M")
    assert base["mean"] == 0.5 and base["sd"] == pytest.approx(
        0.50529, abs=1e-4
    )  # ddof = 1
    short = [
        {"period": periods.add_months("2017-01", i), "value": 1.0 + i % 2}
        for i in range(36)
    ]
    base = bl.stats(short, "M")
    assert (
        base["short"]
        and base["coloured"]
        and "Short baseline: 2017-19" in base["flags"]
    )
    too_short = [
        {"period": periods.add_months("2018-03", i), "value": 1.0} for i in range(22)
    ]
    base = bl.stats(too_short, "M")
    assert not base["coloured"] and base["flags"] == ["No pre-2020 baseline"]
    assert bl.zscore(5.0, base) is None


def test_lfs_rolling_quarters_count_by_grid_month():
    # LFS values dated by middle month: Dec 2015 (Nov-Jan) sits in the January 2016 column
    obs = [
        {"period": periods.add_months("2015-12", i), "value": 4.0 + (i % 3)}
        for i in range(48)
    ]
    assert bl.stats(obs, "M", convention="middle_month_of_rolling_quarter")["n"] == 48


def test_sd_floor_and_clamp():
    flat = [
        {"period": periods.add_months("2016-01", i), "value": 0.5} for i in range(48)
    ]
    base = bl.stats(flat, "M", sd_floor=0.25)
    assert bl.zscore(1.0, base) == 2.0
    assert bl.clamp(7.5) == 3.0 and bl.clamp(-4) == -3.0


def test_staleness_with_a_frozen_clock():
    s = load().get("cpi")
    release = {"last_release": "2026-11-18", "next_release": "2026-12-16"}
    assert build.staleness(s, "2026-10", release, None, date(2026, 12, 14))[0] == "ok"
    previous = {"data_through": "2026-10", "release": release}
    # next release 16 Dec + 2 working days = 18 Dec; still no November value on 21 Dec
    assert (
        build.staleness(s, "2026-10", release, previous, date(2026, 12, 18))[0] == "ok"
    )
    assert (
        build.staleness(s, "2026-10", release, previous, date(2026, 12, 21))[0]
        == "stale"
    )
    # a release that came out with no new period (GDP's second estimate) is not late
    second = {"last_release": "2026-12-16", "next_release": "2027-01-20"}
    assert (
        build.staleness(s, "2026-10", second, previous, date(2026, 12, 21))[0] == "ok"
    )
    # per-frequency limit: a monthly series more than 100 days old
    assert (
        build.staleness(s, "2026-06", release, None, date(2026, 12, 14))[0] == "stale"
    )


def test_only_revisions_larger_than_usual_moves_need_review():
    # the Chicago Fed index: 0.33 -> 0.32 is 3%, but nothing on its scale
    activity = build.typical_change([0.33, 0.22, 0.11, 0.0, -0.11])
    assert not build.needs_review(0.33, 0.32, "index", activity)
    # borrowing moves by billions from month to month
    borrowing = build.typical_change([12000.0, 15500.0, 12200.0, 9000.0])
    assert not build.needs_review(12827.0, 10618.0, "gbp_m", borrowing)
    # a wrong unit, and a revision bigger than any usual move, still stop it
    assert build.needs_review(12827.0, 12.827, "gbp_m", borrowing)
    assert build.needs_review(12959.0, 8000.0, "gbp_m", borrowing)
    # an index level that hardly moves: 1.4% is far more than a usual month
    assert build.needs_review(144.9, 147.0, "index", 0.4)
    # percentages keep their own limit of 0.3 points
    assert not build.needs_review(4.7, 4.9, "percent", 0.1)
    assert build.needs_review(4.7, 5.2, "percent", 0.1)


def test_an_acknowledgement_with_a_detail_covers_only_that_change():
    flag = {"series": "x", "kind": "revision", "period": "2026-01", "detail": "1 -> 2"}
    entry = {"series": "x", "kind": "revision", "period": "2026-01"}
    assert build.is_acknowledged(flag, [entry])
    assert build.is_acknowledged(flag, [entry | {"detail": "1 -> 2"}])
    assert not build.is_acknowledged(flag, [entry | {"detail": "1 -> 3"}])
