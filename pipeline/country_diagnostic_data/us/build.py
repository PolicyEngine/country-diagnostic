"""Build public/data/us from fetched observations (PLAN-US.md sections 4-7).

The outputs have the UK files' shapes so the page can reuse its components:
``series/<id>.json``, ``heatmap/<tab>.json``, ``dials.json``,
``vintages/<variable>.json`` (CBO, the default) and
``vintages/<variable>_spf.json`` (the Survey of Professional Forecasters
toggle), ``calendar.json``, ``manifest.json`` and the all-data downloads.
Shared logic (baseline, transforms, heat-map rows, change-only writes) is
imported from the UK build.
"""

from __future__ import annotations

import json
from collections import Counter
from datetime import date, datetime, timezone
from pathlib import Path

import yaml

from .. import baseline as bl
from .. import decisions, display, periods, transforms
from ..build import (
    NOT_DATA,
    Report,
    _r,
    _slug,
    content_hash,
    data_through,
    heat_row,
    is_acknowledged,
    needs_review,
    read_json,
    series_payload,
    soft_flags,
    staleness,
    typical_change,
    write_if_changed,
)
from ..fetch import Fetched
from . import gdpnow
from .paths import REPO_ROOT, US_ACKNOWLEDGED_FLAGS_FILE, US_DATA
from .registry import USRegistry, in_downloads

HARD_BOUNDS_FROM = "2010"
SHUTDOWN_MONTH = "2025-10"
SHUTDOWN_NOTE = (
    "No October 2025 figure (federal shutdown): BLS did not collect it, so the "
    "12-month change for October 2026 cannot be computed."
)
SAHM_NOTE = (
    "October 2025 has no unemployment rate (federal shutdown), so the 3-month "
    "averages that include it use the two months available."
)
MERGE_KINDS = {"bls"}  # sources fetched in a window and appended to history


def merge_history(previous: list[dict], fetched: list[dict]) -> list[dict]:
    """Committed observations updated with a fetched window (the fetched
    value wins for any period in both)."""
    by = {o["period"]: dict(o) for o in previous}
    for o in fetched:
        by[o["period"]] = dict(o)
    return [by[p] for p in sorted(by, key=periods.sort_key)]


def _derived(raw: dict, meta: dict, fetched: dict, registry: USRegistry) -> None:
    ids = {s.id for s in registry.series}

    def status(*deps):
        return (
            "ok"
            if all(meta.get(d, {}).get("status") == "ok" for d in deps)
            else "failed"
        )

    if "v_u" in ids and "openings" in raw and "unemp_level" in raw:
        raw["v_u"] = transforms.match_ratio(raw["openings"], raw["unemp_level"])
        meta["v_u"] = {
            "status": status("openings", "unemp_level"),
            "error": None,
            "file": None,
        }
    nominal = fetched.get("_fed:RIFLGFCY05_N.M")
    tips = fetched.get("_fed:RIFLGFCY05_XII_N.M")
    if "breakeven_5y" in ids and nominal and tips:
        t = {o["period"]: o["value"] for o in tips.observations}
        raw["breakeven_5y"] = [
            {
                "period": o["period"],
                "value": round(o["value"] - t[o["period"]], 4),
                "label": None,
            }
            for o in nominal.observations
            if o["period"] in t
        ]
        meta["breakeven_5y"] = {"status": "ok", "error": None, "file": None}

    def pair(a: str, b: str, fn, sid: str) -> None:
        """A derived series from two raw series matched by period."""
        if sid not in ids or a not in raw or b not in raw:
            return
        right = {o["period"]: o["value"] for o in raw[b] if o["value"] is not None}
        raw[sid] = [
            {
                "period": o["period"],
                "value": round(fn(o["value"], right[o["period"]]), 4),
                "label": None,
            }
            for o in raw[a]
            if o["value"] is not None and o["period"] in right
        ]
        meta[sid] = {
            "status": status(a, b) if a in meta and b in meta else "ok",
            "error": None,
            "file": None,
        }

    pair("tsy_10y", "real_10y", lambda n, r: n - r, "breakeven_10y")
    # 5-year, 5-year forward breakeven from the 5- and 10-year breakevens
    pair(
        "breakeven_10y",
        "breakeven_5y",
        lambda b10, b5: (
            (((1 + b10 / 100) ** 10 / (1 + b5 / 100) ** 5) ** 0.2 - 1) * 100
        ),
        "fwd_5y5y",
    )
    pair("tsy_10y", "tsy_2y", lambda a, b: a - b, "curve_2s10s")
    pair("tsy_10y", "tsy_3m", lambda a, b: a - b, "curve_3m10y")
    if "sahm" in ids and "unemp_rate" in raw:
        raw["sahm"] = sahm(raw["unemp_rate"])
        meta["sahm"] = {
            "status": status("unemp_rate"),
            "error": None,
            "file": None,
            "notes": [SAHM_NOTE],
        }
    if "min_wage_real" in ids and "cpi" in raw:
        s = next(s for s in registry.series if s.id == "min_wage_real")
        nominal_wage = float(s.extra["nominal"])
        cpi = [o for o in raw["cpi"] if o["value"] is not None]
        if cpi:
            latest = cpi[-1]
            since = s.extra["nominal_since"][:7]
            raw["min_wage_real"] = [
                {
                    "period": o["period"],
                    "value": round(nominal_wage * latest["value"] / o["value"], 4),
                    "label": None,
                }
                for o in cpi
                if o["period"] >= since
            ]
            meta["min_wage_real"] = {
                "status": status("cpi"),
                "error": None,
                "file": None,
                "notes": [f"In {periods.describe_month(latest['period'])} prices."],
            }
    _public_finances(raw, meta, ids, status)


# Public finances: {derived id: (input, rolling 12-month sum?)}; the ratios are
# shares of 12-month nominal GDP (treasury.gdp_12m: the mean of four
# quarterly values at annual rates, not their sum)
PF_RATIOS = {
    "deficit_12m_pct_gdp": ("mts_deficit", True),
    "receipts_12m_pct_gdp": ("mts_receipts", True),
    "interest_12m_pct_gdp": ("mts_net_interest", True),
    "debt_pct_gdp": ("debt_public", False),
}


def _held_gdp_note(first_held: str, ngdp: list[dict]) -> str:
    q = max(o["period"] for o in ngdp if o["value"] is not None)
    last = f"{q[:4]} Q{q[-1]}"
    return (
        f"Nominal GDP is published to {last}; from "
        f"{periods.describe_month(first_held)} the ratio uses the latest 12-month "
        f"GDP (the mean of the four quarters to {last})."
    )


def _public_finances(raw: dict, meta: dict, ids: set, status) -> None:
    from . import treasury

    ngdp = raw.get("ngdp")
    for sid, (src, rolling) in PF_RATIOS.items():
        if sid not in ids or src not in raw or not ngdp:
            continue
        flow = treasury.rolling_sum(raw[src]) if rolling else raw[src]
        raw[sid], held = treasury.pct_of_gdp(flow, ngdp)
        meta[sid] = {
            "status": status(src, "ngdp"),
            "error": None,
            "file": None,
            "notes": [_held_gdp_note(held, ngdp)] if held else [],
        }
    if "customs_12m" in ids and "mts_customs" in raw:
        raw["customs_12m"] = treasury.rolling_sum(raw["mts_customs"])
        meta["customs_12m"] = {
            "status": status("mts_customs"),
            "error": None,
            "file": None,
        }


def sahm(unemp: list[dict]) -> list[dict]:
    """The Sahm rule indicator from today's unemployment rates: the 3-month
    average less its lowest value over the previous 12 months. A 3-month
    window with a missing month (October 2025: no survey) averages the months
    it has."""
    rate = {o["period"]: o["value"] for o in unemp if o["value"] is not None}
    if not rate:
        return []
    first, last = min(rate), max(rate)
    months = []
    m = first
    while m <= last:
        months.append(m)
        m = periods.add_months(m, 1)
    ma = {}
    for m in months:
        vals = [
            rate[k] for k in (periods.add_months(m, -i) for i in range(3)) if k in rate
        ]
        if len(vals) >= 2:
            ma[m] = sum(vals) / len(vals)
    out = []
    for m in months:
        prior = [
            ma[k] for k in (periods.add_months(m, -i) for i in range(1, 13)) if k in ma
        ]
        if m in ma and len(prior) >= 11:
            out.append(
                {"period": m, "value": round(ma[m] - min(prior), 4), "label": None}
            )
    return out


def _gap_note(s, obs: list[dict]) -> str | None:
    if s.frequency != "M" or s.transform not in ("pct_change_12m", "change_12m"):
        return None
    have = {o["period"]: o["value"] for o in obs}
    if (
        have.get(SHUTDOWN_MONTH) is None
        and have.get("2025-09") is not None
        and have.get("2025-11") is not None
    ):
        return SHUTDOWN_NOTE
    return None


def _figures(payload: dict) -> list[tuple]:
    return [(o["period"], o["value"]) for o in payload["observations"]]


def build_series(
    registry: USRegistry,
    fetched: dict[str, Fetched],
    today: date,
    now: str,
    out_dir: Path,
    report: Report,
    releases: dict | None = None,
    fomc_days: list[str] | None = None,
) -> dict[str, dict]:
    releases = releases or {}
    previous = {
        s.id: read_json(out_dir / "series" / f"{s.id}.json") for s in registry.series
    }
    raw: dict[str, list[dict]] = {}
    meta: dict[str, dict] = {}
    for s in registry.series:
        if s.source["kind"] == "derived":
            continue
        f = fetched.get(s.id)
        prev = previous.get(s.id)
        if f is not None and f.status == "ok" and f.observations:
            obs = f.observations
            if s.source["kind"] in MERGE_KINDS and prev:
                obs = merge_history(prev["observations"], obs)
            raw[s.id] = obs
            meta[s.id] = {"status": "ok", "error": None, "file": None}
        elif prev is not None:
            raw[s.id] = [dict(o) for o in prev["observations"]]
            st = (
                f.status if f is not None and f.status == "skipped_no_key" else "failed"
            )
            meta[s.id] = {
                "status": st,
                "error": f.error if f else "not fetched this run",
                "file": None,
            }
        else:
            meta[s.id] = {
                "status": f.status
                if f is not None and f.status == "skipped_no_key"
                else "failed",
                "error": f.error if f else "not fetched",
                "file": None,
            }
    _derived(raw, meta, fetched, registry)
    # a derived series whose inputs did not come (the H.15 breakeven inputs are
    # not series of their own) keeps its committed values, like any other
    for s in registry.series:
        if s.id not in raw and s.source["kind"] == "derived" and previous.get(s.id):
            raw[s.id] = [dict(o) for o in previous[s.id]["observations"]]
            meta[s.id] = {
                "status": "failed",
                "error": "an input was not fetched this run",
                "file": None,
            }

    payloads = {}
    for s in registry.series:
        if s.id not in raw:
            m = meta.get(s.id, {})
            report.statuses[s.id] = {
                "status": m.get("status", "failed"),
                "error": m.get("error"),
            }
            continue
        obs = raw[s.id]
        if s.hard_bounds:
            lo, hi = s.hard_bounds
            bad = [
                o
                for o in obs
                if o["value"] is not None
                and o["period"] >= HARD_BOUNDS_FROM
                and not (lo <= o["value"] <= hi)
            ]
            if bad:
                report.errors.append(
                    f"{s.id}: {len(bad)} value(s) outside hard bounds [{lo}, {hi}], e.g. {bad[-1]['period']} = {bad[-1]['value']}"
                )
        notes = []
        gap = _gap_note(s, obs)
        if gap:
            notes.append(gap)
        notes.extend(meta[s.id].get("notes") or [])
        if s.extra.get("note"):
            notes.append(s.extra["note"])
        if s.source["kind"] == "pmms":
            notes.append(
                "Monthly average of Freddie Mac's weekly survey; completed months only."
            )
        m = meta[s.id]
        release = releases.get(s.id) or {"last_release": None, "next_release": None}
        through = data_through(obs, s.frequency)
        status, note = m["status"], m["error"]
        if status == "ok":
            status, note = staleness(s, through, release, previous.get(s.id), today)
        clean = [{k: o.get(k) for k in ("period", "value", "label")} for o in obs]
        payload = series_payload(
            s, clean, release, status, note, m["file"], None, notes
        )
        payload["country"] = "us"
        prev = previous.get(s.id)
        if prev:
            old = {o["period"]: o["value"] for o in prev["observations"]}
            new_periods = [
                o["period"]
                for o in obs
                if o["period"] not in old and o["value"] is not None
            ]
            if new_periods:
                report.new_observations[s.id] = new_periods
            typical = typical_change(list(old.values()))
            for o in obs:
                a = old.get(o["period"])
                b = o["value"]
                if (
                    a is None
                    or b is None
                    or not through
                    or not periods.MONTHLY.match(o["period"])
                ):
                    continue
                if (
                    not periods.MONTHLY.match(through)
                    or periods.months_between(o["period"], through) <= 3
                ):
                    continue
                if needs_review(a, b, s.unit, typical):
                    report.flags.append(
                        {
                            "series": s.id,
                            "kind": "revision",
                            "period": o["period"],
                            "detail": f"{a} -> {b}",
                        }
                    )
        if s.source["kind"] == "nyfed_effr":
            f = fetched.get(s.id)
            fresh = f is not None and f.status == "ok" and f.extra.get("points")
            payload["decisions"] = decisions.merge(
                (prev or {}).get("decisions"),
                decisions.outcomes(f.extra["points"], fomc_days or [], same_day=False)
                if fresh
                else None,
            )
        path = out_dir / "series" / f"{s.id}.json"
        # fetched_at: when the observations last changed, which is how the
        # calendar tells that a release is in the dashboard. A fetch that
        # failed, or a new next-release date, leaves it alone.
        same = prev and _figures(prev) == _figures(payload)
        write_if_changed(
            path, payload, report, {"fetched_at": prev["fetched_at"] if same else now}
        )
        payloads[s.id] = read_json(path)
        report.statuses[s.id] = {
            "status": status,
            "error": note,
            "data_through": through,
            "release": release,
        }
    return payloads


def build_heatmaps(
    registry: USRegistry, payloads: dict, out_dir: Path, now: str, report: Report
) -> dict:
    summary = {}
    for tab in registry.heatmap_tabs:
        order = registry.groups[tab]
        rows_by_group: dict[str, list] = {g: [] for g in order}
        for s in registry.series:
            if s.tab == tab and s.heatmap and s.id in payloads:
                row = heat_row(s, payloads[s.id])
                # 1 headline, 2 supporting, 3 detail: lets the page sort or trim
                row["importance"] = int(s.extra.get("importance", 1))
                if SHUTDOWN_NOTE in payloads[s.id].get("notes", []):
                    row["flags"].append(SHUTDOWN_NOTE)
                if payloads[s.id]["status"] == "skipped_no_key":
                    row["flags"].append(
                        f"Not updated: {s.extra.get('requires_key')} is not set"
                    )
                rows_by_group.setdefault(s.group, []).append(row)
        all_rows = [r for rows in rows_by_group.values() for r in rows]
        # the grid ends at the latest month of the headline (unfolded) groups,
        # so an early survey in a folded group (the Philadelphia Fed's, the
        # Cleveland Fed's model) does not leave every headline row's last
        # cell empty; such a row's newest value stays in its ``latest``
        folded = set((registry.folded_groups or {}).get(tab, []))
        headline = [
            r for g, rows in rows_by_group.items() if g not in folded for r in rows
        ]
        cols = [
            r["latest"]["column"]
            for r in (headline or all_rows)
            if r["latest"] and r["latest"]["column"]
        ]
        last = max(cols) if cols else None
        columns = (
            [periods.add_months(last, -k) for k in range(11, -1, -1)] if last else []
        )
        for r in all_rows:
            by_col = {}
            for o in r["_tr"]:
                c = periods.to_grid_month(o["period"], r["period_convention"])
                if c:
                    by_col[c] = o
            base = r["baselines"][bl.DEFAULT_WINDOW]
            r["cells"] = [
                {
                    "period": c,
                    "source_period": by_col[c]["period"] if c in by_col else None,
                    "label": r["_labels"].get(by_col[c]["period"])
                    if c in by_col
                    else None,
                    "value": by_col[c]["value"] if c in by_col else None,
                    "z": bl.zscore(by_col[c]["value"], base) if c in by_col else None,
                }
                for c in columns
            ]
            soft_flags(r, report)
        groups, omitted = [], []
        for g in order + [g for g in rows_by_group if g not in order]:
            rows = rows_by_group.get(g, [])
            for r in rows:
                r.pop("_tr", None)
                r.pop("_labels", None)
            if rows:
                groups.append(
                    {
                        "id": _slug(g),
                        "label": g,
                        "folded": g in (registry.folded_groups or {}).get(tab, []),
                        "rows": rows,
                    }
                )
            else:
                omitted.append(
                    {
                        "id": _slug(g),
                        "label": g,
                        "reason": "No series with a confirmed machine-readable source in version 1",
                    }
                )
        waiting = [
            {
                "series": s.id,
                "label": s.label,
                "short_label": s.short_label,
                "group": s.group,
                "reason": f"Not yet available: needs the free {s.extra['requires_key']} (no request is made without it)",
            }
            for s in registry.series
            if s.tab == tab
            and s.heatmap
            and s.id not in payloads
            and s.extra.get("requires_key")
        ]
        names = Counter(
            r["data_through_label"] for r in all_rows if r["data_through_label"]
        )
        mode = Counter(r["data_through"] for r in all_rows if r["data_through"])
        payload = {
            "tab": tab,
            "label": registry.tab_labels[tab],
            "baseline": {
                "start": bl.WINDOWS[bl.DEFAULT_WINDOW][0],
                "end": bl.WINDOWS[bl.DEFAULT_WINDOW][1],
                "window": bl.DEFAULT_WINDOW,
                "sd_ddof": 1,
                "min_observations": bl.MIN_OBS,
                "clamp": bl.CLAMP,
            },
            "baseline_windows": {
                w: {"start": a, "end": b} for w, (a, b) in bl.WINDOWS.items()
            },
            "columns": columns,
            "groups": groups,
            "omitted_groups": omitted,
            "not_yet_available": waiting,
            "data_through": names.most_common(1)[0][0] if names else None,
            "data_through_period": mode.most_common(1)[0][0] if mode else None,
        }
        write_if_changed(
            out_dir / "heatmap" / f"{tab}.json", payload, report, {"generated_at": now}
        )
        summary[tab] = {
            "data_through": payload["data_through"],
            "data_through_period": payload["data_through_period"],
        }
    return summary


# --- dials ---------------------------------------------------------------------------

DIAL_SPECS = {
    "prices": {
        "title": "Prices",
        "scale": [0, 10],
        "subtitle": "Personal consumption expenditures price index (needle) and CPI-U (marker), change on a year earlier",
        "target": 2.0,
        "target_label": "2% goal (PCE)",
        "target_source": "Federal Open Market Committee, Statement on Longer-Run Goals: 2% inflation, measured by the PCE price index",
        "zero": False,
        "secondary": "cpi",
        "cbo": [
            (
                "pce_price_index_pct_change",
                "CBO projection for {year} (PCE prices, calendar-year average)",
            )
        ],
    },
    "jobs": {
        "title": "Jobs",
        "scale": [2, 10],
        "subtitle": "Current Population Survey, seasonally adjusted; no official target",
        "target": None,
        "zero": False,
        "secondary": None,
        "cbo": [
            ("unemployment_rate", "CBO projection for {year} (calendar-year average)"),
            (
                "noncyclical_rate_of_unemployment",
                "CBO noncyclical rate of unemployment, {year}",
            ),
        ],
    },
    "pay": {
        "title": "Pay",
        "scale": [-4, 6],
        "subtitle": "Average hourly earnings, all private employees, deflated by CPI-U",
        "target": None,
        "zero": True,
        "secondary": None,
        "cbo": [],
    },
    "growth": {
        "title": "Growth",
        "scale": [-4, 8],
        "subtitle": "Gross domestic product, quarter on previous quarter at an annual rate",
        "target": None,
        "zero": True,
        "secondary": None,
        "cbo": [
            ("real_gdp_pct_change", "CBO projection for {year} (calendar-year growth)"),
            ("real_potential_gdp_pct_change", "CBO real potential GDP growth, {year}"),
        ],
    },
}


def _reading(s, p: dict) -> list[dict]:
    """The dial's readings: the 12-month change for index and level series,
    the published value for rates."""
    if s.transform == "level":
        return [
            {"period": o["period"], "value": o["value"], "label": o.get("label")}
            for o in p["observations"]
            if o["value"] is not None
        ]
    labels = {o["period"]: o.get("label") for o in p["observations"]}
    return [
        {"period": o["period"], "value": o["value"], "label": labels.get(o["period"])}
        for o in p["transformed"]
    ]


def _without_nowcast(dials: list[dict]) -> list[dict]:
    """The dials less GDPNow's mark and the sentence that names the marks."""
    return [
        dict(
            d,
            references=[r for r in d["references"] if r["kind"] != gdpnow.KIND],
            how_it_works={
                k: v for k, v in d["how_it_works"].items() if k != "references"
            },
        )
        for d in dials
    ]


def build_dials(
    registry: USRegistry,
    payloads: dict,
    cbo: dict | None,
    out_dir: Path,
    now: str,
    report: Report,
    nowcast: dict | None = None,
    calendar: dict | None = None,
) -> None:
    dials = []
    held = {
        d["id"]: d for d in (read_json(out_dir / "dials.json") or {}).get("dials", [])
    }
    for s in registry.series:
        if not s.dial or s.id not in payloads:
            continue
        spec = DIAL_SPECS[s.dial]
        p = payloads[s.id]
        obs = _reading(s, p)
        if not obs:
            continue
        unit = "percent"
        last, prev = obs[-1], (obs[-2] if len(obs) > 1 else None)
        name = display.period_name(last["period"], s.period_convention, s.frequency)
        prev_name = (
            display.period_name(prev["period"], s.period_convention, s.frequency)
            if prev
            else None
        )
        text, direction = display.change_text(
            last["value"], prev["value"] if prev else None, prev_name, unit, 1
        )
        base = bl.stats(
            p["transformed"],
            s.frequency,
            bl.DEFAULT_WINDOW,
            s.sd_floor,
            s.period_convention,
        )
        refs = []
        if spec["target"] is not None:
            refs.append(
                {
                    "kind": "target",
                    "value": spec["target"],
                    "label": spec["target_label"],
                    "source": spec["target_source"],
                }
            )
        if base["mean"] is not None and base["sd"] is not None:
            refs.append(
                {
                    "kind": "baseline_band",
                    "value": base["mean"],
                    "low": _r(base["mean"] - base["sd"]),
                    "high": _r(base["mean"] + base["sd"]),
                    "label": "2016-19 average ± 1 standard deviation",
                    "source": f"PolicyEngine from {p['source']['publisher']} {p['source']['series_id']}",
                }
            )
        if spec["zero"]:
            refs.append(
                {"kind": "zero_line", "value": 0.0, "label": "Zero", "source": None}
            )
        year = last["period"][:4]
        if cbo:
            for var, label in spec["cbo"]:
                v = (cbo["calendar"].get(var) or {}).get(year)
                if v is not None:
                    refs.append(
                        {
                            "kind": "cbo_projection",
                            "value": _r(v, 2),
                            "period": year,
                            "label": label.format(year=year),
                            "source": f"CBO, {cbo['label']} economic projections (US-CBO/cbo-data {cbo['file']})",
                        }
                    )
        else:  # CBO's file could not be read: keep the projections shown
            refs += [
                r
                for r in (held.get(s.dial) or {}).get("references", [])
                if r["kind"] == "cbo_projection" and r["period"] == year
            ]
        if s.dial == "growth":
            shown = (held.get(s.dial) or {}).get("references", [])
            try:
                mark = gdpnow.reference(
                    nowcast,
                    next((r for r in shown if r["kind"] == gdpnow.KIND), None),
                    last["period"],
                    calendar,
                    datetime.fromisoformat(now.replace("Z", "+00:00")),
                )
            except (KeyError, TypeError, ValueError) as error:
                # one mark is never worth holding the update back for
                print(f"NOTE GDPNow mark left out: {type(error).__name__}: {error}")
                mark = None
            refs += [mark] if mark else []
        secondary = None
        if spec["secondary"] and spec["secondary"] in payloads:
            s2 = registry.get(spec["secondary"])
            p2 = payloads[s2.id]
            r2 = _reading(s2, p2)
            if r2:
                l2 = r2[-1]
                secondary = {
                    "series": s2.id,
                    "label": "CPI-U",
                    "value": _r(l2["value"], 4),
                    "period": l2["period"],
                    "period_name": display.period_name(
                        l2["period"], s2.period_convention, s2.frequency
                    ),
                    "source": f"{p2['source']['publisher']} {p2['source']['series_id']}, change on a year earlier",
                }
        spark = [{"period": o["period"], "value": _r(o["value"], 4)} for o in obs[-24:]]
        definition = (
            f"{s.label}. {p['source']['publisher']}, series {p['source']['series_id']} ({p['source']['dataset']})."
            + (
                ""
                if s.transform == "level"
                else " The dial shows the change on the same month a year earlier."
            )
        )
        dial = {
            "id": s.dial,
            "title": spec["title"],
            "series": s.id,
            "label": s.label,
            "good": s.good,
            "subtitle": spec["subtitle"],
            "unit": unit,
            "decimals": 1,
            "value": _r(last["value"], 4),
            "period": last["period"],
            "period_label": last.get("label"),
            "period_name": name,
            "data_through": p["data_through"],
            "data_through_label": p.get("data_through_label"),
            "previous": {
                "value": _r(prev["value"], 4),
                "period": prev["period"],
                "period_name": prev_name,
            }
            if prev
            else None,
            "change": {
                "direction": direction,
                "amount": _r(last["value"] - prev["value"], 3) if prev else None,
                "flat_threshold": 0.15,
            },
            "change_text": text,
            "scale": {"min": spec["scale"][0], "max": spec["scale"][1]},
            "out_of_scale": "above"
            if last["value"] > spec["scale"][1]
            else ("below" if last["value"] < spec["scale"][0] else None),
            "references": refs,
            "sparkline": spark,
            "status": p["status"],
            "how_it_works": {
                "definition": definition,
                "references": " ".join(
                    r["label"] + "." for r in refs if r["kind"] != "zero_line"
                ),
                "source": p["source"].get("url"),
            },
        }
        if secondary:
            dial["secondary"] = secondary
            dial["how_it_works"]["secondary"] = (
                "PCE is the measure the Federal Reserve targets. CPI-U is better known, comes out about two weeks "
                "earlier, is not revised and drives Social Security, tax brackets and TIPS. In 2016-19 CPI-U inflation "
                "averaged 1.91% and PCE inflation 1.56%, so CPI-U tends to run a little above PCE."
            )
            dial["text_alternative"] = (
                f"PCE inflation {last['value']:.1f}% in {name}, 2% goal; CPI-U inflation "
                f"{secondary['value']:.1f}% in {secondary['period_name']}."
            )
        dials.append(dial)
    order = ["prices", "jobs", "pay", "growth"]
    dials.sort(key=lambda d: order.index(d["id"]))
    path = out_dir / "dials.json"
    before = (read_json(path) or {}).get("dials", [])
    if write_if_changed(path, {"dials": dials}, report, {"generated_at": now}):
        # GDPNow moves six or seven times a month. On its own it is saved but
        # does not move the page's "data updated" day.
        if _without_nowcast(before) == _without_nowcast(dials):
            report.changed.remove(str(path.relative_to(REPO_ROOT)))


# --- manifest and downloads -------------------------------------------------------------


def load_acknowledged() -> list[dict]:
    if not US_ACKNOWLEDGED_FLAGS_FILE.exists():
        return []
    return yaml.safe_load(US_ACKNOWLEDGED_FLAGS_FILE.read_text()) or []


def policyengine_versions() -> dict:
    import tomllib

    out = {"version": None, "policyengine_us": None}
    lock = REPO_ROOT / "uv.lock"
    if lock.exists():
        for p in tomllib.loads(lock.read_text()).get("package", []):
            if p["name"] == "policyengine":
                out["version"] = p["version"]
            if p["name"] == "policyengine-us":
                out["policyengine_us"] = p["version"]
    return out


# The manifest's block written by the public-finances build, which this
# module never changes and leaves out of its content hash
PUBLIC_FINANCES = "public_finances"


def manifest_hash(payload: dict) -> str:
    """The manifest's content hash, leaving out the public-finances block (and
    the stamps), so either build can rerun without changing the other's."""
    return content_hash(
        {
            k: v
            for k, v in payload.items()
            if k not in (PUBLIC_FINANCES, "content_hash", "updated", "checked")
        }
    )


def build_manifest(
    registry: USRegistry,
    payloads: dict,
    heat: dict,
    vintages: dict,
    out_dir: Path,
    now: str,
    report: Report,
    calendar: dict | None,
    checked: bool,
) -> bool:
    from .calendar import latest_and_next

    ack = load_acknowledged()

    sources = []
    for s in registry.series:
        p = payloads.get(s.id)
        st = report.statuses.get(s.id, {})
        sources.append(
            {
                "id": s.id,
                "label": s.label,
                "publisher": s.source.get("publisher"),
                "last_release": ((p or {}).get("release") or {}).get("last_release"),
                "next_release": ((p or {}).get("release") or {}).get("next_release"),
                "data_through": (p or {}).get("data_through"),
                "status": st.get("status") or (p or {}).get("status") or "failed",
                "error": st.get("error"),
                "in_downloads": in_downloads(s),
            }
        )
    previous = read_json(out_dir / "manifest.json") or {}
    data_changed = [c for c in report.changed if not c.endswith(NOT_DATA)]
    payload = {
        "product": "US economy tracker",
        "country": "us",
        "data_through": {t: v["data_through"] for t, v in heat.items()},
        "data_through_period": {t: v["data_through_period"] for t, v in heat.items()},
        "baseline": {
            "default": bl.DEFAULT_WINDOW,
            "windows": {w: {"start": a, "end": b} for w, (a, b) in bl.WINDOWS.items()},
            "sd_ddof": 1,
            "min_observations": bl.MIN_OBS,
            "clamp": bl.CLAMP,
        },
        "policyengine": policyengine_versions(),
        "sources": sources,
        "flags": [dict(f, acknowledged=is_acknowledged(f, ack)) for f in report.flags],
        "vintages": vintages,
        "households": {
            "status": (read_json(out_dir / "households.json") or {}).get(
                "status", "missing"
            )
        },
        "frozen_thresholds": {
            "status": _file_status(out_dir / "frozen_thresholds.json")
        },
        "files": {"excel": "all-data.xlsx", "csv": "all-data.csv.zip"},
        "excluded": registry.excluded,
        "timezone": "America/New_York",
    }
    latest_release, next_release = latest_and_next(calendar)
    payload["latest_release"] = latest_release
    payload["next_release"] = next_release
    same = previous.get("content_hash") == manifest_hash(payload)
    if not data_changed and same and not checked:
        return False
    stamp = {
        "updated": now
        if data_changed or not previous
        else previous.get("updated", now),
        "checked": now if checked else previous.get("checked", now),
    }
    payload["content_hash"] = manifest_hash(payload)
    payload.update(stamp)
    # The public-finances build (country-diagnostic-data build --country us)
    # owns this block; carry it over as it is
    if "public_finances" in previous:
        payload[PUBLIC_FINANCES] = previous[PUBLIC_FINANCES]
    out_dir.mkdir(parents=True, exist_ok=True)
    (out_dir / "manifest.json").write_text(
        json.dumps(payload, indent=1, ensure_ascii=False) + "\n"
    )
    report.changed.append(str((out_dir / "manifest.json").relative_to(REPO_ROOT)))
    return True


def refresh_manifest_status(out_dir: Path = US_DATA) -> None:
    """Update the households and frozen-thresholds status in the manifest
    (those files are written by ``us-households``)."""
    path = out_dir / "manifest.json"
    manifest = read_json(path)
    if manifest is None:
        return
    for key, name in (
        ("households", "households.json"),
        ("frozen_thresholds", "frozen_thresholds.json"),
    ):
        status = (read_json(out_dir / name) or {}).get("status", "missing")
        if key == "frozen_thresholds":
            status = _file_status(out_dir / name)
        manifest[key] = {"status": status}
    stamp = {
        k: manifest.pop(k)
        for k in ("updated", "checked", PUBLIC_FINANCES)
        if k in manifest
    }
    manifest.pop("content_hash", None)
    manifest["content_hash"] = manifest_hash(manifest)
    manifest.update(stamp)
    path.write_text(json.dumps(manifest, indent=1, ensure_ascii=False) + "\n")


def _file_status(path: Path) -> str:
    """The manifest's word for a households-tab file: ready, pending or missing."""
    status = (read_json(path) or {}).get("status", "missing")
    return "ready" if status == "ok" else status


def build_all(
    registry: USRegistry,
    fetched: dict[str, Fetched],
    today: date,
    fetcher=None,
    out_dir: Path = US_DATA,
    calendar: dict | None = None,
    now: str | None = None,
    checked: bool = False,
    notes: list[str] | None = None,
) -> Report:
    from . import export, vintages
    from .calendar import assign_status, series_releases

    now = now or datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    report = Report()
    report.notes.extend(notes or [])
    out_dir.mkdir(parents=True, exist_ok=True)
    moment = datetime.fromisoformat(now.replace("Z", "+00:00"))
    releases = series_releases(calendar, today, moment) if calendar else {}
    fomc_days = [
        r["date"]
        for r in (calendar or {}).get("releases") or []
        if r["publisher"] == "Federal Reserve"
    ]
    payloads = build_series(
        registry, fetched, today, now, out_dir, report, releases, fomc_days
    )
    heat = build_heatmaps(registry, payloads, out_dir, now, report)
    # A forecast source that fails keeps its committed files and is reported
    # as not updated; it does not stop the rest of the run
    cbo, vint = None, (read_json(out_dir / "manifest.json") or {}).get("vintages") or {}
    if fetcher is not None:
        try:
            cbo = vintages.cbo_latest(fetcher, out_dir)
        except Exception as error:  # noqa: BLE001
            report.statuses["CBO economic projections"] = {
                "status": "failed",
                "error": f"{type(error).__name__}: {error}",
            }
        try:
            vint = vint | vintages.build_vintages(
                fetcher, payloads, out_dir, now, today, report
            )
        except Exception as error:  # noqa: BLE001
            report.statuses["forecast vintages"] = {
                "status": "failed",
                "error": f"{type(error).__name__}: {error}",
            }
    # GDPNow is one tick on the Growth dial: without it the tick already shown
    # stays only while it is current (gdpnow.reference)
    nowcast = None
    if fetcher is not None:
        try:
            nowcast = gdpnow.fetch(fetcher, moment)
        except Exception as error:  # noqa: BLE001
            report.statuses["Atlanta Fed GDPNow"] = {
                "status": "failed",
                "error": f"{type(error).__name__}: {error}",
            }
    build_dials(
        registry, payloads, cbo, out_dir, now, report, nowcast,
        calendar if calendar is not None else read_json(out_dir / "calendar.json"),
    )  # fmt: skip
    if calendar is not None:
        assign_status(
            calendar,
            payloads,
            moment,
            read_json(out_dir / "calendar.json"),
        )
        write_if_changed(
            out_dir / "calendar.json", calendar, report, {"generated_at": now}
        )
    if [c for c in report.changed if not c.endswith(NOT_DATA)] or not (
        out_dir / "all-data.xlsx"
    ).exists():
        export.write_all_data(registry, payloads, out_dir, report)
    build_manifest(
        registry,
        payloads,
        heat,
        vint,
        out_dir,
        now,
        report,
        calendar if calendar is not None else read_json(out_dir / "calendar.json"),
        checked,
    )
    return report
