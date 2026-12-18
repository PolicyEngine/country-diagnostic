"""Build public/data/us from CBO's own files (PLAN-US.md sections 7 and 10).

``country-diagnostic-data build --country us`` writes:

- ``vintages/deficit.json`` and ``vintages/deficit_debt.json`` (named
  deficit* so the other US modules' validator leaves them to this one): every CBO baseline's
  projection against the outturn, from US-CBO/eval-projections, in the same
  shape as the UK's OBR vintages (schemas/vintages.schema.json);
- ``cbo_baseline_changes.json``: what changed between CBO's two latest
  baselines, from US-CBO/cbo-data (both baselines from that one repo);
- ``manifest.json``: its ``public_finances`` block only (when it was built,
  from which commits); the rest of the file belongs to the other US modules.

The baseline-changes file ports the CBO baseline tracker by Max Ghenis and
Pavel Makarchuk (PolicyEngine/cbo-baseline-tracker, scripts/extract_data.py
and compute_aggregates.py, as of its PR #5): full-budget totals, CPI-U as
calendar-year averages, the programs, and the income projections. Where that
tracker reads policyengine-us parameters (income tax, payroll taxes, Social
Security, income by source), this build reads CBO's own files instead.

Two conventions differ between the repos. cbo-data's ten-year budget counts
Fannie Mae and Freddie Mac in mandatory outlays; eval-projections lists them
on their own line ("Fannie Freddie") and leaves them out of its totals. Each
chart uses one repo, and ``convention_check`` shows the two agree once that
line is added back, for both baselines.
"""

from __future__ import annotations

import json
import math
from datetime import datetime, timezone
from pathlib import Path

from .build import Report, content_hash, write_if_changed
from .http import Fetcher
from .paths import US_PUBLIC_DATA
from .sources.cbo import (
    CBO_DATA_COMMIT,
    CBO_DATA_REPO,
    EVAL_PROJECTIONS_COMMIT,
    EVAL_PROJECTIONS_REPO,
    CboDataError,
    CboSource,
)

LICENCE = "Public domain (US Government work, 17 U.S.C. 105)"
CREDIT = {
    "text": "Based on the CBO baseline tracker by Max Ghenis and Pavel Makarchuk",
    "url": "https://cbo-baseline-tracker.vercel.app",
    "repo": "https://github.com/PolicyEngine/cbo-baseline-tracker",
}

MONTHS = [
    "January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December",
]  # fmt: skip

# The two baselines compared, by cbo-data's dataset suffix. The September
# 2025 economic update (calendar_2025-09) is left out: it has no budget
# projections, so the CPI rows would compare a different pair of forecasts.
OLD_BASELINE = "2025-01"
NEW_BASELINE = "2026-02"

# The pandemic years, left out of the headline's average (as on the UK page)
EXCLUDED_YEARS = ["2020", "2021"]
SINCE = "2010-01"

# --- what changed between the last two baselines ----------------------------

GROUPS = [
    ("budget", "Budget totals"),
    ("revenue", "Revenue by source"),
    ("programs", "Programs"),
    ("prices", "Prices"),
    ("income", "Income on tax returns"),
]

TEN_YEAR = "budget/ten_year_budget/annual_fy_{b}"
ECONOMIC = "economic/economic_projections/calendar_{b}"
IIT = "budget/revenue_detail/annual_cy_iit_{b}"

BUDGET_NOTE = "Fiscal years (October to September), $ billion."
TIMING_NOTE = (
    "Fiscal years, $ billion, adjusted for shifts in payment dates (the only "
    "version CBO published for both baselines)."
)
IIT_NOTE = (
    "Calendar years, $ billion: CBO's projection of the amounts reported on "
    "individual income tax returns (its revenue detail tables), not national "
    "accounts income. Close to, but not the same as, the policyengine-us "
    "calibration values the CBO baseline tracker shows."
)
CPI_NOTE = "Calendar-year average of the monthly index (1982-84 = 100)."

# id: (group, label, dataset template, variable, unit, period type, sign, note)
SERIES = [
    ("revenue_total", "budget", "Revenue", TEN_YEAR, "proj_rev_total", "usd_bn", "fiscal_year_us", 1, BUDGET_NOTE + " All federal revenue."),
    ("outlays_total", "budget", "Outlays", TEN_YEAR, "proj_outlays_total", "usd_bn", "fiscal_year_us", 1, BUDGET_NOTE + " All outlays: mandatory, discretionary and net interest; Fannie Mae and Freddie Mac are in mandatory outlays."),
    ("deficit_total", "budget", "Deficit", TEN_YEAR, "proj_deficit_total", "usd_bn", "fiscal_year_us", -1, BUDGET_NOTE + " Outlays minus revenue, so a larger number is a larger deficit (CBO's files show it as a negative balance)."),
    ("rev_individual_income", "revenue", "Individual income taxes", TEN_YEAR, "proj_rev_individual_income", "usd_bn", "fiscal_year_us", 1, BUDGET_NOTE),
    ("rev_payroll", "revenue", "Payroll taxes", TEN_YEAR, "proj_rev_payroll", "usd_bn", "fiscal_year_us", 1, BUDGET_NOTE),
    ("rev_corporate_income", "revenue", "Corporate income taxes", TEN_YEAR, "proj_rev_corporate_income", "usd_bn", "fiscal_year_us", 1, BUDGET_NOTE),
    ("social_security", "programs", "Social Security", TEN_YEAR, "proj_mand_social_security_timing_adj", "usd_bn", "fiscal_year_us", 1, TIMING_NOTE),
    ("snap", "programs", "SNAP", TEN_YEAR, "proj_mand_snap_timing_adj", "usd_bn", "fiscal_year_us", 1, TIMING_NOTE + " All SNAP outlays, benefits and administration."),
    ("ssi", "programs", "Supplemental Security Income", TEN_YEAR, "proj_mand_ssi_timing_adj", "usd_bn", "fiscal_year_us", 1, TIMING_NOTE),
    ("unemployment", "programs", "Unemployment compensation", TEN_YEAR, "proj_mand_unemployment_timing_adj", "usd_bn", "fiscal_year_us", 1, TIMING_NOTE),
    ("cpi_u", "prices", "CPI-U", ECONOMIC, "cpiu", "index", "calendar_year", 1, CPI_NOTE),
    ("chained_cpi_u", "prices", "Chained CPI-U", ECONOMIC, "chained_cpiu", "index", "calendar_year", 1, CPI_NOTE.replace("1982-84 = 100", "December 1999 = 100")),
    ("wages", "income", "Wages and salaries", IIT, "rev_iit_wages", "usd_bn", "calendar_year", 1, IIT_NOTE),
    ("business_income", "income", "Business income", IIT, "rev_iit_business_income", "usd_bn", "calendar_year", 1, IIT_NOTE + " Sole proprietorships, partnerships and S corporations."),
    ("capital_gains", "income", "Capital gains", IIT, "rev_iit_capital_gain_loss", "usd_bn", "calendar_year", 1, IIT_NOTE + " Net capital gains less deductible losses."),
    ("interest_dividends", "income", "Taxable interest and ordinary dividends", IIT, "rev_iit_interest_dividends", "usd_bn", "calendar_year", 1, IIT_NOTE),
    ("qualified_dividends", "income", "Qualified dividends", IIT, "rev_iit_qualified_dividends", "usd_bn", "calendar_year", 1, IIT_NOTE),
    ("pensions", "income", "Taxable pensions and annuities", IIT, "rev_iit_pensions", "usd_bn", "calendar_year", 1, IIT_NOTE),
    ("taxable_social_security", "income", "Taxable Social Security benefits", IIT, "rev_iit_ss_benefits", "usd_bn", "calendar_year", 1, IIT_NOTE),
    ("other_income", "income", "Other income", IIT, "rev_iit_other_income", "usd_bn", "calendar_year", 1, IIT_NOTE),
    ("statutory_adjustments", "income", "Above-the-line deductions", IIT, "rev_iit_statutory_adjustments", "usd_bn", "calendar_year", 1, IIT_NOTE + " Statutory adjustments to income."),
    ("agi", "income", "Adjusted gross income", IIT, "rev_iit_agi", "usd_bn", "calendar_year", 1, IIT_NOTE),
]  # fmt: skip

# Years before this are left out of the comparison (CBO's tables open with
# the year just ended; the older baseline's first year is FY2025)
FIRST_YEAR = 2025


def baseline_label(b: str) -> str:
    """'2026-02' -> 'February 2026'."""
    year, month = b.split("-")[:2]
    return f"{MONTHS[int(month) - 1]} {year}"


def _round(x: float, nd: int = 3) -> float:
    return round(x + 0.0, nd)


def _points(series: dict[str, dict], sign: int) -> list[dict]:
    return [
        {
            "period": year,
            "value": _round(sign * v["value"]),
            "estimate_type": v["estimate_type"],
        }
        for year, v in series.items()
        if int(year) >= FIRST_YEAR
    ]


def changes(old: list[dict], new: list[dict]) -> list[dict]:
    """The revision in each year both baselines cover: new minus old, and as
    a share of the old value (unrounded until here; none where old is 0)."""
    o = {p["period"]: p["value"] for p in old}
    out = []
    for p in new:
        if p["period"] not in o:
            continue
        before, after = o[p["period"]], p["value"]
        out.append(
            {
                "period": p["period"],
                "abs": _round(after - before),
                "pct": None
                if before == 0
                else _round((after - before) / abs(before) * 100, 4),
            }
        )
    return out


def baseline_series(src: CboSource) -> list[dict]:
    """Every series of the baseline-changes card, both baselines, with the
    revision; stops if any baseline lacks a series or a shared year."""
    out = []
    for sid, group, label, template, variable, unit, period_type, sign, note in SERIES:
        old_ds, new_ds = (
            template.format(b=OLD_BASELINE),
            template.format(b=NEW_BASELINE),
        )
        old = _points(src.series(old_ds, variable), sign)
        new = _points(src.series(new_ds, variable), sign)
        change = changes(old, new)
        if not old or not new or not change:
            raise CboDataError(f"{sid}: no shared years between {old_ds} and {new_ds}")
        out.append(
            {
                "id": sid,
                "group": group,
                "label": label,
                "unit": unit,
                "period_type": period_type,
                "variable": variable,
                "datasets": {"old": old_ds, "new": new_ds},
                "note": note,
                "old": old,
                "new": new,
                "change": change,
            }
        )
    return out


def convention_check(src: CboSource) -> dict:
    """cbo-data's totals against eval-projections' for both baselines: equal
    once eval-projections' "Fannie Freddie" line is added back to outlays
    (cbo-data deficit = eval-projections deficit - Fannie Freddie). The build
    stops if any year differs by more than rounding."""
    rows = []
    ep_deficit = src.baseline_rows("deficit")
    ep_outlays = src.baseline_rows("outlay")
    ep_revenue = src.baseline_rows("revenue")
    ep_ff = src.baseline_rows("outlay", "Mandatory", "Fannie Freddie")
    for b in (OLD_BASELINE, NEW_BASELINE):
        date = f"{b}-01"
        if date not in ep_deficit:
            raise CboDataError(f"eval-projections has no {date} baseline")
        ds = TEN_YEAR.format(b=b)
        cd_deficit = src.series(ds, "proj_deficit_total")
        cd_outlays = src.series(ds, "proj_outlays_total")
        cd_revenue = src.series(ds, "proj_rev_total")
        for year in sorted(ep_deficit[date]):
            if year not in cd_deficit:
                raise CboDataError(f"{ds} has no FY{year} deficit")
            ff = ep_ff.get(date, {}).get(year, {}).get("value", 0.0)
            ep_d = ep_deficit[date][year]["value"]
            ep_o = ep_outlays[date][year]["value"]
            ep_r = ep_revenue[date][year]["value"]
            rows.append(
                {
                    "baseline": b,
                    "period": year,
                    "eval_projections_deficit": _round(ep_d),
                    "eval_projections_fannie_freddie": _round(ff),
                    "cbo_data_deficit": _round(cd_deficit[year]["value"]),
                    "deficit_gap": _round(cd_deficit[year]["value"] - (ep_d - ff)),
                    "outlays_gap": _round(cd_outlays[year]["value"] - (ep_o + ff)),
                    "revenue_gap": _round(cd_revenue[year]["value"] - ep_r),
                }
            )
    worst = max(
        abs(r[k]) for r in rows for k in ("deficit_gap", "outlays_gap", "revenue_gap")
    )
    if worst > 0.01:
        raise CboDataError(
            f"cbo-data and eval-projections totals differ by up to ${worst:.3f}bn "
            "after adding back Fannie Mae and Freddie Mac"
        )
    return {
        "note": (
            "cbo-data's ten-year budget counts Fannie Mae and Freddie Mac in "
            "mandatory outlays; eval-projections lists them on their own line and "
            "leaves them out of its totals. With that line added back to outlays "
            "(and so taken off the balance), the two repos' revenue, outlays and "
            "deficit agree in every year of both baselines."
        ),
        "max_abs_gap": _round(worst),
        "rows": rows,
    }


def revision_check(src: CboSource, series: list[dict]) -> dict:
    """The deficit's revision (new minus old, as a positive deficit) against
    CBO's own total change in the new baseline (chg_deficit_net_total)."""
    deficit = next(s for s in series if s["id"] == "deficit_total")
    published = src.series(TEN_YEAR.format(b=NEW_BASELINE), "chg_deficit_net_total")
    rows = []
    for c in deficit["change"]:
        if c["period"] in published:
            cbo = published[c["period"]]["value"]
            rows.append(
                {
                    "period": c["period"],
                    "computed": c["abs"],
                    "cbo": _round(cbo),
                    "gap": _round(c["abs"] - cbo),
                }
            )
    if not rows or max(abs(r["gap"]) for r in rows) > 0.01:
        raise CboDataError(
            "the deficit's revision does not match CBO's chg_deficit_net_total"
        )
    return {
        "note": "The deficit's revision equals CBO's own total change in the deficit since the previous baseline (chg_deficit_net_total).",
        "rows": rows,
    }


def build_baseline_changes(src: CboSource) -> dict:
    series = baseline_series(src)
    return {
        "old": {"id": OLD_BASELINE, "label": baseline_label(OLD_BASELINE)},
        "new": {"id": NEW_BASELINE, "label": baseline_label(NEW_BASELINE)},
        "groups": [{"id": g, "label": label} for g, label in GROUPS],
        "series": series,
        "convention_check": convention_check(src),
        "revision_check": revision_check(src, series),
        "source": {
            "repo": CBO_DATA_REPO,
            "commit": CBO_DATA_COMMIT,
            "url": f"https://github.com/{CBO_DATA_REPO}/tree/{CBO_DATA_COMMIT}/data",
        },
        "credit": CREDIT,
        "licence": LICENCE,
    }


# The vintages files, by variable. Every Public finances file starts cbo,
# deficit (in vintages/), forecast_comparison or public_finances: the
# prefixes the other US modules' validator leaves to this build
VINTAGES_FILES = {
    "deficit": "vintages/deficit.json",
    "debt": "vintages/deficit_debt.json",
}

# --- forecast vintages --------------------------------------------------------


def following_year(baseline_date: str) -> int:
    """The fiscal year after the one under way when a baseline came out
    (projected_year_number 2 in eval-projections): FY2027 for February 2026."""
    y, m = int(baseline_date[:4]), int(baseline_date[5:7])
    return (y + 1 if m >= 10 else y) + 1


VINTAGE_VARS = {
    "deficit": {
        "component": "deficit",
        "label": "Federal budget deficit",
        "sign": -1,
        "measure": "the deficit",
        "note": (
            "Outturn is the federal deficit for each fiscal year (October to "
            "September) as CBO records it in eval-projections' actuals.csv, in $ "
            "billion; a surplus shows as a negative deficit. Totals there leave "
            "out Fannie Mae and Freddie Mac, as do the projections."
        ),
    },
    "debt": {
        "component": "debt",
        "label": "Federal debt held by the public",
        "sign": 1,
        "measure": "debt held by the public",
        "note": (
            "Outturn is federal debt held by the public at the end of each fiscal "
            "year (30 September) as CBO records it in eval-projections' "
            "actuals.csv, in $ billion."
        ),
    },
}


def build_vintages(src: CboSource, variable: str, as_of: str) -> dict:
    spec = VINTAGE_VARS[variable]
    sign = spec["sign"]
    baselines = src.baseline_rows(spec["component"])
    actual = src.actual_rows(spec["component"])
    outturn = [
        {
            "period": year,
            "value": _round(sign * value),
            "source": f"CBO, {EVAL_PROJECTIONS_REPO} actuals.csv ({spec['component']}, $ billion)",
            "as_of": as_of,
        }
        for year, value in actual.items()
    ]
    vintages = []
    for date in sorted(baselines):
        values = [
            {"period": year, "value": _round(sign * v["value"])}
            for year, v in sorted(baselines[date].items())
        ]
        # The rule the page uses for "the following year" must be CBO's own
        for year, v in baselines[date].items():
            if v["year_number"] == 2 and int(year) != following_year(date):
                raise CboDataError(
                    f"{date}: year 2 is FY{year}, not FY{following_year(date)}"
                )
        vintages.append(
            {
                "id": date[:7],
                "label": baseline_label(date[:7]),
                "publisher": "CBO",
                "source": "eval_projections",
                "values": values,
                "base": None,
            }
        )
    ids = [v["id"] for v in vintages]
    if len(set(ids)) != len(ids):
        raise CboDataError(f"{variable}: two baselines in one month")
    # The headline's own figure, for the page to check against (vintages.js)
    outturn_by_year = {o["period"]: o["value"] for o in outturn}
    gaps = []
    for v in vintages:
        if v["id"] < SINCE:
            continue
        target = str(following_year(v["id"] + "-01"))
        if target in EXCLUDED_YEARS:
            continue
        point = next((p for p in v["values"] if p["period"] == target), None)
        if point and target in outturn_by_year:
            gaps.append(abs(point["value"] - outturn_by_year[target]))
    return {
        "variable": variable,
        "label": spec["label"],
        "unit": "usd_bn",
        "period_type": "fiscal_year_us",
        "outturn": outturn,
        "outturn_note": spec["note"],
        "outturn_as_at_last_forecast": [],
        "vintages": vintages,
        "latest_vintage": vintages[-1]["id"],
        "summary": {
            "horizon": "following fiscal year",
            "n_forecasts": len(gaps),
            "mean_abs_difference": _round(sum(gaps) / len(gaps), 4) if gaps else None,
            "difference_unit": "usd_bn",
            "excluded_periods": EXCLUDED_YEARS,
            "since": SINCE,
        },
        "reproduction_check": None,
        "source_files": [
            {
                "name": f["name"],
                "sha256": f["sha256"],
                "publication": f"{EVAL_PROJECTIONS_REPO} at {EVAL_PROJECTIONS_COMMIT[:12]}",
            }
            for f in src.files.values()
            if f["name"].startswith(EVAL_PROJECTIONS_REPO)
        ],
        "licence": LICENCE,
    }


def build_us(
    fetcher: Fetcher,
    out_dir: Path = US_PUBLIC_DATA,
    now: datetime | None = None,
) -> Report:
    """Write every US data file; stops (raises CboDataError) before writing
    anything if a CBO file, baseline or check fails."""
    now = now or datetime.now(timezone.utc)
    stamp = now.strftime("%Y-%m-%dT%H:%M:%SZ")
    report = Report()
    src = CboSource(fetcher)
    as_of = now.date().isoformat()
    payloads = {
        VINTAGES_FILES["deficit"]: build_vintages(src, "deficit", as_of),
        VINTAGES_FILES["debt"]: build_vintages(src, "debt", as_of),
        "cbo_baseline_changes.json": build_baseline_changes(src),
    }
    # source_files for the baseline-changes file: every cbo-data file read
    payloads["cbo_baseline_changes.json"]["source_files"] = [
        {
            "name": f["name"],
            "sha256": f["sha256"],
            "publication": f"{CBO_DATA_REPO} at {CBO_DATA_COMMIT[:12]}",
        }
        for f in src.files.values()
        if f["name"].startswith(CBO_DATA_REPO)
    ]
    for rel, payload in payloads.items():
        _check_finite(rel, payload)
        write_if_changed(out_dir / rel, payload, report, {"generated_at": stamp})
    # The manifest is shared with the other US modules: this build owns only
    # its "public_finances" block and leaves every other key as it finds it
    block = {
        "sources": [
            {
                "id": "eval_projections",
                "repo": EVAL_PROJECTIONS_REPO,
                "commit": EVAL_PROJECTIONS_COMMIT,
                "files": [VINTAGES_FILES["deficit"], VINTAGES_FILES["debt"]],
            },
            {
                "id": "cbo_data",
                "repo": CBO_DATA_REPO,
                "commit": CBO_DATA_COMMIT,
                "files": ["cbo_baseline_changes.json"],
            },
        ],
        "baselines": {"old": OLD_BASELINE, "new": NEW_BASELINE},
        "files": sorted(payloads),
    }
    merge_manifest(out_dir / "manifest.json", block, report, stamp)
    return report


def merge_manifest(path: Path, block: dict, report: Report, stamp: str) -> bool:
    """Put this build's ``public_finances`` block into the shared US
    manifest, leaving every other key as it finds it. Rewritten only when
    the block's content or a data file changed, so a rerun changes nothing.
    Returns True if written."""
    block = dict(block)
    block["content_hash"] = content_hash(block)
    manifest = json.loads(path.read_text()) if path.exists() else {}
    manifest.setdefault("product", "US economy tracker")
    manifest.setdefault("country", "us")
    old = manifest.get("public_finances") or {}
    if old.get("content_hash") == block["content_hash"] and not report.changed:
        return False
    block["updated"] = stamp
    block["checked"] = stamp
    manifest["public_finances"] = block
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(manifest, indent=1, ensure_ascii=False) + "\n")
    report.changed.append(str(path))
    return True


def _check_finite(name: str, payload) -> None:
    def walk(x):
        if isinstance(x, float) and not math.isfinite(x):
            raise CboDataError(f"{name}: a value is not finite")
        if isinstance(x, dict):
            for v in x.values():
                walk(v)
        elif isinstance(x, list):
            for v in x:
                walk(v)

    walk(payload)
