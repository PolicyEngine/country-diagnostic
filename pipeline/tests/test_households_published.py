"""UK Households: published 2027-28 rates, the UC Act wording and the
example family's rows."""

import json

import pytest
from country_diagnostic_data import households, validate
from country_diagnostic_data.paths import PUBLIC_DATA


def test_uc_act_2027_28_starts_from_the_amount_before_the_uplift():
    path = households.uc_act_path(
        400.14, {"2026-27": 3.8, "2027-28": 3.5}, {"2026-27": 2.3, "2027-28": 3.1}
    )
    out = households.uc_explanation(path, {"uc_sa_single_old": 443.21}, 424.90)
    assert (out["start"], out["after_cpi"], out["after"]) == (415.35, 429.88, 443.21)
    assert out["rise_percent"] == 4.3
    # not 424.90 x 1.035 x 1.031 (= 453.40)
    assert "before its 2.3% uplift" in out["text"]


def test_family_rows_add_up_and_a_missing_amount_fails():
    totals = {
        "2026-27": {
            "adds": {
                "employment_income": 20000.0,
                "universal_credit": 17422.02,
                "warm_home_discount": 150.0,
            },
            "subtracts": {"income_tax": 1234.0, "national_insurance": 594.4},
        }
    }
    rows = households.family_rows(totals)
    assert [r["variable"] for r in rows][0] == "employment_income"
    assert rows[-1]["2026-27"] == 35743.62
    fam = {"years": {"2026-27": {"hbai_household_net_income": 35743.62}}, "rows": rows}
    assert households.family_errors(fam) == []
    fam["rows"] = [r for r in rows if r["variable"] != "warm_home_discount"]
    assert len(households.family_errors(fam)) == 1


@pytest.mark.skipif(not (PUBLIC_DATA / "households.json").exists(), reason="no output")
def test_committed_family_rows_add_up_and_differences_are_warnings():
    hh = json.loads((PUBLIC_DATA / "households.json").read_text())
    assert households.family_errors(hh["benefit_uprating"]["example_family"]) == []
    warnings = validate.household_warnings()
    assert all("as published" in w for w in warnings)
