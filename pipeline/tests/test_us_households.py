"""US Households: the COLA rule reproduces every COLA SSA paid 2012-2026,
and the outputs on disk pass their schemas."""

import json

import pytest
from country_diagnostic_data.us import households, published, validate
from country_diagnostic_data.us.paths import US_DATA

# July-September CPI-W averages (BLS CWUR0000SA0), as SSA publishes them
Q3 = {
    2008: 215.495,
    2009: 211.013,
    2010: 213.976,
    2011: 223.233,
    2012: 226.936,
    2013: 230.327,
    2014: 234.242,
    2015: 233.278,
    2016: 234.981,
    2017: 239.668,
    2018: 246.352,
    2019: 250.200,
    2020: 253.412,
    2021: 268.421,
    2022: 291.901,
    2023: 301.236,
    2024: 308.729,
    2025: 317.265,
}


def _monthly(q3: dict) -> dict:
    return {f"{y}-{m:02d}": v for y, v in q3.items() for m in (7, 8, 9)}


def test_cola_rule_matches_published_colas():
    hist = households.cola_history(_monthly(Q3), first=2012)
    got = {h["year"]: h["cola_percent"] for h in hist}
    for year, cola in validate.PUBLISHED_COLAS.items():
        assert got[year] == pytest.approx(cola), year


def test_no_cola_keeps_the_old_base():
    hist = {h["year"]: h for h in households.cola_history(_monthly(Q3), first=2016)}
    assert hist[2016]["cola_percent"] == 0.0
    assert (
        hist[2017]["base_year"] == 2014
    )  # 2016's zero COLA leaves the 2014 base in place


def test_round_half_up():
    assert households._round_half_up(2.85, "0.1") == 2.9
    assert households._round_half_up(1.25, "0.1") == 1.3


@pytest.mark.skipif(
    not (US_DATA / "households.json").exists(), reason="no US households output yet"
)
def test_households_outputs_validate():
    errors = [e for e in validate.check_schema() if "households" in e or "frozen" in e]
    assert errors == []
    hh = json.loads((US_DATA / "households.json").read_text())
    assert hh["social_security"]["history"][-1]["cola_percent"] >= 0


@pytest.fixture
def hh():
    return json.loads((US_DATA / "households.json").read_text())


def _apply(hh, config):
    published.apply(
        hh["indexing"]["irs"],
        hh["indexing"]["snap"],
        hh["social_security"]["ssi"],
        config,
    )


def test_published_amounts_win_and_a_difference_from_the_model_is_reported(hh):
    hh["indexing"]["irs"]["rows"][0]["policyengine"] = 16550.0  # policyengine-us 2.2.3
    hh["indexing"]["snap"]["rows"][7]["fy2027"]["policyengine"] = 1852.18
    _apply(hh, published.load())
    row = hh["indexing"]["irs"]["rows"][0]
    assert (row["2027"], row["published"]) == (16600.0, True)
    assert row["source_url"].startswith("https://www.irs.gov/")
    cell = hh["indexing"]["snap"]["rows"][7]["fy2027"]
    assert (cell["value"], cell["projected"]) == (1841.0, False)
    assert [d.split(" is ")[0] for d in published.differences(hh)] == [
        "households.json: Standard deduction, single 2027",
        "households.json: SNAP FY2027, household of 8",
    ]


def test_a_year_not_in_the_config_falls_back_to_the_model(hh):
    hh["indexing"]["irs"]["rows"][0]["policyengine"] = 16550.0
    _apply(hh, {"irs": {2026: {}}})
    row = hh["indexing"]["irs"]["rows"][0]
    assert (row["2027"], row["published"], row["source"]) == (16550.0, False, None)
    assert "projections" in hh["indexing"]["irs"]["note"]
    assert all(r["fy2027"]["projected"] for r in hh["indexing"]["snap"]["rows"])
    assert published.differences(hh) == []


def test_the_family_rows_account_for_its_net_income(hh):
    fam = hh["example_family"]
    assert published.family_errors(fam) == []
    fam["rows"] = [r for r in fam["rows"] if r["variable"] != "free_school_meals"]
    assert len(published.family_errors(fam)) == 2
    fam["totals"]["2027"]["household_benefits"] -= 100
    assert len(published.family_errors(fam)) == 3
