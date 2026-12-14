"""Households tab: benefit uprating and the triple lock -> public/data/households.json.

Inputs are the first-published ONS values stored in public/data/series
(September CPI, D7G7; May-July AWE total pay growth, KAC3 dated July), the
facts in pipeline/config/households.yaml, and policyengine-uk parameters and
household calculations (imported lazily: ``uv sync --extra households``).
"""

from __future__ import annotations

import json
from datetime import date, datetime, timezone
from decimal import ROUND_HALF_UP, Decimal
from pathlib import Path

import yaml

from .paths import CONFIG_DIR, PUBLIC_DATA

HOUSEHOLDS_CONFIG = CONFIG_DIR / "households.yaml"
FLOOR = 2.5
FIRST_YEAR = 2012


# --- pure rules (tested without policyengine) -------------------------------------


def triple_lock_rise(
    cpi: float, earnings: float | None, floor: float = FLOOR, rule: str = "triple"
) -> tuple[float, str]:
    """The rise in per cent and which input set it ('earnings', 'cpi', 'floor')."""
    options = [("cpi", cpi), ("floor", floor)]
    if rule == "triple" and earnings is not None:
        options.insert(0, ("earnings", earnings))
    # ties: name the statutory input before the floor, earnings before CPI
    best = max(v for _, v in options)
    binding = next(name for name, v in options if v == best)
    return best, binding


def round_to(value: float, step: str = "0.05") -> float:
    """Round half up to a multiple of ``step`` (DWP publishes State Pension
    amounts in multiples of 5p)."""
    q = Decimal(str(value)) / Decimal(step)
    return float(q.quantize(Decimal(1), rounding=ROUND_HALF_UP) * Decimal(step))


def uprated_pension(previous: float, rise_percent: float) -> tuple[float, float]:
    raw = previous * (1 + rise_percent / 100)
    return round(raw, 4), round_to(raw)


def uc_act_path(
    base: float, september_cpi: dict[str, float], uplifts: dict[str, float]
) -> list[dict]:
    """Universal Credit Act 2025 s.1 standard allowance path.

    Step 1: the previous year's CPI-only amount (2025-26 amount in the first year).
    Step 2: raise by September CPI. Step 3: raise by the year's uplift.
    ``september_cpi`` is keyed by financial year ('2027-28' -> September 2026 CPI).
    """
    out, cpi_only = [], base
    for fy in sorted(uplifts):
        if fy not in september_cpi:
            break
        cpi_only = cpi_only * (1 + september_cpi[fy] / 100)
        amount = cpi_only * (1 + uplifts[fy] / 100)
        out.append(
            {
                "year": fy,
                "cpi": september_cpi[fy],
                "uplift": uplifts[fy],
                "cpi_only": round(cpi_only, 4),
                "amount": round(amount, 4),
                "amount_rounded": round(amount, 2),
            }
        )
    return out


def uprating_state(
    today: date, april_year: int, cpi_known: bool, announced: str | None
) -> str:
    if today >= date(april_year, 4, 6):
        return "in_force"
    if announced and today >= date.fromisoformat(announced):
        return "announced"
    if cpi_known:
        return "input_known"
    return "inputs_pending"


def fiscal_year(april_year: int) -> str:
    return f"{april_year}-{str(april_year + 1)[-2:]}"


# --- inputs ------------------------------------------------------------------------


def _series(sid: str) -> dict:
    return json.loads((PUBLIC_DATA / "series" / f"{sid}.json").read_text())


def _input(
    obs: dict[str, dict], period: str, source: str, release: str = "first"
) -> dict | None:
    """One uprating input. ``release="second"`` uses the figure as revised in
    the following month's release: for May-July earnings that is the October
    labour market release, published with September CPI, which is the figure
    DWP's rises match (checked for April 2020, 2025 and 2026, where the first
    and second releases differ by 0.1 pp)."""
    o = obs.get(period)
    if not o or o["value"] is None:
        return None
    fp, sp = o.get("first_published"), o.get("second_published")
    if release == "second" and sp is not None:
        used, basis = sp, "as published in the October release (with September CPI)"
    elif fp is not None and release == "first":
        used, basis = fp, "first published"
    elif release == "second" and fp is not None:
        used, basis = fp, "first published (no later release yet)"
    else:
        used, basis = (
            o["value"],
            "current estimate (ONS keeps earlier releases only from December 2015)",
        )
    return {
        "period": period,
        "value_used": used,
        "first_published": fp,
        "second_published": sp,
        "current": o["value"],
        "revised": abs(used - o["value"]) > 1e-9,
        "basis": basis,
        "recoverable": fp is not None,
        "source": source,
    }


def _param(params, path: str, when: str) -> float:
    node = params
    for part in path.split("."):
        node = (
            getattr(node, part)
            if not hasattr(node, "children") or part not in node.children
            else node.children[part]
        )
    return float(node(when))


def _rise(before: float | None, after: float | None) -> float | None:
    if before is None or after is None or before == 0:
        return None
    return round((after / before - 1) * 100, 2)


def uprating_by_year(history: list[dict], params, cfg: dict) -> list[dict]:
    """The rise actually applied each April, next to the September CPI that
    drove it: the UC standard allowance (single, 25 or over), the UC child
    element (CPI only throughout), and the basic and new State Pensions.

    Rates are policyengine-uk parameters (DWP's benefit and pension rates),
    except the April being announced, which uses DWP's proposed rates
    (dwp_rates_2027_28). The temporary £20 a week UC uplift is taken out."""
    h_cfg = cfg["uprating_history"]
    dwp = {i["parameter"]: i["value"] for i in cfg["dwp_rates_2027_28"]["items"]}
    dwp_year = int(
        cfg["dwp_rates_2027_28"]["source"].split("benefit-and-pension-rates-")[1][:4]
    )
    sa_path = "gov.dwp.universal_credit.standard_allowance.amount.SINGLE_OLD"
    child_path = "gov.dwp.universal_credit.elements.child.amount"
    nsp_path = "gov.dwp.state_pension.new_state_pension.amount"
    bsp_path = "gov.dwp.state_pension.basic_state_pension.amount"
    uplift = h_cfg["covid_uplift_monthly"]
    freeze = h_cfg["freeze"]

    def rate(path: str, year: int) -> float:
        if year == dwp_year and path in dwp:
            return dwp[path]
        return _param(params, path, f"{year}-04-30")

    def source(year: int) -> str:
        if year == dwp_year:
            return cfg["dwp_rates_2027_28"]["source"]
        return h_cfg["benefit_rates_url"]

    def underlying_sa(year: int) -> float:
        # 30 April 2020 and 2021 fall inside the uplift (6 Apr 2020 to 5 Oct 2021)
        value = rate(sa_path, year)
        return round(value - uplift, 2) if year in (2020, 2021) else value

    rows = []
    for h in history:
        year = int(h["april"])
        notes = []
        sa_before = sa_after = None
        if year >= h_cfg["uc_standard_allowance_from"]:
            sa_before, sa_after = underlying_sa(year - 1), underlying_sa(year)
        if year in (2020, 2021):
            notes.append(
                "UC standard allowance shown without the temporary £20 a week uplift "
                "(April 2020 to October 2021)."
            )
        if year in freeze["years"]:
            notes.append(
                "Working-age benefits, including the UC standard allowance, were frozen."
            )
        uc_act = (
            (cfg.get("uc_act_2025") or {})
            .get("uplift_percent", {})
            .get(fiscal_year(year))
        )
        if uc_act is not None:
            notes.append(
                "UC standard allowance (Universal Credit Act 2025 s.1): the CPI-only amount, "
                f"raised by September CPI and then by {uc_act}%. The uplifts do not compound: "
                "each year starts from the CPI-only amount."
            )
        if h.get("note"):
            notes.append(h["note"])
        child = (
            _rise(rate(child_path, year - 1), rate(child_path, year))
            if year >= h_cfg["uc_child_element_from"]
            else None
        )
        nsp = (
            _rise(rate(nsp_path, year - 1), rate(nsp_path, year))
            if year >= h_cfg["new_state_pension_from"]
            else None
        )
        rows.append(
            {
                "april": str(year),
                "year": fiscal_year(year),
                "september_cpi": h["cpi_september"]["value_used"],
                "september_cpi_period": h["cpi_september"]["period"],
                "september_cpi_source": f"{h['cpi_september']['source']}, {h['cpi_september']['basis']}",
                "uc_standard_allowance_rise": _rise(sa_before, sa_after),
                "uc_standard_allowance_monthly": round(sa_after, 2)
                if sa_after is not None
                else None,
                "uc_child_element_rise": child,
                "basic_state_pension_rise": _rise(
                    rate(bsp_path, year - 1), rate(bsp_path, year)
                ),
                "new_state_pension_rise": nsp,
                "new_state_pension_weekly": round(rate(nsp_path, year), 2)
                if year >= h_cfg["new_state_pension_from"] - 1
                else None,
                "rates_source": source(year),
                "rates_basis": "DWP proposed rates"
                if year == dwp_year
                else "in force (policyengine-uk parameters)",
                "citation": (
                    {"title": freeze["title"], "url": freeze["url"]}
                    if year in freeze["years"]
                    else {
                        "title": "The Social Security (Coronavirus) (Further Measures) Regulations 2020, reg. 3",
                        "url": h_cfg["covid_uplift_url"],
                    }
                    if year in (2020, 2021)
                    else h.get("citation")
                ),
                "note": " ".join(notes) or None,
            }
        )
    return rows


# --- build -----------------------------------------------------------------------


def build(
    today: date | None = None,
    offline: bool = False,
    out: Path = PUBLIC_DATA / "households.json",
) -> dict:
    import importlib.metadata as md

    import policyengine as pe
    from policyengine_uk import CountryTaxBenefitSystem

    today = today or date.today()
    cfg = yaml.safe_load(HOUSEHOLDS_CONFIG.read_text())
    params = CountryTaxBenefitSystem().parameters
    cpi = {o["period"]: o for o in _series("cpi")["observations"]}
    awe = {o["period"]: o for o in _series("awe_total")["observations"]}

    # --- triple lock history
    history = []
    year = FIRST_YEAR
    while True:
        c = _input(cpi, f"{year - 1}-09", "ONS D7G7")
        e = _input(awe, f"{year - 1}-07", "ONS KAC3", release="second")
        if c is None:
            break
        exc = (cfg.get("triple_lock_exceptions") or {}).get(str(year))
        rule = exc["rule"] if exc else "triple"
        rise, binding = triple_lock_rise(
            c["value_used"],
            e["value_used"] if e else None,
            rule="cpi_or_floor" if rule == "cpi_or_floor" else "triple",
        )
        bsp_prev = _param(
            params,
            "gov.dwp.state_pension.basic_state_pension.amount",
            f"{year - 1}-04-30",
        )
        bsp = _param(
            params, "gov.dwp.state_pension.basic_state_pension.amount", f"{year}-04-30"
        )
        actual = round((bsp / bsp_prev - 1) * 100, 2)
        nsp = (
            _param(
                params,
                "gov.dwp.state_pension.new_state_pension.amount",
                f"{year}-04-30",
            )
            if year >= 2016
            else None
        )
        in_force = today >= date(year, 4, 6)
        history.append(
            {
                "april": str(year),
                "cpi_september": c,
                "earnings_may_july": e,
                "floor": FLOOR,
                "rule": rule,
                "rule_rise": rise,
                "binding": binding,
                "basic_state_pension": bsp,
                "new_state_pension": nsp,
                "actual_rise_basic": actual,
                "actual_source": "policyengine-uk parameter gov.dwp.state_pension.basic_state_pension.amount (House of Commons Library SN05649)",
                "matches_rule": abs(actual - rise) <= 0.06
                if (e is None or e["recoverable"]) and c["recoverable"]
                else None,
                "in_force": in_force,
                "note": exc["note"] if exc else None,
                "citation": {"title": exc["citation"], "url": exc["url"]}
                if exc
                else None,
            }
        )
        year += 1

    current = history[-1]
    nsp_prev = _param(
        params,
        "gov.dwp.state_pension.new_state_pension.amount",
        f"{int(current['april']) - 1}-04-30",
    )
    computed_raw, computed = uprated_pension(nsp_prev, current["rule_rise"])
    dwp_items = {i["id"]: i for i in cfg["dwp_rates_2027_28"]["items"]}
    up_cfg = cfg["uprating_years"].get(current["april"], {})
    tl_current = {
        "april": current["april"],
        "rise": current["rule_rise"],
        "binding": current["binding"],
        "inputs": {
            "earnings": current["earnings_may_july"],
            "cpi": current["cpi_september"],
            "floor": FLOOR,
        },
        "new_state_pension_before": nsp_prev,
        "new_state_pension_after_unrounded": computed_raw,
        "new_state_pension_after_computed": computed,
        "new_state_pension_after_dwp": dwp_items["new_state_pension"]["value"]
        if current["april"] == "2027"
        else None,
        "rounding": "DWP's amounts match the computed amount rounded to the nearest 5p",
        "state": uprating_state(
            today, int(current["april"]), True, up_cfg.get("announced")
        ),
        "source": up_cfg.get("source"),
    }

    # projection for the next April from the latest readings
    latest_cpi = max(
        (p for p, o in cpi.items() if o["value"] is not None), default=None
    )
    latest_awe = max(
        (p for p, o in awe.items() if o["value"] is not None), default=None
    )
    next_april = int(current["april"]) + 1
    proj_rise, proj_binding = triple_lock_rise(
        cpi[latest_cpi]["value"], awe[latest_awe]["value"]
    )
    p_raw, p_rounded = uprated_pension(
        tl_current["new_state_pension_after_dwp"] or computed, proj_rise
    )
    projection = {
        "april": str(next_april),
        "label": "latest readings, not the inputs",
        "cpi_latest": {"period": latest_cpi, "value": cpi[latest_cpi]["value"]},
        "earnings_latest": {"period": latest_awe, "value": awe[latest_awe]["value"]},
        "rise": proj_rise,
        "binding": proj_binding,
        "new_state_pension_projected": p_rounded,
        "inputs_due": {
            # DWP uses May-July earnings growth as published in ONS's October
            # labour market release, the same month as September CPI
            "earnings": f"October {next_april - 1} (May to July {next_april - 1} earnings growth, ONS labour market release)",
            "cpi": f"October {next_april - 1} (September {next_april - 1} CPI, ONS consumer price inflation release)",
        },
    }

    # --- benefit uprating
    sept = [
        {
            "april": h["april"],
            "september": h["cpi_september"]["period"],
            "value": h["cpi_september"]["value_used"],
            "first_published": h["cpi_september"]["first_published"],
        }
        for h in history
    ]
    act = cfg["uc_act_2025"]
    cpi_by_fy = {
        fiscal_year(int(h["april"])): h["cpi_september"]["value_used"] for h in history
    }
    paths = {}
    for key in ("SINGLE_YOUNG", "SINGLE_OLD", "COUPLE_YOUNG", "COUPLE_OLD"):
        base = _param(
            params,
            f"gov.dwp.universal_credit.standard_allowance.amount.{key}",
            "2025-04-30",
        )
        path = uc_act_path(base, cpi_by_fy, act["uplift_percent"])
        for row in path:
            row["policyengine"] = round(
                _param(
                    params,
                    f"gov.dwp.universal_credit.standard_allowance.amount.{key}",
                    f"{row['year'][:4]}-04-30",
                ),
                4,
            )
        paths[key] = {"base_2025_26": base, "path": path}

    comparison = []
    for item in cfg["dwp_rates_2027_28"]["items"]:
        pe_value = _param(params, item["parameter"], "2027-04-30")
        diff = round(pe_value - item["value"], 4)
        comparison.append(
            {
                "id": item["id"],
                "label": item["label"],
                "dwp": item["value"],
                "policyengine": round(pe_value, 4),
                "difference": diff,
                "matches": abs(diff) < 0.05,
                "parameter": item["parameter"],
            }
        )

    fam_cfg = cfg["example_family"]
    family = {
        "description": fam_cfg["description"],
        "open_question": fam_cfg["open_question"],
        "years": {},
    }
    variables = [
        "uc_standard_allowance",
        "uc_child_element",
        "uc_housing_costs_element",
        "universal_credit",
        "child_benefit",
    ]
    # The cap shown is Universal Credit's own Local Housing Allowance
    # (uc_LHA_cap): a monthly rate under the Rent Officers (Universal Credit
    # Functions) Order 2013 Sch 1. PolicyEngine's LHA_cap is Housing
    # Benefit's weekly rate (Leeds 2-bed £178.36 x 52 = £9,274.72), which
    # UC does not use; comparing against it made the housing element look
    # too high. Written under the key LHA_cap, which the page labels.
    cap_variable = "uc_LHA_cap"
    for y in (int(current["april"]) - 1, int(current["april"])):
        r = pe.uk.calculate_household(
            people=fam_cfg["people"],
            benunit={},
            household=fam_cfg["household"],
            year=y,
            extra_variables=variables + [cap_variable, "hbai_household_net_income"],
        )
        row = {v: round(float(getattr(r.benunit, v)), 2) for v in variables}
        row["LHA_cap"] = round(float(getattr(r.benunit, cap_variable)), 2)
        if fam_cfg["household"]["tenure_type"] == "RENT_PRIVATELY" and (
            row["uc_housing_costs_element"] > row["LHA_cap"] + 0.01
        ):
            raise ValueError(f"{fiscal_year(y)}: housing element above the UC LHA cap")
        family["years"][fiscal_year(y)] = {
            **row,
            "hbai_household_net_income": round(
                float(r.household.hbai_household_net_income), 2
            ),
            "unit": "£ a year",
        }
    latest = family["years"][fiscal_year(int(current["april"]))]
    lha_month = round(latest["LHA_cap"] / 12, 2)
    shortfall = round(fam_cfg["household"]["rent"] / 12 - lha_month, 2)
    family["note"] = (
        "Rent is capped at Universal Credit's Local Housing Allowance for Leeds, 2 bedrooms (a couple with "
        f"two children under 10 who share): £{lha_month:,.2f} a month, held at the April 2024 determination "
        "by the 2025 and 2026 Modification Orders. PolicyEngine assumes it stays frozen in 2027-28 "
        f"(announced, no order made yet). The rent above the cap (£{shortfall:,.2f} a month) is not covered."
    )
    rent_month = round(fam_cfg["household"]["rent"] / 12, 2)
    freeze_cfg = fam_cfg["lha_freeze"]
    family["lha"] = {
        "brma": "Leeds",
        "category": "2 bedrooms",
        "uc_monthly_rate": lha_month,  # kept: same as cap_monthly
        "source": freeze_cfg["rates_url"],
        "year": fiscal_year(int(current["april"])),
        "cap_monthly": lha_month,
        "rent_monthly": rent_month,
        "uncovered_rent_monthly": round(max(0.0, rent_month - lha_month), 2),
        "freeze_caveat": {
            "text": freeze_cfg["text"],
            "title": freeze_cfg["title"],
            "url": freeze_cfg["url"],
        },
    }

    state = uprating_state(today, int(current["april"]), True, up_cfg.get("announced"))
    payload = {
        "status": "ok",
        "generated_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "policyengine": {
            "version": md.version("policyengine"),
            "policyengine_uk": md.version("policyengine-uk"),
        },
        "benefit_uprating": {
            "april": current["april"],
            "state": state,
            "states": ["inputs_pending", "input_known", "announced", "in_force"],
            "rule": "Most working-age and disability benefits rise each April by the 12-month CPI rate for the previous September (Social Security Administration Act 1992 s.150 review).",
            "september_cpi": sept,
            "uprating_by_year": uprating_by_year(history, params, cfg),
            "uc_act_2025": {
                "citation": act["citation"],
                "url": act["url"],
                "uplift_percent": act["uplift_percent"],
                "rule": "Previous year's CPI-only amount, raised by September CPI, then by the year's uplift; the s.150 review does not apply (s.1(5)).",
                "standard_allowance": paths,
            },
            "dwp_comparison": {
                "year": "2027-28",
                "source": cfg["dwp_rates_2027_28"]["source"],
                "items": comparison,
            },
            "example_family": family,
            "dates": up_cfg,
        },
        "triple_lock": {
            "rule": "The new and basic State Pension rise each April by the highest of September CPI (D7G7), May-July average earnings growth (KAC3, total pay, 3-month average on a year earlier) and 2.5%.",
            "current": tl_current,
            "history": history,
            "projection": projection,
        },
    }
    from .build import Report, refresh_manifest_status, write_if_changed

    stamp = {"generated_at": payload.pop("generated_at")}
    write_if_changed(out, payload, Report(), stamp)
    refresh_manifest_status()
    return payload
