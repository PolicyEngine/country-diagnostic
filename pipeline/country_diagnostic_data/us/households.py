"""The US Households tab (PLAN-US.md section 8): the Social Security COLA
tracker, benefits and tax indexing, the Columbus example family
(``households.json``) and the frozen thresholds (``frozen_thresholds.json``).

Price inputs come from the series files the US build writes and the BLS
flat file; amounts in law come from policyengine-us. policyengine-us is not
a pipeline dependency yet: it is imported in-process if installed, run
under the interpreter named by ``PE_US_PYTHON`` otherwise, and if neither
is available the policyengine parts are written as pending.
"""

from __future__ import annotations

import json
import os
import re
import subprocess
import sys
from datetime import date, datetime, timezone
from decimal import ROUND_HALF_UP, Decimal
from pathlib import Path

from ..build import Report, _r, read_json, write_if_changed
from ..http import FetchError
from . import bls, published
from .http import USFetcher
from .paths import US_DATA

ASPE = "https://aspe.hhs.gov/topics/poverty-economic-mobility/poverty-guidelines/api/{year}/us/{size}"
COLA_FROM = 2012
COLA_RULE = (
    "The cost-of-living adjustment is the rise in the average CPI-W for July to September over the same "
    "quarter's average in the last year a COLA took effect, rounded to the nearest 0.1% "
    "(Social Security Act section 215(i)). Benefits rise in December and are paid at the new rate from January."
)
FROZEN = [
    {
        "id": "ss_benefit_tax_1984",
        "label": "Social Security benefits become taxable (first tier, up to 50%)",
        "law": "26 USC 86 (1983 amendments)",
        "set_year": 1984,
        "amounts": {"single": 25_000, "joint": 32_000},
        "pe_keys": {
            "single": "ss_threshold_base_single",
            "joint": "ss_threshold_base_joint",
        },
    },
    {
        "id": "ss_benefit_tax_1994",
        "label": "Social Security benefits taxable up to 85% (second tier)",
        "law": "26 USC 86 (Omnibus Budget Reconciliation Act of 1993)",
        "set_year": 1994,
        "amounts": {"single": 34_000, "joint": 44_000},
        "pe_keys": {
            "single": "ss_threshold_adjusted_single",
            "joint": "ss_threshold_adjusted_joint",
        },
    },
    {
        "id": "niit",
        "label": "Net investment income tax (3.8%)",
        "law": "26 USC 1411",
        "set_year": 2013,
        "amounts": {"single": 200_000, "joint": 250_000},
        "pe_keys": {"single": "niit_single", "joint": "niit_joint"},
    },
    {
        "id": "additional_medicare",
        "label": "Additional Medicare tax (0.9%)",
        "law": "26 USC 3101(b)(2)",
        "set_year": 2013,
        "amounts": {"single": 200_000, "joint": 250_000},
        "pe_keys": {
            "single": "additional_medicare_single",
            "joint": "additional_medicare_joint",
        },
    },
    {
        "id": "capital_loss_limit",
        "label": "Capital losses deductible against ordinary income",
        "law": "26 USC 1211(b)",
        "set_year": 1978,
        "amounts": {"all": 3_000},
        "pe_keys": {"all": "capital_loss_limit"},
    },
    {
        "id": "federal_minimum_wage",
        "label": "Federal minimum wage (per hour)",
        "law": "29 USC 206 (Fair Minimum Wage Act of 2007); in force 24 July 2009",
        "set_year": 2009,
        "amounts": {"all": 7.25},
        "pe_keys": {"all": "federal_minimum_wage"},
    },
]


# --- policyengine-us ------------------------------------------------------------------------


def policyengine_values() -> tuple[dict | None, str | None]:
    """(values, how) from pe_run.py, in-process or under PE_US_PYTHON."""
    try:
        from . import pe_run

        return pe_run.run(), "in_process"
    except ImportError:
        pass
    exe = os.environ.get("PE_US_PYTHON")
    if not exe:
        return None, None
    script = Path(__file__).with_name("pe_run.py")
    done = subprocess.run(
        [exe, "-I", str(script)], capture_output=True, text=True, timeout=1800
    )
    if done.returncode != 0:
        print(done.stderr[-2000:], file=sys.stderr)
        return None, None
    return json.loads(done.stdout), "PE_US_PYTHON"


# --- the COLA rule --------------------------------------------------------------------------


def _round_half_up(x: float, places: str) -> float:
    return float(Decimal(str(x)).quantize(Decimal(places), rounding=ROUND_HALF_UP))


def q3_average(cpiw: dict[str, float], year: int) -> tuple[float | None, list[str]]:
    months = [f"{year}-{m:02d}" for m in (7, 8, 9)]
    have = [m for m in months if m in cpiw]
    if len(have) < 3:
        return None, have
    return _round_half_up(sum(cpiw[m] for m in months) / 3, "0.001"), have


def cola_history(cpiw: dict[str, float], first: int = COLA_FROM) -> list[dict]:
    """COLAs payable from January of each year, from the CPI-W. The base is
    the third quarter of the last year in which a COLA was determined."""
    base_year = None
    # walk from 2006 or the first year with data (every year 1975-2009 had a COLA, so
    # the first year walked is a valid base)
    start = max(2006, min(int(p[:4]) for p in cpiw)) + 1
    out = []
    for y in range(start, 3000):
        q, _ = q3_average(cpiw, y - 1)
        if q is None:
            break
        if base_year is None:
            base_year = y - 1
            continue
        base, _ = q3_average(cpiw, base_year)
        rise = (q / base - 1) * 100
        cola = max(0.0, _round_half_up(rise, "0.1"))
        if y >= first:
            out.append(
                {
                    "year": y,
                    "q3_year": y - 1,
                    "q3_average": q,
                    "base_year": base_year,
                    "base_average": base,
                    "rise_percent": round(rise, 3),
                    "cola_percent": cola,
                }
            )
        if cola > 0:
            base_year = y - 1
    return out


def _cola_tracker(
    cpiw: dict[str, float], history: list[dict], pe: dict | None, today: date
) -> dict:
    latest = history[-1]
    current = {
        "year": latest["year"],
        "cola_percent": latest["cola_percent"],
        "q3_average": latest["q3_average"],
        "base_average": latest["base_average"],
        "base_year": latest["base_year"],
        "state": "input_known",
        "state_note": "Computed from BLS CPI-W by the rule. SSA has not been recorded as announcing it yet.",
        "in_force_from": f"{latest['year']}-01-01",
        "policyengine_cola": None,
    }
    ssa = (published.load().get("ssa") or {}).get(latest["year"])
    if ssa and abs(ssa["cola_percent"] - latest["cola_percent"]) < 1e-9:
        current["state"] = "announced"
        current["state_note"] = (
            f"Computed from BLS CPI-W by the rule; SSA has published the same figure ({ssa['source']})."
        )
    if today >= date(latest["year"], 1, 1):
        current["state"] = "in_force"
    if (
        pe
        and str(latest["year"]) in pe.get("ssa_uprating", {})
        and str(latest["year"] - 1) in pe["ssa_uprating"]
    ):
        u = pe["ssa_uprating"]
        current["policyengine_cola"] = round(
            (u[str(latest["year"])] / u[str(latest["year"] - 1)] - 1) * 100, 1
        )
        current["policyengine_note"] = (
            "policyengine-us's gov.ssa.uprating for this year is a projection, not BLS's third-quarter average"
            if abs(u[str(latest["year"])] - latest["q3_average"]) > 0.0005
            else "policyengine-us holds the same third-quarter average"
        )
    # next year's inputs: July to September of this year (or next)
    next_q3 = latest["q3_year"] + 1
    q, have = q3_average(cpiw, next_q3)
    nxt = {
        "year": next_q3 + 1,
        "q3_year": next_q3,
        "inputs_published": have,
        "state": "inputs_pending"
        if not have
        else ("input_known" if q is not None else "inputs_pending"),
    }
    base_year = latest["q3_year"] if latest["cola_percent"] > 0 else latest["base_year"]
    base, _ = q3_average(cpiw, base_year)
    months = sorted(cpiw)
    if q is None and len(months) >= 3:
        last3 = months[-3:]
        avg = sum(cpiw[m] for m in last3) / 3
        nxt["latest_readings"] = {
            "months": last3,
            "average": round(avg, 3),
            "implied_cola_percent": max(
                0.0, _round_half_up((avg / base - 1) * 100, "0.1")
            ),
            "label": "latest readings, not the inputs",
        }
    elif q is not None:
        nxt["cola_percent"] = max(0.0, _round_half_up((q / base - 1) * 100, "0.1"))
    nxt["base_year"], nxt["base_average"] = base_year, base
    return {"current": current, "next": nxt}


# --- other inputs ---------------------------------------------------------------------------


def _series(sid: str) -> dict[str, float]:
    p = read_json(US_DATA / "series" / f"{sid}.json") or {}
    return {
        o["period"]: o["value"]
        for o in p.get("observations", [])
        if o["value"] is not None
    }


def _calendar_mean(values: dict[str, float], year: int) -> tuple[float | None, int]:
    vs = [
        values[f"{year}-{m:02d}"] for m in range(1, 13) if f"{year}-{m:02d}" in values
    ]
    return (sum(vs) / len(vs), len(vs)) if vs else (None, 0)


FR_SEARCH = (
    "https://www.federalregister.gov/api/v1/documents.json"
    "?conditions%5Bterm%5D=%22Annual+Update+of+the+HHS+Poverty+Guidelines%22"
    "&conditions%5Bagencies%5D%5B%5D=health-and-human-services-department"
    "&conditions%5Btype%5D%5B%5D=NOTICE"
    "&conditions%5Bpublication_date%5D%5Byear%5D={year}"
    "&fields%5B%5D=document_number&fields%5B%5D=raw_text_url"
    "&fields%5B%5D=html_url&order=newest&per_page=5"
)


def _why(error: Exception) -> str:
    """The error with its HTTP status or first bytes, not just its type."""
    text = str(error).split(" for http")[0]
    return f"{type(error).__name__} ({text[:80]})" if text else type(error).__name__


def parse_fr_guidelines(text: str, year: int) -> list[dict]:
    """The 48-states-and-DC table of HHS's annual Federal Register notice:
    lines ``1....  $15,960`` to ``8....  55,720``."""
    start = text.find(f"{year} Poverty Guidelines for the 48 Contiguous States")
    if start < 0:
        return []
    block = text[start : text.find("For families/households with more", start)]
    rows = []
    for size, amount in re.findall(r"^\s*([1-8])\.{3,}\s*\$?\s*([\d,]+)", block, re.M):
        rows.append(
            {"household_size": int(size), "amount": int(amount.replace(",", ""))}
        )
    return rows if [r["household_size"] for r in rows] == list(range(1, 9)) else []


def fr_guidelines(fetcher: USFetcher, year: int) -> tuple[list[dict], str]:
    """The same table from the Federal Register notice (federalregister.gov),
    used when the ASPE API cannot be reached: from GitHub's runners every
    ASPE request fails at once (no retries, so a 4xx or a non-JSON page, not
    a timeout or 429), while the API answers from other networks."""
    hits = fetcher.get_json(FR_SEARCH.format(year=year), max_age=7 * 86400)["results"]
    for doc in hits:
        rows = parse_fr_guidelines(
            fetcher.get_text(doc["raw_text_url"], max_age=30 * 86400), year
        )
        if rows:
            return rows, f"Federal Register notice {doc['document_number']}"
    raise FetchError(f"no {year} notice with the 48-states table")


def poverty_guidelines(fetcher: USFetcher, year: int) -> dict:
    rows, errors = [], []
    for size in range(1, 9):
        try:
            d = fetcher.get_json(ASPE.format(year=year, size=size), max_age=7 * 86400)[
                "data"
            ]
            rows.append({"household_size": size, "amount": int(d["income"])})
        except Exception as error:  # noqa: BLE001
            errors.append(f"size {size}: {_why(error)}")
            break  # blocked or down: the notice below has all eight sizes
    source = "HHS ASPE poverty guidelines API"
    if errors:
        print(f"HHS ASPE poverty guidelines API failed: {'; '.join(errors)}")
        try:
            rows, notice = fr_guidelines(fetcher, year)
            source = f"HHS poverty guidelines, {notice}"
            errors = []
        except Exception as error:  # noqa: BLE001
            errors.append(f"Federal Register: {_why(error)}")
    return {
        "year": year,
        "region": "48 contiguous states and DC",
        "rows": rows,
        "source": source,
        "errors": errors,
    }


def _projected(v: float) -> bool:
    return abs(v - round(v)) > 1e-6


def _amount(v: float | None) -> dict | None:
    if v is None:
        return None
    return {"value": round(v, 2), "projected": _projected(v)}


def build(
    today: date | None = None, offline: bool = False, out_dir: Path = US_DATA
) -> Report:
    today = today or date.today()
    now = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    report = Report()
    fetcher = USFetcher(offline=offline)
    pe, how = policyengine_values()
    versions = (pe or {}).get("versions", {})
    try:
        cw = bls.fetch_flat(fetcher, "cw", "1.AllItems", {"CWUR0000SA0"})[
            "CWUR0000SA0"
        ][0]
        flat = bls.fetch_flat(fetcher, "cu", "1.AllItems", {"CUUR0000SA0"})
        cpiu_flat = flat["CUUR0000SA0"][1]
    except (FetchError, KeyError) as error:
        # every figure here starts from these prices: keep the committed files
        if not all(
            (out_dir / n).exists()
            for n in ("households.json", "frozen_thresholds.json")
        ):
            raise
        why = f"BLS CPI files: {type(error).__name__}: {error}"
        report.statuses["Households tab"] = {"status": "failed", "error": why}
        print(f"STALE Households tab (the committed files are kept): {why}")
        return report
    cpiw = {o["period"]: o["value"] for o in cw if o["value"] is not None}
    cpiw.update(_series("cpi_w"))  # the API series carries the newest month first
    cpiu = _series("cpi")
    ccpi = _series("c_cpi_u")
    cpiu_annual = {y: v for y, v in cpiu_flat.items() if v is not None}

    history = cola_history(cpiw)
    tracker = _cola_tracker(cpiw, history, pe, today)
    cola = tracker["current"]["cola_percent"]
    ssi = None
    if pe:
        y = tracker["current"]["year"]
        p = pe["params"]
        ssi = {
            "year_before": y - 1,
            "year": y,
            "rule": "SSI federal benefit rates rise by the COLA. SSA applies it to the unrounded annual amount and rounds down. Where SSA has published the new rates, the card shows those; otherwise it shows this year's rate times the COLA, which can differ from SSA's by a dollar.",
            "rows": [
                {
                    "key": key,
                    "label": lab,
                    "before": p[key].get(str(y - 1)),
                    "after_approx": round(p[key][str(y - 1)] * (1 + cola / 100), 2)
                    if str(y - 1) in p[key]
                    else None,
                    "policyengine": _amount(p[key].get(str(y))),
                }
                for key, lab in (
                    ("ssi_individual_monthly", "Individual, monthly"),
                    ("ssi_couple_monthly", "Couple, monthly"),
                )
            ],
        }
    social_security = {
        "rule": COLA_RULE,
        "inputs": "BLS CWUR0000SA0 (CPI-W, not seasonally adjusted)",
        **tracker,
        "history": history,
        "ssi": ssi,
        "caveat": "The Medicare Part B premium, set separately and usually deducted from benefits, can absorb part of the rise for some people.",
    }

    # chained CPI-U against CPI-U since 2017 (IRS indexing has used chained CPI-U since 2018)
    chained = None
    common = sorted(set(cpiu) & set(ccpi))
    if common:
        last = common[-1]
        cu17, _ = _calendar_mean(cpiu, 2017)
        cc17, _ = _calendar_mean(ccpi, 2017)
        chained = {
            "base": "2017 average = 100",
            "through": last,
            "cpi_u": round(cpiu[last] / cu17 * 100, 2),
            "chained_cpi_u": round(ccpi[last] / cc17 * 100, 2),
            "path": [
                {
                    "period": m,
                    "cpi_u": round(cpiu[m] / cu17 * 100, 2),
                    "chained_cpi_u": round(ccpi[m] / cc17 * 100, 2),
                }
                for m in common
                if m >= "2017-01"
            ],
            "note": "Since the 2017 tax law, the IRS raises tax amounts with chained CPI-U, which grows more slowly than CPI-U. Chained CPI-U figures for the latest 10-12 months are preliminary.",
        }

    indexing = {
        "chained_vs_cpi_u": chained,
        "poverty_guidelines": poverty_guidelines(
            fetcher, today.year if today.month > 1 else today.year - 1
        ),
    }
    guidelines = indexing["poverty_guidelines"]
    if guidelines["errors"]:
        why = f"HHS poverty guidelines: {'; '.join(guidelines['errors'])}"
        report.statuses["Poverty guidelines"] = {"status": "failed", "error": why}
        kept = (read_json(out_dir / "households.json") or {}).get("indexing") or {}
        kept = kept.get("poverty_guidelines") or {}
        if len(kept.get("rows") or []) > len(guidelines["rows"]):
            print(f"STALE Poverty guidelines (the committed rows are kept): {why}")
            indexing["poverty_guidelines"] = kept
    pg_year = indexing["poverty_guidelines"]["year"]
    cu_prev, n_prev = _calendar_mean(cpiu, pg_year - 1)
    pg_base = cpiu_annual.get(str(pg_year - 1))
    full_year = n_prev == 12 or str(pg_year) in cpiu_annual
    indexing["poverty_guidelines"]["next_year_projection"] = {
        "year": pg_year + 1,
        "state": "input_known" if str(pg_year) in cpiu_annual else "inputs_pending",
        "rule": "HHS raises the guidelines by the change in calendar-year average CPI-U.",
        "note": "Computed once December CPI is published (January)."
        if not full_year
        else None,
    }
    del cu_prev, pg_base
    if pe:
        p = pe["params"]
        indexing["snap"] = {
            "unit": "dollars a month, 48 states and DC",
            "fiscal_years": sorted(pe["snap_max_allotment"]),
            "rows": [
                {
                    "household_size": int(n),
                    **{
                        f"fy{fy}": {
                            **_amount(pe["snap_max_allotment"][fy][n]),
                            "policyengine": round(pe["snap_max_allotment"][fy][n], 2),
                        }
                        for fy in pe["snap_max_allotment"]
                    },
                }
                for n in sorted(
                    pe["snap_max_allotment"][sorted(pe["snap_max_allotment"])[0]],
                    key=int,
                )
            ],
            "rule": "USDA resets the maximum allotments each 1 October from the cost of the Thrifty Food Plan in June.",
            "note": None,  # published.apply
        }
        irs_years = sorted(p["standard_deduction_single"])
        indexing["irs"] = {
            "years": irs_years,
            "rows": [
                {
                    "key": key,
                    "label": lab,
                    **p[key],
                    "policyengine": p[key][irs_years[-1]],
                }
                for key, lab in (
                    ("standard_deduction_single", "Standard deduction, single"),
                    (
                        "standard_deduction_joint",
                        "Standard deduction, married filing jointly",
                    ),
                    ("ctc_per_child", "Child tax credit, per child"),
                    ("eitc_max_3_children", "EITC maximum, three or more children"),
                )
            ],
            "rule": "Amounts rise with chained CPI-U over the 12 months to 31 August of the previous year (26 USC 1(f)); the IRS publishes a Revenue Procedure each October or November.",
            "note": None,  # published.apply
        }
        fam = pe["family"]
        example_family = {
            "label": fam["label"],
            "years": sorted(fam["years"]),
            "rows": [
                {
                    "variable": v["variable"],
                    "label": v["label"],
                    **{y: _r(fam["years"][y][v["variable"]], 0) for y in fam["years"]},
                }
                for v in fam["variables"]
            ],
            "totals": {
                y: {k: _r(v, 2) for k, v in t.items()} for y, t in fam["totals"].items()
            },
            "note": "PolicyEngine calculation with policyengine-us; negative federal income tax means refundable credits exceed tax. The earned income tax credit and the child tax credit are already counted in the federal income tax line. The child tax credit shown is the part this family receives; the full credit can be larger, because the part paid beyond the tax owed is limited. Health coverage (Medicaid) is not counted in net income here.",
        }
        status = "ok"
    else:
        indexing["snap"] = indexing["irs"] = None
        example_family = None
        status = "pending"

    payload = {
        "country": "us",
        "status": status,
        "status_note": None
        if pe
        else "policyengine-us is not installed in this environment and PE_US_PYTHON is not set: the policyengine parts are pending.",
        "policyengine": {
            "version": versions.get("policyengine"),
            "policyengine_us": versions.get("policyengine_us"),
            "run": how,
        },
        "social_security": social_security,
        "indexing": indexing,
        "example_family": example_family,
    }
    previous = read_json(out_dir / "households.json")
    if not pe and previous and previous.get("status") == "ok":
        # no policyengine-us here: keep the committed policyengine parts, refresh the rest
        payload["policyengine"] = previous["policyengine"]
        payload["example_family"] = previous["example_family"]
        for key in ("snap", "irs"):
            payload["indexing"][key] = previous["indexing"].get(key)
        payload["social_security"]["ssi"] = previous["social_security"].get("ssi")
        cur, old = (
            payload["social_security"]["current"],
            previous["social_security"]["current"],
        )
        cur["policyengine_cola"] = old.get("policyengine_cola")
        if "policyengine_note" in old:
            cur["policyengine_note"] = old["policyengine_note"]
        payload["status"] = "ok"
        payload["status_note"] = previous.get(
            "status_note"
        )  # unchanged, so no churn between runs
        print(
            "policyengine-us not available: kept the previous policyengine parts",
            file=sys.stderr,
        )
    published.apply(
        payload["indexing"]["irs"],
        payload["indexing"]["snap"],
        payload["social_security"]["ssi"],
    )
    write_if_changed(
        out_dir / "households.json", payload, report, {"generated_at": now}
    )

    # --- frozen thresholds
    prev_rows = {
        r["id"]: r
        for r in (read_json(out_dir / "frozen_thresholds.json") or {}).get(
            "thresholds", []
        )
    }
    last12 = sorted(cpiu)[-12:]
    latest_avg = sum(cpiu[m] for m in last12) / len(last12)
    rows = []
    for t in FROZEN:
        base = cpiu_annual[str(t["set_year"])]
        factor = latest_avg / base
        in_pe = {}
        if not pe and t["id"] in prev_rows:
            in_pe = {
                a["filing"]: a.get("policyengine_2027")
                for a in prev_rows[t["id"]]["amounts"]
            }
        if pe:
            in_pe = {
                k: pe["params"][key].get("2027") for k, key in t["pe_keys"].items()
            }
        rows.append(
            {
                "id": t["id"],
                "label": t["label"],
                "law": t["law"],
                "set_year": t["set_year"],
                "amounts": [
                    {
                        "filing": k,
                        "nominal": v,
                        "real_value_in_set_year_dollars": round(v / factor, 2),
                        "if_indexed_to_cpi_u": round(v * factor, 2),
                        "policyengine_2027": in_pe.get(k),
                    }
                    for k, v in t["amounts"].items()
                ],
                "real_loss_percent": round((1 - 1 / factor) * 100, 1),
                "cpi_u_set_year": base,
            }
        )
    frozen = {
        "country": "us",
        "status": "ok",
        "prices": {
            "measure": "CPI-U (BLS CUUR0000SA0)",
            "latest": f"average of {last12[0]} to {last12[-1]}",
            "latest_average": round(latest_avg, 3),
            "set_year_basis": "calendar-year average of the year each amount was set",
        },
        "thresholds": rows,
        "counts": {
            "status": "pending",
            "counterfactual": "each threshold rises with CPI-U from the year it was set",
            "note": "Fixed thresholds bring more tax units into tax on Social Security benefits and the net investment income tax over time. This file does not include an estimate of how many.",
        },
    }
    write_if_changed(
        out_dir / "frozen_thresholds.json", frozen, report, {"generated_at": now}
    )
    for c in report.changed:
        print("wrote", c)
    return report
