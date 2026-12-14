"""Triple lock and Universal Credit uprating rules."""

import pytest
from country_diagnostic_data import households as hh


def test_triple_lock_april_2027():
    """Earnings 3.9% (KAC3 May-Jul 2026), CPI 3.5% (Sep 2026), floor 2.5% -> 3.9%;
    full new State Pension £241.30 -> £250.70 (DWP, 11 Nov 2026)."""
    rise, binding = hh.triple_lock_rise(3.5, 3.9)
    assert (rise, binding) == (3.9, "earnings")
    raw, rounded = hh.uprated_pension(241.30, rise)
    assert raw == pytest.approx(250.7107) and rounded == 250.70


def test_triple_lock_april_2025_known_case():
    """April 2025: DWP raised the full new State Pension from £221.20 to £230.25 (4.1%).
    The stored KAC3 May-July 2024 figure from ONS's October 2024 release is 4.1
    (first published 4.0 in September); September 2024 CPI was 1.7."""
    import json

    from country_diagnostic_data.paths import PUBLIC_DATA

    awe = {
        o["period"]: o
        for o in json.loads((PUBLIC_DATA / "series" / "awe_total.json").read_text())[
            "observations"
        ]
    }
    cpi = {
        o["period"]: o
        for o in json.loads((PUBLIC_DATA / "series" / "cpi.json").read_text())[
            "observations"
        ]
    }
    assert awe["2024-07"]["first_published"] == 4.0
    earnings = hh._input(awe, "2024-07", "ONS KAC3", release="second")["value_used"]
    september_cpi = hh._input(cpi, "2024-09", "ONS D7G7")["value_used"]
    rise, binding = hh.triple_lock_rise(september_cpi, earnings)
    assert (rise, binding) == (4.1, "earnings")
    assert hh.uprated_pension(221.20, rise)[1] == 230.25


def test_april_2022_earnings_link_suspended():
    """Social Security (Up-rating of Benefits) Act 2021: CPI 3.1% applied, earnings 8.3% ignored."""
    assert hh.triple_lock_rise(3.1, 8.3, rule="cpi_or_floor") == (3.1, "cpi")
    assert hh.triple_lock_rise(0.5, -1.0) == (2.5, "floor")


def test_uc_act_2025_standard_allowance_path():
    """Universal Credit Act 2025 s.1: single 25+ £400.14 (2025-26) -> £424.90 -> £443.21;
    joint 25+ £628.10 -> £695.71 in 2027-28 (DWP rates)."""
    cpi = {"2026-27": 3.8, "2027-28": 3.5}
    uplift = {"2026-27": 2.3, "2027-28": 3.1, "2028-29": 4.0, "2029-30": 4.8}
    single = hh.uc_act_path(400.14, cpi, uplift)
    assert [r["amount_rounded"] for r in single] == [424.90, 443.21]
    assert hh.uc_act_path(628.10, cpi, uplift)[-1]["amount_rounded"] == 695.71
    # Step 1 uses the CPI-only amount, not the previous year's uplifted amount
    assert single[1]["cpi_only"] == pytest.approx(400.14 * 1.038 * 1.035, abs=1e-3)


def test_uprating_states():
    from datetime import date

    assert (
        hh.uprating_state(date(2026, 9, 1), 2027, False, "2026-10-28")
        == "inputs_pending"
    )
    assert (
        hh.uprating_state(date(2026, 10, 22), 2027, True, "2026-10-28") == "input_known"
    )
    assert (
        hh.uprating_state(date(2026, 12, 14), 2027, True, "2026-10-28") == "announced"
    )
    assert hh.uprating_state(date(2027, 4, 6), 2027, True, "2026-10-28") == "in_force"


@pytest.mark.policyengine
def test_example_family_matches_dwp_2027_28():
    """policyengine-uk: joint 25+ UC standard allowance £695.71 a month in 2027-28 and
    two child elements of £314.58 (DWP proposed rates 2027-28). Rent (£950 a month)
    is capped at UC's Local Housing Allowance for Leeds, 2 bedrooms, £775.00 a month
    (held at the April 2024 determination), not Housing Benefit's weekly rate."""
    pe = pytest.importorskip("policyengine")
    r = pe.uk.calculate_household(
        people=[
            {"age": 35, "employment_income": 20000},
            {"age": 33},
            {"age": 8},
            {"age": 5},
        ],
        household={
            "region": "YORKSHIRE",
            "rent": 11400,
            "tenure_type": "RENT_PRIVATELY",
            "brma": "LEEDS",
        },
        year=2027,
        extra_variables=[
            "uc_standard_allowance",
            "uc_child_element",
            "uc_housing_costs_element",
            "uc_LHA_cap",
        ],
    )
    assert r.benunit.uc_standard_allowance == pytest.approx(695.71 * 12, abs=0.1)
    assert r.benunit.uc_child_element == pytest.approx(2 * 314.58 * 12, abs=0.1)
    assert r.benunit.uc_LHA_cap == pytest.approx(775.00 * 12, abs=0.01)
    assert r.benunit.uc_housing_costs_element <= r.benunit.uc_LHA_cap + 0.01


def _households_json() -> dict:
    import json

    from country_diagnostic_data.paths import PUBLIC_DATA

    return json.loads((PUBLIC_DATA / "households.json").read_text())


def test_uprating_by_year_matches_known_aprils():
    """Actual April rises against September CPI (DWP benefit and pension rates)."""
    rows = {
        r["april"]: r
        for r in _households_json()["benefit_uprating"]["uprating_by_year"]
    }
    for year in ("2016", "2017", "2018", "2019"):  # WRWA 2016 s.11 freeze
        assert rows[year]["uc_standard_allowance_rise"] == 0.0
        assert rows[year]["citation"]["url"].endswith("/ukpga/2016/7/section/11")
    # without the £20 a week uplift: £317.82 -> £323.22 -> £324.84
    assert rows["2020"]["uc_standard_allowance_monthly"] == 323.22
    assert (
        rows["2020"]["uc_standard_allowance_rise"]
        == rows["2020"]["september_cpi"]
        == 1.7
    )
    assert rows["2021"]["uc_standard_allowance_rise"] == 0.5
    for year in ("2022", "2023", "2024", "2025"):
        assert rows[year]["uc_standard_allowance_rise"] == rows[year]["september_cpi"]
    # Universal Credit Act 2025: 3.8% CPI then 2.3% in 2026-27
    assert rows["2026"]["uc_standard_allowance_rise"] == pytest.approx(
        (1.038 * 1.023 - 1) * 100, abs=0.02
    )
    assert rows["2027"]["rates_basis"] == "DWP proposed rates"
    assert rows["2027"]["new_state_pension_weekly"] == 250.70
    assert rows["2016"]["new_state_pension_rise"] is None  # started April 2016


def test_example_family_lha_fields():
    lha = _households_json()["benefit_uprating"]["example_family"]["lha"]
    assert lha["cap_monthly"] == lha["uc_monthly_rate"] == 775.00
    assert lha["rent_monthly"] == 950.00
    assert lha["uncovered_rent_monthly"] == pytest.approx(
        lha["rent_monthly"] - lha["cap_monthly"]
    )
    assert lha["freeze_caveat"]["url"].startswith("https://www.legislation.gov.uk/")
