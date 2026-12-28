"""Fiscal drag on Modal -> public/data/uk/fiscal_drag.json.

NOT DEPLOYED AND NOT RUN. The code and the output schema are ready; running
it needs Vahid's go-ahead (Modal spend, the private UK dataset).

Output (read by src/utils/dataContract.js ``readFiscalDrag``)::

    {"status": "ready", "tax_year": "2026-27",
     "thresholds": [{"year": "2021-22", "personal_allowance": 100.0,
                     "higher_rate": 100.0, "earnings_index": 100.0,
                     "personal_allowance_gbp": 12570, "higher_rate_gbp": 50270,
                     "earnings_gbp_week": 579.1, "earnings_months": 12}, ...],
     "extra": {"taxpayers": ..., "higher_rate_taxpayers": ...},
     "counts": {"frozen": {...}, "cpi_uprated": {...}},
     "counterfactual_thresholds": {"personal_allowance_gbp": ..., "higher_rate_gbp": ...},
     "counterfactual": "...", "caveat": "...", "dataset": "...",
     "policyengine": {"version": ..., "policyengine_uk": ...}, "generated_at": ...}

- ``thresholds``: the personal allowance and higher-rate threshold as
  legislated (policyengine-uk parameters) and average weekly earnings (ONS
  KAB9, financial-year average), each as an index with 2021-22 = 100.
- ``extra``: in ``tax_year``, income taxpayers and higher- or additional-rate
  taxpayers under the frozen thresholds minus the number had the personal
  allowance and basic-rate band risen each April by the previous September's
  CPI from 2021-22 (counterfactual: an open question in PLAN.md). Counts come
  from ``pe.uk.managed_microsimulation`` (certified Microcosm UK dataset,
  private: read inside Modal with the workspace secret
  ``pe-uk-private-hf-read-token``). Scottish income tax bands are left as
  legislated in both runs; only the UK-wide allowance and the rest-of-UK
  basic-rate band move.

Why Modal: a UK population simulation needs about 35 GB of memory; GitHub's
standard runner has 16 GB. No web endpoint: nothing calls it from the page.

Run (after go-ahead)::

    uv run --extra fiscal-drag modal run pipeline/country_diagnostic_data/modal_fiscal_drag.py

``pending_payload`` writes the placeholder the page reads until then.

Without Modal (``write_partial``, run by ``country-diagnostic-data
households`` on every UK refresh): ``thresholds`` and
``counterfactual_thresholds`` need only policyengine-uk's parameters, CPI and
KAB9, so they are written with ``"status": "partial"`` and ``"extra": null``.
The Modal job later merges its result into the file (``merge``), and a
partial run never drops ``extra`` or ``counts`` once they are there.
"""

from __future__ import annotations

import json
import math
from datetime import datetime, timezone
from pathlib import Path

APP_NAME = "uk-economy-tracker-fiscal-drag"
HF_SECRET = "pe-uk-private-hf-read-token"
CPU = 8.0
MEMORY_MB = 65536
TIMEOUT_S = 3600
FIRST_YEAR = 2021
PA = "gov.hmrc.income_tax.allowances.personal_allowance.amount"
BASIC_BAND = "gov.hmrc.income_tax.rates.uk[1].threshold"
OUT = (
    Path(__file__).resolve().parents[2] / "public" / "data" / "uk" / "fiscal_drag.json"
)


# Income Tax Act 2007: the personal allowance rounds up to £10 (s.57(3)), the
# basic rate limit to £100 (s.21(3)). Finance Act 2021 s.5 disapplies both
# sections, and sets £12,570 and £37,700, for 2022-23 to 2030-31.
PA_STEP = 10
BAND_STEP = 100


def cpi_uprated(base: float, september_cpi: list[float], step: int) -> float:
    """Raise by each September CPI, rounding up to a multiple of ``step``."""
    value = base
    for rate in september_cpi:
        # round() first: a float a hair over a multiple must not gain a step
        value = math.ceil(round(value * (1 + rate / 100) / step, 6)) * step
    return float(value)


def fiscal_label(year: int) -> str:
    return f"{year}-{str(year + 1)[-2:]}"


def earnings_by_year(
    kab9: list[dict], years: list[int]
) -> dict[int, tuple[float, int]]:
    """Financial-year average of AWE total pay (KAB9, £ a week) and the number
    of months it averages (fewer than 12 for the current year)."""
    values = {o["period"]: o["value"] for o in kab9 if o.get("value") is not None}
    out = {}
    for year in years:
        months = [
            f"{year + (m < 4)}-{m:02d}" for m in (4, 5, 6, 7, 8, 9, 10, 11, 12, 1, 2, 3)
        ]
        got = [values[p] for p in months if p in values]
        if got:
            out[year] = (sum(got) / len(got), len(got))
    return out


def threshold_rows(
    personal_allowance: dict[int, float],
    higher_rate: dict[int, float],
    earnings: dict[int, tuple[float, int]],
) -> list[dict]:
    """Rows for the thresholds chart, each series indexed to 2021-22 = 100."""
    base = FIRST_YEAR
    rows = []
    for year in sorted(personal_allowance):
        e = earnings.get(year)
        rows.append(
            {
                "year": fiscal_label(year),
                "personal_allowance": round(
                    personal_allowance[year] / personal_allowance[base] * 100, 2
                ),
                "higher_rate": round(higher_rate[year] / higher_rate[base] * 100, 2),
                "earnings_index": round(e[0] / earnings[base][0] * 100, 2)
                if e and base in earnings
                else None,
                "personal_allowance_gbp": personal_allowance[year],
                "higher_rate_gbp": higher_rate[year],
                "earnings_gbp_week": round(e[0], 2) if e else None,
                "earnings_months": e[1] if e else 0,
            }
        )
    return rows


THRESHOLD_FILES = {
    "personal_allowance": "parameters/gov/hmrc/income_tax/allowances/personal_allowance/amount.yaml",
    "basic_band": "parameters/gov/hmrc/income_tax/rates/uk.yaml",
}
COUNTERFACTUAL = (
    "what the Income Tax Act 2007's indexation rules would have given from 2021-22. Each April they raise the "
    "personal allowance by the previous September's CPI, rounded up to £10 (s.57), and the basic rate limit by the "
    "same rate, rounded up to £100 (s.21); the higher-rate threshold is the two added together. Finance Act 2021 "
    "s.5 (as amended) sets both amounts in law and switches those rules off for 2022-23 to 2030-31"
)


def legislated_until() -> int:
    """The last tax year policyengine-uk holds a legislated value for (later
    years are its own indexation projections): the latest date in the
    personal allowance's parameter file."""
    import re
    from importlib.resources import files

    text = (
        files("policyengine_uk") / THRESHOLD_FILES["personal_allowance"]
    ).read_text()
    return max(int(y) for y in re.findall(r"^\s+(\d{4})-\d{2}-\d{2}:", text, re.M))


def counterfactual_rows(
    pa_base: float, band_base: float, september_cpi: dict[str, float], last: int
) -> list[dict]:
    """CPI-uprated thresholds each year from 2021-22 while September CPI is
    known (September of year Y-1 sets April of year Y)."""
    rows, pa, band = [], pa_base, band_base
    for year in range(FIRST_YEAR, last + 1):
        if year > FIRST_YEAR:
            cpi = september_cpi.get(str(year - 1))
            if cpi is None:
                break
            pa = cpi_uprated(pa, [cpi], PA_STEP)
            band = cpi_uprated(band, [cpi], BAND_STEP)
        rows.append(
            {
                "year": fiscal_label(year),
                "september_cpi": september_cpi.get(str(year - 1))
                if year > FIRST_YEAR
                else None,
                "personal_allowance_gbp": pa,
                "higher_rate_gbp": pa + band,
            }
        )
    return rows


def partial_payload(
    pa: dict[int, float],
    band: dict[int, float],
    september_cpi: dict[str, float],
    kab9: list[dict],
    tax_year: int,
    versions: dict | None = None,
) -> dict:
    """Everything but the population counts. ``pa``/``band``: legislated
    values by April year, 2021 to the last legislated year."""
    years = sorted(pa)
    hrt = {y: pa[y] + band[y] for y in years}
    rows = threshold_rows(pa, hrt, earnings_by_year(kab9, years))
    for row in rows:
        row["in_force"] = int(row["year"][:4]) <= tax_year
    cf = counterfactual_rows(pa[FIRST_YEAR], band[FIRST_YEAR], september_cpi, years[-1])
    now = next((r for r in cf if r["year"] == fiscal_label(tax_year)), None)
    return {
        "status": "partial",
        "note": "Thresholds and the CPI-uprated counterfactual only; the population estimate (extra taxpayers) needs the Modal job, not run yet.",
        "tax_year": fiscal_label(tax_year),
        "thresholds": rows,
        "legislated_until": fiscal_label(years[-1]),
        "extra": None,
        "counterfactual_thresholds": {
            "tax_year": fiscal_label(tax_year),
            "personal_allowance_gbp": now["personal_allowance_gbp"] if now else None,
            "higher_rate_gbp": now["higher_rate_gbp"] if now else None,
            "by_year": cf,
        },
        "counterfactual": COUNTERFACTUAL,
        "caveat": "Thresholds as legislated (policyengine-uk parameters). Scottish income tax bands differ.",
        "dataset": None,
        "policyengine": versions,
    }


def merge(existing: dict | None, new: dict) -> dict:
    """``new`` over ``existing``, except that a partial run keeps a Modal
    result's status, extra, counts and dataset."""
    existing = existing or {}
    if new.get("status") == "partial" and existing.get("status") == "ready":
        keep = ("status", "note", "extra", "counts", "dataset", "caveat")
        return {**existing, **new, **{k: existing[k] for k in keep if k in existing}}
    out = {**existing, **new}
    if new.get("status") == "ready":
        out.pop("note", None)
        # the Modal rows stop at the tax year; the partial ones run on to
        # the last legislated year and carry the counterfactual by year
        if len(existing.get("thresholds") or []) > len(new.get("thresholds") or []):
            out["thresholds"] = existing["thresholds"]
        out["counterfactual_thresholds"] = {
            **(existing.get("counterfactual_thresholds") or {}),
            **(new.get("counterfactual_thresholds") or {}),
        }
    return out


def write_partial(today, out: Path = OUT) -> dict:
    """Thresholds and counterfactual from policyengine-uk's parameters and
    the committed CPI and KAB9 series, merged into ``out``."""
    import importlib.metadata as md

    from policyengine_uk import CountryTaxBenefitSystem

    from .build import Report, write_if_changed

    it = CountryTaxBenefitSystem().parameters.gov.hmrc.income_tax
    last = legislated_until()
    years = range(FIRST_YEAR, last + 1)
    pa = {
        y: float(it.allowances.personal_allowance.amount(f"{y}-04-30")) for y in years
    }
    band = {y: float(it.rates.uk.brackets[1].threshold(f"{y}-04-30")) for y in years}
    data = out.parent / "series"
    cpi = json.loads((data / "cpi.json").read_text())["observations"]
    sept = {
        o["period"][:4]: (o.get("first_published") or o["value"])
        for o in cpi
        if o["period"].endswith("-09") and o["value"] is not None
    }
    kab9 = json.loads((data / "awe_total_level.json").read_text())["observations"]
    tax_year = today.year if (today.month, today.day) >= (4, 6) else today.year - 1
    versions = {
        "version": md.version("policyengine"),
        "policyengine_uk": md.version("policyengine-uk"),
    }
    existing = json.loads(out.read_text()) if out.exists() else None
    payload = merge(existing, partial_payload(pa, band, sept, kab9, tax_year, versions))
    payload.pop("content_hash", None)
    payload.pop("generated_at", None)
    stamp = {"generated_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")}
    write_if_changed(out, payload, Report(), stamp)
    return payload


def pending_payload() -> dict:
    return {
        "status": "pending",
        "note": "Population estimate not yet run. The Modal job is written but not deployed (needs PolicyEngine's go-ahead).",
        "tax_year": None,
        "thresholds": [],
        "extra": None,
        "counterfactual": "Personal allowance and basic-rate band raised each April by the previous September's CPI from 2021-22 (open question)",
        "caveat": "PolicyEngine estimates from survey data reweighted to official totals; HMRC's own taxpayer projections differ.",
        "dataset": None,
        "policyengine": None,
        "generated_at": None,
    }


def write_pending(out: Path = OUT) -> None:
    if out.exists() and json.loads(out.read_text()).get("status") != "pending":
        return  # never overwrite a real result with the placeholder
    if out.exists() and json.loads(out.read_text()) == pending_payload():
        return
    out.write_text(json.dumps(pending_payload(), indent=1) + "\n")


def compute(september_cpi: dict[str, float], kab9: list[dict], tax_year: int) -> dict:
    """Runs where the dataset is (inside Modal). ``september_cpi`` maps
    '2021' -> September 2021 CPI (which sets April 2022); ``kab9`` is the
    observations of public/data/uk/series/awe_total_level.json."""
    import importlib.metadata as md

    import policyengine as pe

    years = list(range(FIRST_YEAR, tax_year + 1))
    sim = pe.uk.managed_microsimulation()
    params = sim.tax_benefit_system.parameters
    it = params.gov.hmrc.income_tax

    def pa_at(year):
        return float(it.allowances.personal_allowance.amount(f"{year}-04-30"))

    def band_at(year):
        return float(it.rates.uk.brackets[1].threshold(f"{year}-04-30"))

    pa = {y: pa_at(y) for y in years}
    hrt = {y: pa_at(y) + band_at(y) for y in years}
    cpis = [september_cpi[str(y - 1)] for y in range(FIRST_YEAR + 1, tax_year + 1)]
    pa_cf = cpi_uprated(pa_at(FIRST_YEAR), cpis, PA_STEP)
    band_cf = cpi_uprated(band_at(FIRST_YEAR), cpis, BAND_STEP)

    def counts(simulation) -> dict:
        tax = simulation.calculate("income_tax", tax_year)
        band = simulation.calculate("tax_band", tax_year)
        higher = (band == "HIGHER") | (band == "ADDITIONAL")
        return {
            "taxpayers": float((tax > 0).sum()),
            "higher_rate_taxpayers": float(higher.sum()),
        }

    frozen = counts(sim)
    period = f"{tax_year}-01-01.{tax_year}-12-31"
    uprated = counts(
        pe.uk.managed_microsimulation(
            reform={PA: {period: pa_cf}, BASIC_BAND: {period: band_cf}}
        )
    )
    return {
        "status": "ready",
        "tax_year": fiscal_label(tax_year),
        "thresholds": threshold_rows(pa, hrt, earnings_by_year(kab9, years)),
        "extra": {k: frozen[k] - uprated[k] for k in frozen},
        "counts": {"frozen": frozen, "cpi_uprated": uprated},
        "counterfactual_thresholds": {
            "personal_allowance_gbp": pa_cf,
            "higher_rate_gbp": pa_cf + band_cf,
        },
        "counterfactual": COUNTERFACTUAL,
        "caveat": "PolicyEngine estimates from survey data reweighted to official totals; HMRC's own taxpayer projections differ. Higher-rate taxpayers include additional-rate (and Scottish higher, advanced and top rate) taxpayers.",
        "dataset": "certified default (managed_microsimulation)",
        "policyengine": {
            "version": md.version("policyengine"),
            "policyengine_uk": md.version("policyengine-uk"),
        },
        "generated_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
    }


try:  # the Modal app is defined only where modal is installed (extra 'fiscal-drag')
    import modal
except ImportError:  # pragma: no cover
    modal = None

if modal is not None:
    _root = Path(__file__).resolve().parents[2]
    image = (
        modal.Image.debian_slim(
            python_version=(_root / ".python-version").read_text().strip()
        )
        .uv_sync(str(_root), frozen=True, extras=["households"])
        .add_local_python_source("country_diagnostic_data")
        if modal.is_local()
        else modal.Image.debian_slim()
    )
    app = modal.App(APP_NAME, image=image)

    @app.function(
        cpu=CPU,
        memory=MEMORY_MB,
        timeout=TIMEOUT_S,
        retries=0,
        secrets=[
            modal.Secret.from_name(HF_SECRET, required_keys=["HUGGING_FACE_TOKEN"])
        ],
    )
    def run(september_cpi: dict[str, float], kab9: list[dict], tax_year: int) -> dict:
        return compute(september_cpi, kab9, tax_year)

    @app.local_entrypoint()
    def main(tax_year: int = 0):
        data = _root / "public" / "data" / "uk" / "series"
        cpi = json.loads((data / "cpi.json").read_text())["observations"]
        sept = {
            o["period"][:4]: (o.get("first_published") or o["value"])
            for o in cpi
            if o["period"].endswith("-09")
        }
        kab9 = json.loads((data / "awe_total_level.json").read_text())["observations"]
        now = datetime.now()
        year = tax_year or (now.year if now.month >= 4 else now.year - 1)
        result = run.remote(sept, kab9, year)
        existing = json.loads(OUT.read_text()) if OUT.exists() else None
        result = merge(existing, result)
        result.pop("content_hash", None)
        OUT.write_text(json.dumps(result, indent=1) + "\n")
        print(f"wrote {OUT}")
