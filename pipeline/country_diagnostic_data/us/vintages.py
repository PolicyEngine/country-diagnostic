"""Forecast vintages ("hedgehog" charts) for the US: CBO by default, the
Survey of Professional Forecasters as the toggle (PLAN-US.md section 7).

Files (same shape as the UK's ``vintages/<variable>.json``, plus
``forecaster`` and ``alternatives`` so the page can offer the toggle):

- ``gdp_level.json`` / ``gdp_level_spf.json``: real GDP as a level, index
  2019 = 100 (the default view, as the UK decided);
- ``gdp.json`` / ``gdp_spf.json``: real GDP growth, calendar year;
- ``cpi.json`` (calendar-year average CPI-U) / ``cpi_spf.json`` (fourth
  quarter on fourth quarter, SPF's own definition);
- ``unemployment.json`` / ``unemployment_spf.json``: calendar-year average;
- ``pce.json`` / ``pce_spf.json``: PCE prices (CBO calendar-year average;
  SPF fourth quarter on fourth quarter, from 2007).

Levels are never compared across vintages directly (CBO and SPF rebase
their chained dollars): each vintage's path is its own growth applied to
today's BEA estimate of the last period the forecaster knew, as the UK
chart does. The deficit is CBO-only and belongs to the public-finances
module.
"""

from __future__ import annotations

from datetime import date
from pathlib import Path

from .. import periods
from ..build import Report, _r, read_json, write_if_changed
from . import bls, cbo_econ, spf

INDEX_BASE = "2019"
EXCLUDED = ["2020", "2021"]
SINCE = {"cbo": "2024-02", "spf": "2010-02"}
FORECASTERS = {
    "cbo": {
        "label": "CBO",
        "publisher": "CBO",
        "licence": "Public domain (17 USC 105), US-CBO/cbo-data LICENSE.md",
    },
    "spf": {
        "label": "Professional forecasters",
        "publisher": "Survey of Professional Forecasters",
        "licence": "Federal Reserve Bank of Philadelphia; its online terms of use (read 28 December 2026) allow informational, educational and research use and do not mention republishing: shown on the page, left out of the all-data downloads",
    },
}
CBO_VARS = {
    "gdp": "real_gdp_pct_change",
    "cpi": "cpiu_pct_change",
    "unemployment": "unemployment_rate",
    "pce": "pce_price_index_pct_change",
}
LABELS = {
    "gdp": "Real GDP growth",
    "gdp_level": "Real GDP, level (implied from each forecast's growth rates)",
    "cpi": "CPI-U inflation",
    "unemployment": "Unemployment rate (16 and over)",
    "pce": "PCE price inflation",
}
CBO_COVERAGE = (
    "CBO's economic projections are machine-readable from February 2024 (US-CBO/cbo-data); "
    "earlier vintages sit in the supplemental data to 'CBO's Economic Forecasting Record' on "
    "cbo.gov, which blocks scripts, so the CBO lines start in 2024. The Professional "
    "forecasters toggle carries the longer history."
)


# --- outturns -----------------------------------------------------------------------------


# The variables whose forecast files the page shows: CPI-U is the one PolicyEngine
# US takes from CBO. The rest are still worked out, so adding one back is one word.
PUBLISHED = {"cpi"}


def _publish(path: Path, payload: dict, *args) -> None:
    if path.stem.removesuffix("_spf") in PUBLISHED:
        write_if_changed(path, payload, *args)


def _monthly(payload: dict | None) -> dict[str, float]:
    return {
        o["period"]: o["value"]
        for o in (payload or {}).get("observations", [])
        if o["value"] is not None
    }


def annual_means(
    values: dict[str, float], allow_gap: str | None = "2025-10"
) -> dict[str, tuple[float, int]]:
    """{year: (mean, months used)}; a year with one missing month is kept only
    if that month is ``allow_gap`` (October 2025, the shutdown)."""
    by: dict[str, list[float]] = {}
    for p, v in values.items():
        by.setdefault(p[:4], []).append(v)
    out = {}
    for y, vs in by.items():
        missing = [f"{y}-{m:02d}" for m in range(1, 13) if f"{y}-{m:02d}" not in values]
        if not missing or (len(missing) == 1 and missing[0] == allow_gap):
            out[y] = (sum(vs) / len(vs), len(vs))
    return out


def quarterly_means(values: dict[str, float]) -> dict[str, float]:
    """Q4 (and other quarter) averages of a monthly series; a quarter with
    the October 2025 gap uses its two other months."""
    out = {}
    years = sorted({p[:4] for p in values})
    for y in years:
        for q in range(1, 5):
            ms = [f"{y}-{3 * q - k:02d}" for k in (2, 1, 0)]
            vs = [values[m] for m in ms if m in values]
            if len(vs) == 3 or (len(vs) == 2 and "2025-10" in ms):
                out[f"{y}-Q{q}"] = sum(vs) / len(vs)
    return out


def gdp_annual(payloads: dict) -> dict[str, float]:
    """Calendar-year real GDP: mean of the four quarters at annual rates
    (BEA A191RX, millions of chained 2017 dollars), in billions."""
    q = {
        o["period"]: o["value"]
        for o in payloads["gdp_level"]["observations"]
        if o["value"] is not None
    }
    out = {}
    for y in sorted({p[:4] for p in q}):
        vs = [q.get(f"{y}-Q{k}") for k in range(1, 5)]
        if None not in vs:
            out[y] = sum(vs) / 4 / 1000
    return out


def outturns(payloads: dict, cpi: dict, today: date) -> dict:
    cpi_annual = cpi["annual"]
    asof = today.isoformat()
    out: dict[str, list[dict]] = {}
    g = gdp_annual(payloads)
    out["gdp_level"] = [
        {
            "period": y,
            "value": round(v, 3),
            "index": round(v / g[INDEX_BASE] * 100, 3),
            "source": "BEA A191RX (mean of the four quarters), $ billion, chained 2017 dollars",
            "as_of": asof,
        }
        for y, v in sorted(g.items())
    ]
    out["gdp"] = [
        {
            "period": y,
            "value": round((v / g[str(int(y) - 1)] - 1) * 100, 3),
            "source": "PolicyEngine from BEA A191RX (change in the annual average)",
            "as_of": asof,
        }
        for y, v in sorted(g.items())
        if str(int(y) - 1) in g
    ]
    out["cpi"] = [
        {
            "period": y,
            "value": round((cpi_annual[y] / cpi_annual[str(int(y) - 1)] - 1) * 100, 3),
            "source": "PolicyEngine from BLS CUUR0000SA0 annual averages (change in the annual average)",
            "as_of": asof,
        }
        for y in sorted(cpi_annual)
        if str(int(y) - 1) in cpi_annual
    ]
    u = annual_means(_monthly(payloads.get("unemp_rate")))
    out["unemployment"] = [
        {
            "period": y,
            "value": round(v, 3),
            "source": "PolicyEngine from BLS LNS14000000 (mean of the months)"
            + (" (11 months: no October 2025 figure)" if n == 11 else ""),
            "as_of": asof,
        }
        for y, (v, n) in sorted(u.items())
    ]
    pce = annual_means(_monthly(payloads.get("pce_price")), allow_gap=None)
    out["pce"] = [
        {
            "period": y,
            "value": round((v / pce[str(int(y) - 1)][0] - 1) * 100, 3),
            "source": "PolicyEngine from BEA DPCERG (change in the annual average)",
            "as_of": asof,
        }
        for y, (v, _) in sorted(pce.items())
        if str(int(y) - 1) in pce
    ]

    def q4(values: dict[str, float], src: str) -> list[dict]:
        qm = quarterly_means(values)
        return [
            {
                "period": y,
                "value": round((qm[f"{y}-Q4"] / qm[f"{int(y) - 1}-Q4"] - 1) * 100, 3),
                "source": src,
                "as_of": asof,
            }
            for y in sorted({p[:4] for p in qm})
            if f"{y}-Q4" in qm and f"{int(y) - 1}-Q4" in qm
        ]

    out["cpi_q4"] = q4(
        cpi["sa_monthly"] or _monthly(payloads.get("cpi_sa")),
        "PolicyEngine from BLS CUSR0000SA0 (fourth-quarter average on the year before; Q4 2025 uses November and December)",
    )
    out["pce_q4"] = q4(
        _monthly(payloads.get("pce_price")),
        "PolicyEngine from BEA DPCERG (fourth-quarter average on the year before)",
    )
    return out


# --- vintages ----------------------------------------------------------------------------


def level_path(
    growth: dict[str, float], anchor_year: str, anchor_value: float, base_level: float
) -> list[dict]:
    """Compound calendar-year growth from today's estimate of the anchor year."""
    out = [
        {
            "period": anchor_year,
            "value": round(anchor_value, 3),
            "index": round(anchor_value / base_level * 100, 3),
        }
    ]
    level = anchor_value
    for y in sorted(k for k in growth if k > anchor_year):
        if str(int(y) - 1) != out[-1]["period"]:
            break
        level *= 1 + growth[y] / 100
        out.append(
            {
                "period": y,
                "value": round(level, 3),
                "index": round(level / base_level * 100, 3),
            }
        )
    return out


def summarise(
    vintages: list[dict], outturn: list[dict], forecaster: str, value_key: str = "value"
) -> dict:
    out_map = {o["period"]: o[value_key] for o in outturn}
    diffs = []
    for v in vintages:
        if v["id"] < SINCE[forecaster]:
            continue
        target = str(int(v["id"][:4]) + 1)
        if target in EXCLUDED:
            continue
        fv = {x["period"]: x.get(value_key, x["value"]) for x in v["values"]}.get(
            target
        )
        if fv is not None and target in out_map:
            diffs.append(abs(fv - out_map[target]))
    return {
        "horizon": "the following calendar year",
        "n_forecasts": len(diffs),
        "mean_abs_difference": _r(sum(diffs) / len(diffs), 3) if diffs else None,
        "excluded_periods": EXCLUDED,
        "since": SINCE[forecaster],
    }


def _payload(
    var,
    forecaster,
    unit,
    period_type,
    outturn,
    note,
    vintages,
    source_files,
    summary,
    extra=None,
) -> dict:
    other = "spf" if forecaster == "cbo" else "cbo"
    base_var = var
    p = {
        "variable": base_var,
        "label": LABELS[var],
        "unit": unit,
        "period_type": period_type,
        "forecaster": forecaster,
        "forecaster_label": FORECASTERS[forecaster]["label"],
        "alternatives": [
            {
                "forecaster": f,
                "label": FORECASTERS[f]["label"],
                "file": f"{var}{'' if f == 'cbo' else '_spf'}.json",
                "default": f == "cbo",
            }
            for f in ("cbo", "spf")
        ],
        "outturn": outturn,
        "outturn_note": note,
        "outturn_as_at_last_forecast": [],
        "vintages": vintages,
        "latest_vintage": vintages[-1]["id"] if vintages else None,
        "summary": summary,
        "reproduction_check": None,
        "source_files": source_files,
        "licence": FORECASTERS[forecaster]["licence"],
    }
    del other
    p.update(extra or {})
    return p


OUTTURN_NOTES = {
    "gdp": "Outturn is real GDP growth in the calendar-year average (BEA A191RX, mean of the four quarters at annual rates), as BEA publishes it today. BEA revises GDP, so the figures each forecast was made against differed.",
    "gdp_level": "Outturn is real GDP (BEA A191RX, mean of the four quarters at annual rates), $ billion in chained 2017 dollars and as an index with 2019 = 100.",
    "cpi": "Outturn is the change in the calendar-year average CPI-U (BLS CUUR0000SA0 annual averages). BLS does not revise the unadjusted CPI-U once published, so this is the figure each forecast was made against. BLS published a 2025 annual average despite the missing October 2025 figure.",
    "unemployment": "Outturn is the calendar-year average of the monthly unemployment rate (BLS LNS14000000, Current Population Survey). 2025 averages 11 months: BLS did not collect October 2025 (federal shutdown). The outturn shown here starts in 2007.",
    "pce": "Outturn is the change in the calendar-year average PCE price index (BEA DPCERG), as BEA publishes it today; BEA revises it.",
    "cpi_q4": "Outturn is CPI-U inflation, fourth quarter on fourth quarter (BLS CUSR0000SA0, seasonally adjusted, quarterly averages), the definition SPF forecasters use. The fourth quarter of 2025 averages November and December only (no October 2025 figure).",
    "pce_q4": "Outturn is PCE price inflation, fourth quarter on fourth quarter (BEA DPCERG quarterly averages), the definition SPF forecasters use.",
}


def _known_cbo(out_dir: Path) -> list[str]:
    """The CBO vintages the committed files hold."""
    held = read_json(out_dir / "vintages" / "cpi.json") or {}
    return [v["id"] for v in held.get("vintages", []) if v.get("publisher") == "CBO"]


def build_cbo(fetcher, outs: dict, out_dir: Path, now: str, report: Report) -> dict:
    ids = cbo_econ.list_vintages(fetcher, _known_cbo(out_dir))
    vints = [cbo_econ.fetch_vintage(fetcher, v) for v in ids]
    files = [
        {
            "name": f"US-CBO/cbo-data {v['file']}",
            "sha256": v["sha256"],
            "publication": f"CBO economic projections, {v['label']}",
        }
        for v in vints
    ]
    summary = {}
    for var, cvar in CBO_VARS.items():
        vintages = []
        for v in vints:
            vals = v["values"].get(cvar, {})
            first = cbo_econ.first_projected_year(v, cvar)
            if not vals or first is None:
                continue
            keep = {y: x for y, x in vals.items() if y >= str(int(first) - 1)}
            vintages.append(
                {
                    "id": v["id"],
                    "label": v["label"],
                    "publisher": "CBO",
                    "source": "cbo_data",
                    "values": [
                        {"period": y, "value": _r(x, 4)}
                        for y, x in sorted(keep.items())
                    ],
                    "base": {
                        "period": str(int(first) - 1),
                        "value": _r(vals[str(int(first) - 1)], 4),
                        "source": "CBO's estimate in the same file",
                    }
                    if str(int(first) - 1) in vals
                    else None,
                }
            )
        outturn = outs[var]
        payload = _payload(
            var,
            "cbo",
            "percent",
            "calendar_year",
            outturn,
            OUTTURN_NOTES[var],
            vintages,
            files,
            summarise(vintages, outturn, "cbo"),
            {"coverage_note": CBO_COVERAGE},
        )
        _publish(
            out_dir / "vintages" / f"{var}.json", payload, report, {"generated_at": now}
        )
        summary[var] = payload["latest_vintage"]
    # GDP level: each vintage's growth applied to today's BEA level of the year before its first projected year
    g = {o["period"]: o["value"] for o in outs["gdp_level"]}
    base = g[INDEX_BASE]
    vintages = []
    for v in vints:
        growth = v["values"].get("real_gdp_pct_change", {})
        first = cbo_econ.first_projected_year(v, "real_gdp_pct_change")
        if not growth or first is None or str(int(first) - 1) not in g:
            continue
        anchor = str(int(first) - 1)
        vintages.append(
            {
                "id": v["id"],
                "label": v["label"],
                "publisher": "CBO",
                "source": "cbo_data",
                "anchor_year": anchor,
                "values": level_path(
                    {y: x for y, x in growth.items() if y >= first},
                    anchor,
                    g[anchor],
                    base,
                ),
            }
        )
    payload = _payload(
        "gdp_level",
        "cbo",
        "usd_bn",
        "calendar_year",
        outs["gdp_level"],
        OUTTURN_NOTES["gdp_level"],
        vintages,
        files,
        dict(
            summarise(vintages, outs["gdp_level"], "cbo", "index"),
            difference_unit="index points (2019 = 100)",
        ),
        {
            "unit_label": "$ billion, chained 2017 dollars",
            "index_unit": "index, 2019 = 100",
            "index_base": INDEX_BASE,
            "default_view": True,
            "growth_file": "gdp.json",
            "method_note": "Implied level path: each CBO vintage's calendar-year growth rates applied to today's BEA estimate of real GDP in the year before its first projected year. CBO projected against data since revised, so a path shows the growth each vintage expected, not the level it expected.",
            "coverage_note": CBO_COVERAGE,
        },
    )
    _publish(
        out_dir / "vintages" / "gdp_level.json", payload, report, {"generated_at": now}
    )
    summary["gdp_level"] = payload["latest_vintage"]
    return summary


def build_spf(
    fetcher, payloads: dict, outs: dict, out_dir: Path, now: str, report: Report
) -> dict:
    data = spf.fetch(fetcher)
    files = [
        {
            "name": "medianLevel.xlsx (Philadelphia Fed SPF)",
            "sha256": data["sha256"],
            "publication": "Survey of Professional Forecasters, median forecasts",
        }
    ]
    sheets = data["sheets"]
    summary = {}

    def years(s):
        return [str(s["year"] + k) for k in range(4)]

    # CPI and PCE: Q4/Q4 for the survey year and the next two
    for var, sheet, oname, first in (
        ("cpi", "CPI", "cpi_q4", None),
        ("pce", "PCE", "pce_q4", None),
    ):
        vintages = []
        for s in sheets[sheet]:
            vals = [
                (y, x)
                for y, x in zip(years(s), s["annual"][:3], strict=False)
                if x is not None
            ]
            if vals:
                vintages.append(
                    {
                        "id": s["id"],
                        "label": s["label"],
                        "publisher": "Survey of Professional Forecasters",
                        "source": "spf",
                        "values": [{"period": y, "value": _r(x, 4)} for y, x in vals],
                        "base": None,
                    }
                )
        payload = _payload(
            var,
            "spf",
            "percent",
            "calendar_year_q4_on_q4",
            outs[oname],
            OUTTURN_NOTES[oname],
            vintages,
            files,
            summarise(vintages, outs[oname], "spf"),
        )
        _publish(
            out_dir / "vintages" / f"{var}_spf.json",
            payload,
            report,
            {"generated_at": now},
        )
        summary[f"{var}_spf"] = payload["latest_vintage"]
        del first
    # unemployment: annual averages for the survey year and the next three
    vintages = []
    for s in sheets["UNEMP"]:
        vals = [
            (y, x) for y, x in zip(years(s), s["annual"], strict=False) if x is not None
        ]
        if vals:
            vintages.append(
                {
                    "id": s["id"],
                    "label": s["label"],
                    "publisher": "Survey of Professional Forecasters",
                    "source": "spf",
                    "values": [{"period": y, "value": _r(x, 4)} for y, x in vals],
                    "base": None,
                }
            )
    payload = _payload(
        "unemployment",
        "spf",
        "percent",
        "calendar_year",
        outs["unemployment"],
        OUTTURN_NOTES["unemployment"],
        vintages,
        files,
        summarise(vintages, outs["unemployment"], "spf"),
    )
    _publish(
        out_dir / "vintages" / "unemployment_spf.json",
        payload,
        report,
        {"generated_at": now},
    )
    summary["unemployment_spf"] = payload["latest_vintage"]
    # real GDP: growth between annual-average levels (years after the survey
    # year), and an implied level path anchored on the last quarter the
    # forecasters knew (column 1), at today's BEA estimate of that quarter
    bea_q = {
        o["period"]: o["value"] / 1000
        for o in payloads["gdp_level"]["observations"]
        if o["value"] is not None
    }
    g = {o["period"]: o["value"] for o in outs["gdp_level"]}
    growth_v, level_v = [], []
    for s in sheets["RGDP"]:
        a = s["annual"]
        ys = years(s)
        vals = [
            (ys[k], (a[k] / a[k - 1] - 1) * 100)
            for k in range(1, 4)
            if a[k] is not None and a[k - 1] is not None
        ]
        if vals:
            growth_v.append(
                {
                    "id": s["id"],
                    "label": s["label"],
                    "publisher": "Survey of Professional Forecasters",
                    "source": "spf",
                    "values": [{"period": y, "value": _r(x, 4)} for y, x in vals],
                    "base": None,
                }
            )
        known_q = periods.add_quarters(f"{s['year']}-Q{s['quarter']}", -1)
        q1 = s["quarterly"][0]
        if q1 and known_q in bea_q:
            scale = bea_q[known_q] / q1
            lv = [
                {
                    "period": y,
                    "value": round(x * scale, 3),
                    "index": round(x * scale / g[INDEX_BASE] * 100, 3),
                }
                for y, x in zip(ys, a, strict=False)
                if x is not None
            ]
            if lv:
                level_v.append(
                    {
                        "id": s["id"],
                        "label": s["label"],
                        "publisher": "Survey of Professional Forecasters",
                        "source": "spf",
                        "anchor_year": known_q[:4],
                        "values": lv,
                    }
                )
    payload = _payload(
        "gdp",
        "spf",
        "percent",
        "calendar_year",
        outs["gdp"],
        OUTTURN_NOTES["gdp"],
        growth_v,
        files,
        summarise(growth_v, outs["gdp"], "spf"),
        {
            "method_note": "Growth between SPF's annual-average levels for the years after the survey year; SPF's median for the survey year itself is a level, and the previous year's level is not in the same row."
        },
    )
    _publish(
        out_dir / "vintages" / "gdp_spf.json", payload, report, {"generated_at": now}
    )
    summary["gdp_spf"] = payload["latest_vintage"]
    payload = _payload(
        "gdp_level",
        "spf",
        "usd_bn",
        "calendar_year",
        outs["gdp_level"],
        OUTTURN_NOTES["gdp_level"],
        level_v,
        files,
        dict(
            summarise(level_v, outs["gdp_level"], "spf", "index"),
            difference_unit="index points (2019 = 100)",
        ),
        {
            "unit_label": "$ billion, chained 2017 dollars",
            "index_unit": "index, 2019 = 100",
            "index_base": INDEX_BASE,
            "default_view": True,
            "growth_file": "gdp_spf.json",
            "method_note": "Implied level path: each survey's annual-average levels, scaled so that the last quarter the forecasters knew (the quarter before the survey) equals today's BEA estimate of that quarter. SPF levels are in the chained dollars of their time, so only their growth is used.",
        },
    )
    _publish(
        out_dir / "vintages" / "gdp_level_spf.json",
        payload,
        report,
        {"generated_at": now},
    )
    summary["gdp_level_spf"] = payload["latest_vintage"]
    return summary


def cpi_flat(fetcher) -> dict:
    """CPI-U annual averages (CUUR0000SA0, M13) and the seasonally adjusted
    monthly index (CUSR0000SA0) over their full history, from the BLS flat
    file."""
    data = bls.fetch_flat(fetcher, "cu", "1.AllItems", {"CUUR0000SA0", "CUSR0000SA0"})
    return {
        "annual": {y: v for y, v in data["CUUR0000SA0"][1].items() if v is not None},
        "sa_monthly": {
            o["period"]: o["value"]
            for o in data["CUSR0000SA0"][0]
            if o["value"] is not None
        },
    }


def cbo_latest(fetcher, out_dir: Path) -> dict | None:
    ids = cbo_econ.list_vintages(fetcher, _known_cbo(out_dir))
    if not ids:
        return None
    v = cbo_econ.fetch_vintage(fetcher, ids[-1])
    return {
        "calendar": v["values"],
        "label": v["label"],
        "file": v["file"],
        "id": v["id"],
    }


def build_vintages(
    fetcher, payloads: dict, out_dir: Path, now: str, today: date, report: Report
) -> dict:
    outs = outturns(payloads, cpi_flat(fetcher), today)
    summary = {}
    summary.update(build_cbo(fetcher, outs, out_dir, now, report))
    try:
        summary.update(build_spf(fetcher, payloads, outs, out_dir, now, report))
    except Exception as error:  # noqa: BLE001 - the toggle must not block the CBO default
        report.statuses["SPF forecasts"] = {
            "status": "failed",
            "error": f"{type(error).__name__}: {error}",
        }
    return {k: v for k, v in summary.items() if k.removesuffix("_spf") in PUBLISHED}
