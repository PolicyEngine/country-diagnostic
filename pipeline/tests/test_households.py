"""Triple lock and Universal Credit uprating rules."""

import json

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


# --- the other example households: worked out by hand from published rates ---

YEARS = ("2026-27", "2027-28")
PERSONAL_ALLOWANCE = 12570  # frozen; also the annual National Insurance threshold
UC_TAPER = 0.55


def _config() -> dict:
    import yaml

    return yaml.safe_load(hh.HOUSEHOLDS_CONFIG.read_text())


def _file_years() -> tuple[str, ...]:
    """The two years in the committed file; they move on each October, when
    September CPI is out, before the next year's rates are in the config."""
    return tuple(_households_json()["benefit_uprating"]["example_family"]["years"])


def _example(household_id: str) -> dict:
    if _file_years() != YEARS:
        pytest.skip(f"worked out by hand for {YEARS}; the file has {_file_years()}")
    found = {
        h["id"]: h for h in _households_json()["benefit_uprating"]["example_households"]
    }
    return found[household_id]


def _rows(household: dict, year: str) -> dict[str, float]:
    return {r["variable"]: r[year] for r in household["rows"]}


def test_single_pensioner_by_hand():
    """State Pension x 52. 2026-27: £12,547.60 is under the Personal Allowance.
    2027-28: £13,036.40 is £466.40 over, £93.28 of tax, all removed by the
    Pension Tax Allowance (HM Treasury explainer, example "Steph"). Above the
    Pension Credit guarantee in both years, so none is due."""
    pensioner = _example("single_pensioner")
    for year, weekly, guarantee, energy in (
        ("2026-27", 241.30, 238.00, 100),
        ("2027-28", 250.70, 247.30, 0),
    ):
        pension = round(weekly * 52, 2)
        assert weekly > guarantee
        tax = max(0.0, pension - PERSONAL_ALLOWANCE) * 0.20
        pension_tax_allowance = tax  # total income is the full new State Pension
        rows = _rows(pensioner, year)
        assert rows["state_pension"] == pension
        assert rows["winter_fuel_allowance"] == 200
        assert rows.get("household_energy_payment", 0) == energy
        assert not {"income_tax", "pension_credit", "warm_home_discount"} & set(rows)
        assert rows["hbai_household_net_income"] == pytest.approx(
            pension - tax + pension_tax_allowance + 200 + energy, abs=0.01
        )
    assert (13036.40 - PERSONAL_ALLOWANCE) * 0.20 == pytest.approx(93.28)


def test_single_parent_by_hand():
    """UC is the standard allowance, one child element and rent at the Leeds
    2-bedroom LHA (£775 a month), with nothing taken off for earnings; with
    Child Benefit it is under the £22,020 benefit cap."""
    parent = _example("single_parent")
    for year, allowance, child, benefit, energy in (
        ("2026-27", 424.90, 303.94, 27.05, 100),
        ("2027-28", 443.21, 314.58, 28.00, 0),
    ):
        uc = (allowance + child + 775) * 12
        child_benefit = benefit * 52
        assert uc + child_benefit < 22020
        rows = _rows(parent, year)
        # 2027-28: PolicyEngine's rates are unrounded, pence apart (shown on the card)
        assert rows["universal_credit"] == pytest.approx(uc, abs=0.05)
        assert rows["child_benefit"] == pytest.approx(child_benefit, abs=0.2)
        assert rows["warm_home_discount"] == 150
        assert rows.get("household_energy_payment", 0) == energy
        assert rows["hbai_household_net_income"] == pytest.approx(
            uc + child_benefit + 150 + energy, abs=0.25
        )
    lha = parent["lha"]
    assert (lha["cap_monthly"], lha["rent_monthly"]) == (775.00, 775.00)
    assert lha["uncovered_rent_monthly"] == 0


def test_minimum_wage_worker_by_hand():
    """35 hours x 52 weeks: £23,132.20, then £24,042.20, the £910 a year rise
    Budget 2026 gives. Tax 20% and National Insurance 8% above £12,570. UC is
    nil: 55% of net pay is more than the allowance and a shared-home rent."""
    worker = _example("minimum_wage_worker")
    shared_rate = 347.62  # Leeds shared accommodation rate, monthly
    pay = {}
    for year, hourly, allowance, energy in (
        ("2026-27", 12.71, 424.90, 100),
        ("2027-28", 13.21, 443.21, 0),
    ):
        pay[year] = round(hourly * 35 * 52, 2)
        tax = (pay[year] - PERSONAL_ALLOWANCE) * 0.20
        ni = (pay[year] - PERSONAL_ALLOWANCE) * 0.08
        net = pay[year] - tax - ni
        assert UC_TAPER * net / 12 > allowance + shared_rate
        rows = _rows(worker, year)
        assert rows["employment_income"] == pay[year]
        assert rows["income_tax"] == pytest.approx(-tax, abs=0.01)
        assert rows["national_insurance"] == pytest.approx(-ni, abs=0.01)
        assert "universal_credit" not in rows
        assert rows.get("household_energy_payment", 0) == energy
        assert rows["hbai_household_net_income"] == pytest.approx(
            net + energy, abs=0.02
        )
    assert pay["2027-28"] - pay["2026-27"] == pytest.approx(910)


def test_example_households_checked_against_published_rates():
    """Every check is the config's published rate times its periods, and the
    difference written out is PolicyEngine's amount less that."""
    rates = hh.published_rates(_config())
    assert rates["2027-28"]["new_state_pension"] == 250.70
    configured = {h["id"]: h for h in _config()["example_households"]}
    published = _households_json()["benefit_uprating"]["example_households"]
    ids = [h["id"] for h in published]
    if _file_years() == YEARS:
        assert ids == list(configured)
    # later years: one without its published rates yet is left out
    assert set(ids) <= set(configured)
    for h in published:
        checks = configured[h["id"]]["checks"]
        assert len(h["published_check"]) == len(checks) * len(_file_years())
        by_label = {c["label"]: c for c in checks}
        for c in h["published_check"]:
            spec = by_label[c["label"]]
            assert c["rate"] == rates[c["year"]][spec["rate"]]
            assert c["published"] == round(c["rate"] * c["periods"], 2)
            assert c["difference"] == round(c["policyengine"] - c["published"], 2)
            assert abs(c["difference"]) < 0.25
        assert hh.family_errors(h, h["id"]) == []


def test_the_familys_child_benefit_is_checked_against_the_published_rates():
    """HMRC's weekly rates for two children times 52. PolicyEngine projects
    2027-28 as the 2026-27 rates raised by 3.5% CPI, not rounded to 5p."""
    family = _households_json()["benefit_uprating"]["example_family"]
    rates = hh.published_rates(_config())
    checks = {c["year"]: c for c in family.get("published_check", [])}
    for year, eldest, other in (("2026-27", 27.05, 17.90), ("2027-28", 28.00, 18.55)):
        assert rates[year]["child_benefit_eldest"] == eldest
        assert rates[year]["child_benefit_other"] == other
        if year in checks:
            c = checks[year]
            assert c["rate"] == pytest.approx(eldest + other)
            assert c["published"] == pytest.approx((eldest + other) * 52)
            assert c["policyengine"] == family["years"][year]["child_benefit"]
            assert c["difference"] == round(c["policyengine"] - c["published"], 2)
            assert abs(c["difference"]) < 1.5


def test_standard_allowance_paths_carry_dwps_published_rate():
    """The Act's arithmetic gives £666.96 for a couple in 2026-27; DWP's rate
    is £666.97, and the published one is shown."""
    paths = _households_json()["benefit_uprating"]["uc_act_2025"]["standard_allowance"]
    published = {
        k: {r["year"]: r["published"] for r in p["path"]} for k, p in paths.items()
    }
    assert published["COUPLE_OLD"]["2026-27"] == 666.97
    assert published["SINGLE_OLD"]["2026-27"] == 424.90
    for k, rows in published.items():
        item = f"uc_sa_{k.lower()}"
        assert rows["2027-28"] == hh.published_rates(_config())["2027-28"][item]


def test_no_internal_notes_in_the_public_file():
    text = json.dumps(_households_json(), ensure_ascii=False)
    for word in ("open_question", "PLAN.md", "Vahid"):
        assert word not in text


def test_the_familys_income_tax_is_after_the_marriage_allowance_its_note_names():
    family = _households_json()["benefit_uprating"]["example_family"]
    assert "Marriage Allowance (£252 a year)" in family["rows_note"]
    rows = {r["variable"]: r for r in family["rows"]}
    for fy in family["years"]:
        before = (rows["employment_income"][fy] - 12_570) * 0.2
        assert rows["income_tax"][fy] == -(before - 252)


def test_example_household_that_cannot_be_computed_is_left_out(capsys):
    """A year with no published rate yet never stops the refresh."""
    out = hh.example_households(_config(), [2098, 2099], None, ([], []))
    assert out == []
    err = capsys.readouterr().err
    for h in _config()["example_households"]:
        assert (
            f"::warning::example household {h['id']} left out: KeyError: '2098-99'"
            in err
        )


@pytest.mark.policyengine
def test_example_households_match_a_fresh_calculation():
    pe = pytest.importorskip("policyengine")
    years = [int(y[:4]) for y in _file_years()]
    fresh = hh.example_households(
        _config(), years, pe.uk.calculate_household, hh.hbai_parts()
    )
    assert fresh == _households_json()["benefit_uprating"]["example_households"]
