"""Published amounts (pipeline/config/us/published_amounts.yaml) on the
Households tab: they win over policyengine-us's values, whose own figure stays
beside them under ``policyengine`` so us-validate can compare the two."""

from __future__ import annotations

import yaml

from .paths import US_REGISTRY_FILE

PUBLISHED_FILE = US_REGISTRY_FILE.with_name("published_amounts.yaml")
IRS_NOTE = {
    True: "The {year} amounts are the IRS's published figures ({source}).",
    False: "Some {year} amounts are policyengine-us's projections, not the IRS's published figures.",
}
SNAP_NOTE = {
    True: "FY{year} amounts are the published figures ({source}).",
    False: "Amounts marked projected are policyengine-us's uprated values, not USDA's published figures.",
}


def load() -> dict:
    """{"irs"|"ssa"|"snap": {year: entry}}"""
    return yaml.safe_load(PUBLISHED_FILE.read_text()) or {}


def _entry(config: dict, kind: str, year) -> dict:
    return (config.get(kind) or {}).get(int(year)) or {}


def _mark(row: dict, entry: dict, published: bool) -> None:
    row["published"] = published
    row["source"] = entry["source"] if published else None
    row["source_url"] = entry["source_url"] if published else None


def apply(
    irs: dict | None, snap: dict | None, ssi: dict | None, config: dict | None = None
) -> None:
    """Put the published values in, in place. Starts from the model's value
    each time, so it can run again on a committed file."""
    config = load() if config is None else config
    if irs:
        year = irs["years"][-1]
        entry = _entry(config, "irs", year)
        for row in irs["rows"]:
            value = (entry.get("amounts") or {}).get(row["key"])
            row[year] = row["policyengine"] if value is None else float(value)
            _mark(row, entry, value is not None)
        done = all(r["published"] for r in irs["rows"])
        _mark(irs, entry, done)
        irs["note"] = IRS_NOTE[done].format(year=year, source=entry.get("source"))
    if snap:
        year = snap["fiscal_years"][-1]
        entry = _entry(config, "snap", year)
        for row in snap["rows"]:
            cell = row[f"fy{year}"]
            value = (entry.get("amounts") or {}).get(row["household_size"])
            if value is None:
                cell["value"] = cell["policyengine"]
                cell["projected"] = True
            else:
                cell["value"], cell["projected"] = float(value), False
            _mark(cell, entry, value is not None)
        done = all(r[f"fy{year}"]["published"] for r in snap["rows"])
        snap["note"] = SNAP_NOTE[done].format(year=year, source=entry.get("source"))
    if ssi:
        entry = _entry(config, "ssa", ssi["year"])
        for row in ssi["rows"]:
            value = (entry.get("amounts") or {}).get(row["key"])
            if value is not None:
                row["after_approx"] = float(value)
            _mark(row, entry, value is not None)


def differences(households: dict) -> list[str]:
    """Where a published amount and policyengine-us's differ."""
    out = []

    def compare(name: str, published: bool, value, model) -> None:
        if published and model is not None and abs(value - model) > 0.005:
            out.append(
                f"households.json: {name} is {value:,.2f} as published, {model:,.2f} in policyengine-us"
            )

    indexing = households.get("indexing") or {}
    if irs := indexing.get("irs"):
        year = irs["years"][-1]
        for r in irs["rows"]:
            compare(f"{r['label']} {year}", r["published"], r[year], r["policyengine"])
    if snap := indexing.get("snap"):
        year = snap["fiscal_years"][-1]
        for r in snap["rows"]:
            c = r[f"fy{year}"]
            name = f"SNAP FY{year}, household of {r['household_size']}"
            compare(name, c["published"], c["value"], c["policyengine"])
    if ssi := (households.get("social_security") or {}).get("ssi"):
        for r in ssi["rows"]:
            name = f"SSI {ssi['year']}, {r['label'].lower()}"
            model = (r["policyengine"] or {}).get("value")
            compare(name, r["published"], r["after_approx"], model)
    return out


# the family's rows that add up to its net income; the EITC and the child tax
# credit are already inside federal income tax
SIGNS = {
    "employment_income": 1,
    "income_tax": -1,
    "employee_payroll_tax": -1,
    "state_income_tax": -1,
}
INSIDE_INCOME_TAX = {"eitc", "ctc_value"}


def family_errors(family: dict | None) -> list[str]:
    """Market income + benefits + refundable credits - taxes is net income, the
    listed rows account for all of it, and the listed credits account for all of
    the gap between income tax before and after credits (within whole-dollar
    rounding)."""
    errors = []
    for y in (family or {}).get("years", []):
        t = family["totals"][y]
        net = t["household_net_income"]
        total = (
            t["household_market_income"]
            + t["household_benefits"]
            + t["household_refundable_tax_credits"]
            - t["household_tax_before_refundable_credits"]
        )
        if abs(total - net) > 0.05:
            errors.append(
                f"example family {y}: income, benefits, credits and taxes give {total:,.2f}, net income is {net:,.2f}"
            )
        rows = [
            r
            for r in family["rows"]
            if r["variable"] not in INSIDE_INCOME_TAX | {"household_net_income"}
        ]
        listed = sum(SIGNS.get(r["variable"], 1) * r[y] for r in rows)
        if abs(listed - net) > 0.5 * (len(rows) + 1):
            errors.append(
                f"example family {y}: the listed rows add up to {listed:,.0f}, net income is {net:,.0f}; is a benefit or tax missing from FAMILY_VARS in pe_run.py?"
            )
        if "income_tax_before_credits" not in t:  # a file from before this total
            continue
        row = {r["variable"]: r[y] for r in family["rows"]}
        credits = sum(row.get(v, 0) for v in INSIDE_INCOME_TAX)
        used = t["income_tax_before_credits"] - row["income_tax"]
        if abs(credits - used) > 0.5 * (len(INSIDE_INCOME_TAX) + 1):
            errors.append(
                f"example family {y}: the listed credits add up to {credits:,.0f}, but credits take {used:,.0f} off federal income tax; is a credit shown before its limits?"
            )
    return errors
