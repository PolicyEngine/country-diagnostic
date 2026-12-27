"""policyengine-us inputs for the US Households tab, printed as JSON.

Runs in-process when ``policyengine`` with the US model is importable, or as
a script under another interpreter (``PE_US_PYTHON``) so the pipeline's own
environment need not carry the model. Standalone: imports nothing from this
package.
"""

from __future__ import annotations

import json
import sys

FAMILY = {
    "label": "Married couple, children aged 5 and 8, one earner on $30,000, renting for $1,200 a month in Columbus, Ohio",
    "people": [
        {
            "age": 35,
            "employment_income": 30_000,
            "rent": 14_400,
            "is_tax_unit_head": True,
        },
        {"age": 35, "is_tax_unit_spouse": True},
        {"age": 8, "is_tax_unit_dependent": True},
        {"age": 5, "is_tax_unit_dependent": True},
    ],
    "tax_unit": {"filing_status": "JOINT"},
    "household": {"state_code": "OH", "county_fips": "39049"},
}
FAMILY_VARS = [
    ("employment_income", "Earnings"),
    ("income_tax", "Federal income tax (after credits)"),
    ("eitc", "Earned income tax credit"),
    # the credit received: what is used against tax plus the refundable part
    # (`ctc` is the credit before either limit)
    ("ctc_value", "Child tax credit"),
    ("employee_payroll_tax", "Payroll tax (employee)"),
    ("state_income_tax", "Ohio income tax"),
    ("snap", "SNAP"),
    ("free_school_meals", "Free school meals"),
    ("household_net_income", "Net income"),
]
# what net income is made of, and the tax the credits come off, to check that
# the rows above account for both
FAMILY_TOTALS = [
    "household_market_income",
    "household_benefits",
    "household_refundable_tax_credits",
    "household_tax_before_refundable_credits",
    "income_tax_before_credits",
    "household_net_income",
]
PARAMS = {
    "standard_deduction_single": "gov.irs.deductions.standard.amount.SINGLE",
    "standard_deduction_joint": "gov.irs.deductions.standard.amount.JOINT",
    "ctc_per_child": "gov.irs.credits.ctc.amount.base[0].amount",
    "eitc_max_3_children": "gov.irs.credits.eitc.max[3].amount",
    "ssi_individual_monthly": "gov.ssa.ssi.amount.individual",
    "ssi_couple_monthly": "gov.ssa.ssi.amount.couple",
    "fpg_first_person": "gov.hhs.fpg.first_person.CONTIGUOUS_US",
    "fpg_additional_person": "gov.hhs.fpg.additional_person.CONTIGUOUS_US",
    "ss_threshold_base_single": "gov.irs.social_security.taxability.threshold.base.main.SINGLE",
    "ss_threshold_base_joint": "gov.irs.social_security.taxability.threshold.base.main.JOINT",
    "ss_threshold_adjusted_single": "gov.irs.social_security.taxability.threshold.adjusted_base.main.SINGLE",
    "ss_threshold_adjusted_joint": "gov.irs.social_security.taxability.threshold.adjusted_base.main.JOINT",
    "niit_single": "gov.irs.investment.net_investment_income_tax.threshold.SINGLE",
    "niit_joint": "gov.irs.investment.net_investment_income_tax.threshold.JOINT",
    "additional_medicare_single": "gov.irs.payroll.medicare.additional.exclusion.SINGLE",
    "additional_medicare_joint": "gov.irs.payroll.medicare.additional.exclusion.JOINT",
    "capital_loss_limit": "gov.irs.capital_gains.loss_limit.SINGLE",
    "federal_minimum_wage": "gov.dol.minimum_wage",
}
SNAP = "gov.usda.snap.max_allotment.main.CONTIGUOUS_US.{n}"
YEARS = (2026, 2027)


def _find(result: dict, var: str) -> float | None:
    for rows in result.values():
        if isinstance(rows, list):
            vals = [r[var] for r in rows if isinstance(r, dict) and var in r]
            if vals:
                return float(sum(vals))
        elif isinstance(rows, dict) and var in rows:
            return float(rows[var])
    return None


def run() -> dict:
    from importlib.metadata import version

    import policyengine as pe
    from policyengine_us import CountryTaxBenefitSystem

    params = CountryTaxBenefitSystem().parameters
    out: dict = {
        "versions": {
            "policyengine": version("policyengine"),
            "policyengine_us": version("policyengine-us"),
        },
        "params": {},
        "snap_max_allotment": {},
        "family": {"label": FAMILY["label"], "years": {}, "totals": {}},
        "ssa_uprating": {},
    }
    for key, path in PARAMS.items():
        out["params"][key] = {
            str(y): float(params.get_child(path)(f"{y}-06-01")) for y in YEARS
        }
    for fy in YEARS:  # fiscal year FY starts 1 October of FY-1
        out["snap_max_allotment"][str(fy)] = {
            str(n): float(params.get_child(SNAP.format(n=n))(f"{fy - 1}-10-01"))
            for n in range(1, 9)
        }
    for y in range(2012, 2029):
        v = params.get_child("gov.ssa.uprating")(f"{y}-01-01")
        if v is not None:
            out["ssa_uprating"][str(y)] = float(v)
    for y in YEARS:
        r = pe.us.calculate_household(
            people=FAMILY["people"],
            marital_unit=[{"members": [0, 1]}, {"members": [2]}, {"members": [3]}],
            tax_unit=FAMILY["tax_unit"],
            household=FAMILY["household"],
            year=y,
            extra_variables=[v for v, _ in FAMILY_VARS] + FAMILY_TOTALS[:-1],
        )
        r = r.to_dict() if hasattr(r, "to_dict") else dict(r)
        out["family"]["years"][str(y)] = {v: _find(r, v) for v, _ in FAMILY_VARS}
        out["family"]["totals"][str(y)] = {v: _find(r, v) for v in FAMILY_TOTALS}
    out["family"]["variables"] = [
        {"variable": v, "label": lab} for v, lab in FAMILY_VARS
    ]
    return out


if __name__ == "__main__":
    json.dump(run(), sys.stdout)
