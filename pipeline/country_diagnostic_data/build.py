"""Build public/data from fetched observations.

A file is rewritten only when its content changes (``content_hash`` leaves
out ``fetched_at``), so a run that finds nothing new changes nothing and
opens no pull request. ``manifest.json`` and the all-data downloads are
rewritten only when some other data file changed.
"""

from __future__ import annotations

import hashlib
import json
import math
import re
import statistics
import tomllib
from collections import Counter
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

import yaml

from . import baseline as bl
from . import decisions, display, periods, transforms
from .fetch import GDP_FIRST_RELEASE, Fetched
from .paths import ACKNOWLEDGED_FLAGS_FILE, OBR_INPUTS, PUBLIC_DATA, REPO_ROOT
from .registry import GROUPS, TAB_LABELS, TABS, Registry, Series
from .sources import obr, ons_realtime

# Left out of content hashes. calendar.json's "from"/"to" move every day; the
# page filters releases by today's date itself.
VOLATILE = {
    "fetched_at",
    "content_hash",
    "updated",
    "checked",
    "generated_at",
    "from",
    "to",
    "as_of",
    "as_of_label",
}
NOT_DATA = ("manifest.json", "calendar.json")
HARD_BOUNDS_FROM = "2010"
STALE_DAYS = {"M": 100, "Q": 200, "A": 400, "F": 400}
DMP_NOTE = (
    "Decision Maker Panel data are 'freely available ... cited appropriately', "
    "not the OGL; they are left out of the all-data downloads until PolicyEngine "
    "decides on redistribution (PLAN.md open question)."
)


@dataclass
class Report:
    errors: list[str] = field(default_factory=list)
    flags: list[dict] = field(default_factory=list)
    changed: list[str] = field(default_factory=list)
    statuses: dict[str, dict] = field(default_factory=dict)
    new_observations: dict[str, list[str]] = field(default_factory=dict)
    notes: list[str] = field(default_factory=list)


# --- file writing -----------------------------------------------------------


def canonical(payload) -> str:
    def strip(x):
        if isinstance(x, dict):
            return {k: strip(v) for k, v in x.items() if k not in VOLATILE}
        if isinstance(x, list):
            return [strip(v) for v in x]
        return x

    return json.dumps(
        strip(payload), sort_keys=True, separators=(",", ":"), ensure_ascii=False
    )


def content_hash(payload) -> str:
    return "sha256:" + hashlib.sha256(canonical(payload).encode()).hexdigest()


def read_json(path: Path):
    return json.loads(path.read_text()) if path.exists() else None


def write_if_changed(
    path: Path, payload: dict, report: Report, stamp: dict | None = None
) -> bool:
    """Write ``payload`` (plus ``stamp`` fields) unless the file already holds
    the same content. Returns True if written."""
    payload = dict(payload)
    payload["content_hash"] = content_hash(payload)
    old = read_json(path)
    if old is not None and old.get("content_hash") == payload["content_hash"]:
        return False
    if stamp:
        payload.update(stamp)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload, indent=1, ensure_ascii=False) + "\n")
    report.changed.append(str(path.relative_to(REPO_ROOT)))
    return True


def write_quiet(path: Path, payload: dict, prev: dict | None, report: Report) -> None:
    """A file whose data are unchanged but whose dates moved (Bank Rate's
    latest day): rewrite it with the same content hash and ``fetched_at``,
    which the refresh treats as a check, not a data change."""
    if not prev or prev.get("content_hash") != content_hash(payload):
        return
    new = dict(payload, content_hash=prev["content_hash"])
    new["fetched_at"] = prev.get("fetched_at")
    if new == prev:
        return
    path.write_text(json.dumps(new, indent=1, ensure_ascii=False) + "\n")
    report.changed.append(str(path.relative_to(REPO_ROOT)))


def _r(x: float | None, nd: int = 4):
    if x is None or (isinstance(x, float) and not math.isfinite(x)):
        return None
    return round(x, nd)


# --- helpers ------------------------------------------------------------------


def data_through(obs: list[dict], frequency: str) -> str | None:
    vals = [o for o in obs if o.get("value") is not None]
    return vals[-1]["period"] if vals else None


def add_working_days(d: date, n: int) -> date:
    while n > 0:
        d += timedelta(days=1)
        if d.weekday() < 5:
            n -= 1
    return d


def typical_change(values: list[float | None]) -> float:
    """The median size of a series' move from one period to the next."""
    known = [v for v in values if v is not None]
    moves = [abs(b - a) for a, b in zip(known, known[1:], strict=False)]
    return statistics.median(moves) if moves else 0.0


def needs_review(old: float, new: float, unit: str, typical: float) -> bool:
    """Whether a revision to an older period stops the refresh until a person
    has checked it: it must be large for its unit (over 0.3 points, or over 1%)
    and larger than the series' usual move between periods. Statistics offices
    revise monthly borrowing and activity indexes at every release, and 1% of
    a value near zero is nothing; a wrong unit or a wrong series passes both."""
    size = abs(new - old)
    large = size > 0.3 if unit == "percent" else old != 0 and abs(new / old - 1) > 0.01
    return large and size > typical


def is_acknowledged(flag: dict, entries: list[dict]) -> bool:
    """An entry covers a flag of the same series, kind and period and, where
    the entry gives a ``detail`` ("old -> new"), only that very change."""
    return any(
        all(e.get(k) == flag.get(k) for k in ("series", "kind", "period"))
        and e.get("detail") in (None, flag.get("detail"))
        for e in entries
    )


def staleness(
    s: Series, through: str | None, release: dict, previous: dict | None, today: date
) -> tuple[str, str | None]:
    if through is None:
        return "failed", "no observations"
    grid = (
        periods.to_grid_month(through, s.period_convention)
        if s.frequency in ("M", "Q")
        else None
    )
    end = periods.period_end_date(grid or through, "F" if s.frequency == "F" else None)
    limit = (
        STALE_DAYS[s.release_frequency or s.frequency]
        if (s.release_frequency or s.frequency) in STALE_DAYS
        else 400
    )
    if (today - end).days > limit:
        return (
            "stale",
            f"last period ends {end.isoformat()}, more than {limit} days ago",
        )
    if previous:
        prev_next = (previous.get("release") or {}).get("next_release")
        # a second estimate or a set of accounts comes out without a new period
        published = prev_next and (release.get("last_release") or "") >= prev_next
        if prev_next and not published and previous.get("data_through") == through:
            due = add_working_days(date.fromisoformat(prev_next), 2)
            if today > due:
                return "stale", f"no new observation since the release due {prev_next}"
    return "ok", None


def load_acknowledged() -> list[dict]:
    if not ACKNOWLEDGED_FLAGS_FILE.exists():
        return []
    return yaml.safe_load(ACKNOWLEDGED_FLAGS_FILE.read_text()) or []


def policyengine_versions() -> dict:
    lock = REPO_ROOT / "uv.lock"
    out = {"policyengine": None, "policyengine_uk": None}
    if lock.exists():
        data = tomllib.loads(lock.read_text())
        for p in data.get("package", []):
            if p["name"] == "policyengine":
                out["policyengine"] = p["version"]
            if p["name"] == "policyengine-uk":
                out["policyengine_uk"] = p["version"]
    return out


# --- series -------------------------------------------------------------------


def series_payload(
    s: Series,
    obs: list[dict],
    release: dict,
    status: str,
    note: str | None,
    source_file: str | None,
    gdp_monthly: dict | None,
    extra_notes: list[str],
    released_in: dict | None = None,
) -> dict:
    tr = (
        transforms.apply(s.transform, obs, s.frequency, gdp_monthly)
        if s.transform != "level" or True
        else obs
    )
    through = data_through(obs, s.frequency)
    observations = []
    for o in obs:
        item = {
            "period": o["period"],
            "value": _r(o["value"], 6),
            "label": o.get("label"),
        }
        if s.first_published:
            item["first_published"] = _r(o.get("first_published"), 6)
            item["second_published"] = _r(o.get("second_published"), 6)
        observations.append(item)
    src = {
        k: s.source.get(k)
        for k in ("publisher", "dataset", "series_id", "url", "licence")
    }
    if released_in:
        # the dataset the figures came from (ons.fetch_latest), not the pinned one
        src.update(released_in)
    if source_file:
        src["file"] = source_file
    if s.source.get("method"):
        src["method"] = s.source["method"]
    return {
        "id": s.id,
        "country": "uk",
        "label": s.label,
        "short_label": s.short_label,
        "unit": s.unit,
        "decimals": s.decimals,
        "frequency": s.frequency,
        "period_convention": s.period_convention,
        "tab": s.tab,
        "group": s.group,
        "source": src,
        "release": release,
        "typical_lag": s.typical_lag,
        "transform": s.transform,
        "transform_label": transforms.TRANSFORM_LABELS[s.transform],
        "transformed_unit": transforms.TRANSFORM_UNITS[s.transform] or s.unit,
        "observations": observations,
        "transformed": [
            {"period": o["period"], "value": _r(o["value"], 4)}
            for o in tr
            if o["value"] is not None
        ],
        "data_through": through,
        "data_through_label": display.period_name(
            through, s.period_convention, s.frequency
        )
        if through
        else None,
        "status": status,
        "status_note": note,
        "notes": extra_notes,
    }


def build_series(
    registry: Registry,
    fetched: dict[str, Fetched],
    today: date,
    now: str,
    out_dir: Path,
    report: Report,
) -> dict[str, dict]:
    """Every series file; returns {id: payload} (as on disk after the run)."""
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
            raw[s.id] = f.observations
            meta[s.id] = {
                "release": f.release,
                "file": f.source_file,
                "status": "ok",
                "error": None,
                "released_in": f.extra.get("released_in"),
            }
        elif prev is not None:
            raw[s.id] = [dict(o) for o in prev["observations"]]
            meta[s.id] = {
                "release": prev.get("release") or {},
                "file": (prev.get("source") or {}).get("file"),
                "released_in": {
                    k: prev["source"][k]
                    for k in ("dataset", "url")
                    if s.source.get("also_datasets")
                    and (prev.get("source") or {}).get(k)
                },
                "status": "failed",
                "error": f.error if f else "not fetched this run",
            }
        else:
            meta[s.id] = {
                "status": "failed",
                "error": f.error if f else "not fetched",
                "release": {},
                "file": None,
            }

    # derived series
    def have(*ids):
        return all(i in raw for i in ids)

    if have("vacancies", "unemp_level"):
        raw["v_u"] = transforms.match_ratio(raw["vacancies"], raw["unemp_level"])
        meta["v_u"] = {
            "release": meta["vacancies"]["release"],
            "file": None,
            "status": "ok"
            if meta["vacancies"]["status"] == meta["unemp_level"]["status"] == "ok"
            else "failed",
            "error": None,
        }
    if have("hpi", "awe_total_level"):
        raw["afford"] = transforms.match_ratio(
            raw["hpi"], raw["awe_total_level"], scale=52
        )
        for o in raw["afford"]:
            o["label"] = periods.ons_month_label(o["period"])
        meta["afford"] = {
            "release": meta["hpi"]["release"],
            "file": None,
            "status": "ok"
            if meta["hpi"]["status"] == meta["awe_total_level"]["status"] == "ok"
            else "failed",
            "error": None,
        }
    for fid, base in (("psnb_fytd", "psnb"), ("debt_interest_fytd", "debt_interest")):
        if have(base):
            raw[fid] = [
                {
                    "period": o["period"],
                    "value": o["value"],
                    "label": f"{o['fiscal_year']} to {periods.ons_month_label(o['period'])}",
                }
                for o in transforms.fytd_sum(raw[base])
            ]
            meta[fid] = dict(meta[base], file=None)

    gdp_monthly, held = (None, None)
    if "ngdp" in raw:
        last_month = max(
            (
                o["period"]
                for k in ("psnb", "debt_interest", "receipts_total")
                for o in raw.get(k, [])
            ),
            default=None,
        )
        gdp_monthly, held = transforms.monthly_gdp(raw["ngdp"], extend_to=last_month)

    payloads = {}
    for s in registry.series:
        if s.id not in raw:
            report.statuses[s.id] = {
                "status": "failed",
                "error": meta.get(s.id, {}).get("error"),
            }
            if previous.get(s.id):
                payloads[s.id] = previous[s.id]
            continue
        obs = raw[s.id]
        # hard bounds on the raw values
        if s.hard_bounds:
            lo, hi = s.hard_bounds
            # bounds are set for the post-2010 range the page shows; older
            # history (e.g. nominal GDP in 2002) legitimately sits below them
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
        if s.transform == "rolling_12m_sum_pct_gdp" and held:
            notes.append(
                f"Nominal GDP (YBHA) is published to {periods.add_months(held, -1)}; later months hold the latest quarter's GDP flat in the denominator."
            )
        if s.source["kind"] == "hmrc":
            notes.append(
                "HMRC's monthly table starts in April 2017, so 12-month sums start in March 2018: too few months before 2020 for a 2016-19 baseline."
            )
        if s.id == "mort_eff":
            notes.append(
                "Bank of England title: 'sterling weighted average interest rate - loans secured on dwellings to households'. The title does not say whether this is the rate on new lending or on the stock of loans."
            )
        if s.period_convention == "middle_month_of_rolling_quarter":
            notes.append(
                "Labour Force Survey figures are 3-month averages; ONS dates each by its middle month."
            )
        if s.source["kind"] == "ofgem":
            # read from the workbook; a failed run keeps the file's own
            read = s.id in fetched and fetched[s.id].status == "ok"
            notes.extend(
                fetched[s.id].extra["notes"]
                if read
                else (previous.get(s.id) or {}).get("notes", [])
            )
        m = meta[s.id]
        through = data_through(obs, s.frequency)
        status, note = (m["status"], m["error"])
        if status == "ok":
            status, note = staleness(
                s, through, m["release"], previous.get(s.id), today
            )
        payload = series_payload(
            s,
            obs,
            m["release"],
            status,
            note,
            m["file"],
            gdp_monthly,
            notes,
            m.get("released_in"),
        )
        # new observations and revisions against the committed file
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
                if (
                    o["period"] not in old
                    or old[o["period"]] is None
                    or o["value"] is None
                ):
                    continue
                if (
                    not periods.MONTHLY.match(o["period"])
                    or not through
                    or not periods.MONTHLY.match(through)
                ):
                    continue
                if periods.months_between(o["period"], through) <= 3:
                    continue
                a, b = old[o["period"]], o["value"]
                if needs_review(a, b, s.unit, typical):
                    report.flags.append(
                        {
                            "series": s.id,
                            "kind": "revision",
                            "period": o["period"],
                            "detail": f"{a} -> {b}",
                        }
                    )
        f = fetched.get(s.id)
        if s.source.get("aggregate") == "month_last":
            fresh = f is not None and f.status == "ok" and f.extra
            payload["latest_daily"] = (
                f.extra.get("latest_daily")
                if fresh
                else (prev or {}).get("latest_daily")
            )
            payload["decisions"] = decisions.merge(
                (prev or {}).get("decisions"),
                f.extra.get("decisions") if fresh else None,
            )
        written = write_if_changed(
            out_dir / "series" / f"{s.id}.json", payload, report, {"fetched_at": now}
        )
        if not written:
            write_quiet(out_dir / "series" / f"{s.id}.json", payload, prev, report)
        payloads[s.id] = (
            read_json(out_dir / "series" / f"{s.id}.json")
            if not written
            else json.loads((out_dir / "series" / f"{s.id}.json").read_text())
        )
        report.statuses[s.id] = {
            "status": status,
            "error": note,
            "data_through": through,
            "release": m["release"],
        }

    # cross checks
    sign_check(payloads, report)
    consistency_checks(payloads, report)
    return payloads


def _obs(payload: dict | None) -> dict[str, float]:
    if not payload:
        return {}
    return {
        o["period"]: o["value"]
        for o in payload["observations"]
        if o["value"] is not None
    }


def sign_check(payloads: dict, report: Report) -> None:
    a, b = _obs(payloads.get("psnb")), _obs(payloads.get("psnb_j5ii"))
    if not a or not b:
        report.notes.append("sign check DZLS = -J5II not run: a series is missing")
        return
    bad = [p for p in a if p in b and abs(a[p] + b[p]) > 1.0]
    if bad:
        report.errors.append(
            f"sign check: DZLS != -J5II in {len(bad)} month(s), e.g. {bad[-1]}: {a[bad[-1]]} vs {b[bad[-1]]}"
        )


def consistency_checks(payloads: dict, report: Report) -> None:
    cpi, idx = _obs(payloads.get("cpi")), _obs(payloads.get("cpi_index"))
    recent = sorted(cpi)[-24:]
    for p in recent:
        prev = periods.add_months(p, -12)
        if p in idx and prev in idx:
            calc = (idx[p] / idx[prev] - 1) * 100
            if abs(calc - cpi[p]) > 0.1 + 1e-9:
                report.flags.append(
                    {
                        "series": "cpi",
                        "kind": "consistency",
                        "period": p,
                        "detail": f"D7G7 {cpi[p]} vs 12-month change of D7BT {calc:.2f}",
                    }
                )
    kac3, kab9 = _obs(payloads.get("awe_total")), _obs(payloads.get("awe_total_level"))
    for p in sorted(kac3)[-24:]:
        cur = [kab9.get(periods.add_months(p, -k)) for k in range(3)]
        old = [kab9.get(periods.add_months(p, -12 - k)) for k in range(3)]
        if None in cur or None in old:
            continue
        calc = (sum(cur) / sum(old) - 1) * 100
        # KAB9 is published rounded to £1 and KAC3 to 0.1, so allow both
        # roundings: 0.05 for KAC3 plus up to £1.50 on each 3-month sum
        tol = 0.05 + 100 * 1.5 * (1 / sum(cur) + 1 / sum(old)) * (1 + calc / 100)
        if abs(calc - kac3[p]) > tol + 1e-9:
            report.flags.append(
                {
                    "series": "awe_total",
                    "kind": "consistency",
                    "period": p,
                    "detail": f"KAC3 {kac3[p]} vs 3-month average growth of KAB9 {calc:.2f}",
                }
            )


# --- heat maps ------------------------------------------------------------------


def _slug(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", "_", text.lower()).strip("_")


# A tab's grid shows the 12 months to its own latest reading. Each row also
# holds this many months before them: the page's Overview puts rows of several
# tabs side by side, and a tab that ends later than the others would otherwise
# have no value for the first months shown.
GRID_MONTHS = 12
EARLIER_MONTHS = 6


def grid_columns(last: str | None) -> tuple[list[str], list[str]]:
    """(the tab's month columns, the months its rows' cells cover)."""
    if not last:
        return [], []
    months = [
        periods.add_months(last, -k)
        for k in range(GRID_MONTHS + EARLIER_MONTHS - 1, -1, -1)
    ]
    return months[-GRID_MONTHS:], months


def heat_row(s: Series, payload: dict) -> dict:
    tr = payload["transformed"]
    labels = {o["period"]: o.get("label") for o in payload["observations"]}
    unit = payload["transformed_unit"]
    bases = {
        w: bl.stats(tr, s.frequency, w, s.sd_floor, s.period_convention)
        for w in bl.WINDOWS
    }
    base = bases[bl.DEFAULT_WINDOW]
    latest = tr[-1] if tr else None
    flags = list(base["flags"])
    if payload["status"] == "stale":
        flags.append("Not updated since " + (payload.get("data_through_label") or ""))
    if payload["status"] == "failed":
        flags.append("Latest fetch failed; showing the last values fetched")
    flags.extend(n for n in payload.get("notes", []) if n.startswith("Nominal GDP"))
    z_latest = bl.zscore(latest["value"], base) if latest else None
    return {
        "series": s.id,
        "label": s.label,
        "short_label": s.short_label,
        "unit": unit,
        "decimals": s.decimals if unit == s.unit else (2 if unit == "ratio" else 1),
        "transform": s.transform,
        "transform_label": transforms.TRANSFORM_LABELS[s.transform],
        "frequency": s.frequency,
        "period_convention": s.period_convention,
        "coloured": base["coloured"],
        "good": s.good,
        "latest": None
        if not latest
        else {
            "period": latest["period"],
            "label": labels.get(latest["period"]),
            "name": display.period_name(
                latest["period"], s.period_convention, s.frequency
            ),
            "column": periods.to_grid_month(latest["period"], s.period_convention),
            "value": latest["value"],
            "z": z_latest,
        },
        "baseline": {
            k: base[k] for k in ("start", "end", "mean", "sd", "n", "short", "sd_floor")
        },
        "baselines": {
            w: {
                k: b[k]
                for k in (
                    "start",
                    "end",
                    "mean",
                    "sd",
                    "n",
                    "short",
                    "sd_floor",
                    "coloured",
                    "flags",
                )
            }
            for w, b in bases.items()
        },
        "_tr": tr,
        "_labels": labels,
        "flags": flags,
        "status": payload["status"],
        "release": payload.get("release"),
        "data_through": payload["data_through"],
        "data_through_label": payload.get("data_through_label"),
        "source": {
            k: payload["source"].get(k) for k in ("publisher", "dataset", "series_id")
        },
    }


def soft_flags(row: dict, report: Report) -> None:
    latest = row["latest"]
    if not latest or latest["z"] is None:
        return
    tr = [o for o in row["_tr"] if o["value"] is not None]
    if len(tr) < 2:
        return
    # |z| > 6 blocks only when none of the previous 12 observations was that
    # far out: a series that has sat far from its 2016-19 average for months
    # (10-year gilt yield, debt % GDP, debt interest) is real and would
    # otherwise block refreshes; a wrong value from a bad fetch still blocks.
    if abs(latest["z"]) > 6:
        base = row["baselines"][bl.DEFAULT_WINDOW]
        recent = [bl.zscore(o["value"], base) for o in tr[-13:-1]]
        if not any(z is not None and abs(z) > 6 for z in recent):
            report.flags.append(
                {
                    "series": row["series"],
                    "kind": "extreme_z",
                    "period": latest["period"],
                    "detail": f"z = {latest['z']}; no |z| above 6 in the previous 12 observations",
                }
            )
        else:
            report.notes.append(
                f"{row['series']}: z = {latest['z']}; beyond 6 within the past year too (not blocking)"
            )
    start, end = bl.WINDOWS[bl.DEFAULT_WINDOW]
    diffs = []
    for a, b in zip(tr, tr[1:], strict=False):
        g = periods.to_grid_month(b["period"], row["period_convention"])
        if g and start <= g <= end:
            diffs.append(b["value"] - a["value"])
    if len(diffs) > 2:
        sd = statistics.stdev(diffs)
        jump = tr[-1]["value"] - tr[-2]["value"]
        floor = row["baseline"]["sd_floor"] or 0
        if sd > 0 and abs(jump) > 5 * max(sd, floor):
            report.flags.append(
                {
                    "series": row["series"],
                    "kind": "jump",
                    "period": tr[-1]["period"],
                    "detail": f"change {jump:.3g} is more than 5 times the 2016-19 SD of changes ({sd:.3g})",
                }
            )


def build_heatmaps(
    registry: Registry, payloads: dict, out_dir: Path, now: str, report: Report
) -> dict:
    summary = {}
    for tab in TABS:
        rows_by_group: dict[str, list] = {g: [] for g in GROUPS[tab]}
        for s in registry.series:
            if s.tab == tab and s.heatmap and s.id in payloads:
                rows_by_group.setdefault(s.group, []).append(
                    heat_row(s, payloads[s.id])
                )
        all_rows = [r for rows in rows_by_group.values() for r in rows]
        latest_cols = [
            r["latest"]["column"]
            for r in all_rows
            if r["latest"] and r["latest"]["column"]
        ]
        last = max(latest_cols) if latest_cols else None
        columns, cell_months = grid_columns(last)
        for r in all_rows:
            by_col = {}
            for o in r["_tr"]:
                c = periods.to_grid_month(o["period"], r["period_convention"])
                if c:
                    by_col[c] = o
            cells = []
            base = r["baselines"][bl.DEFAULT_WINDOW]
            for c in cell_months:
                o = by_col.get(c)
                cells.append(
                    {
                        "period": c,
                        "source_period": o["period"] if o else None,
                        "label": r["_labels"].get(o["period"]) if o else None,
                        "value": o["value"] if o else None,
                        "z": bl.zscore(o["value"], base) if o else None,
                    }
                )
            r["cells"] = cells
            soft_flags(r, report)
        groups = []
        omitted = []
        for g in GROUPS[tab] + [g for g in rows_by_group if g not in GROUPS[tab]]:
            rows = rows_by_group.get(g, [])
            for r in rows:
                r.pop("_tr", None)
                r.pop("_labels", None)
            if rows:
                groups.append({"id": _slug(g), "label": g, "rows": rows})
            else:
                omitted.append(
                    {
                        "id": _slug(g),
                        "label": g,
                        "reason": "No series with a confirmed machine-readable source in version 1",
                    }
                )
        names = Counter(
            r["data_through_label"] for r in all_rows if r["data_through_label"]
        )
        periods_mode = Counter(r["data_through"] for r in all_rows if r["data_through"])
        payload = {
            "tab": tab,
            "label": TAB_LABELS[tab],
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
            "data_through": names.most_common(1)[0][0] if names else None,
            "data_through_period": periods_mode.most_common(1)[0][0]
            if periods_mode
            else None,
        }
        write_if_changed(
            out_dir / "heatmap" / f"{tab}.json", payload, report, {"generated_at": now}
        )
        summary[tab] = {
            "data_through": payload["data_through"],
            "data_through_period": payload["data_through_period"],
        }
    return summary


# --- OBR --------------------------------------------------------------------------


def obr_files(obr_dir: Path = OBR_INPUTS) -> dict[str, dict]:
    manifest = obr.load_manifest(obr_dir)
    out = {}
    for f in manifest.get("files", []):
        path = obr_dir / f["name"]
        if path.exists():
            out[f["role"]] = dict(f, path=path)
    return out


def latest_efo(obr_dir: Path = OBR_INPUTS) -> dict | None:
    files = obr_files(obr_dir)
    if "efo_economy" not in files:
        return None
    f = files["efo_economy"]
    data = obr.efo_economy_forecast(f["path"])
    data["vintage"] = f["vintage"]
    data["publication"] = f["publication"]
    if "efo_aggregates" in files:
        data["psnb"] = obr.efo_psnb(files["efo_aggregates"]["path"])
    return data


# --- dials ---------------------------------------------------------------------------

DIAL_SPECS = {
    "prices": {
        "title": "Prices",
        "scale": [0, 10],
        "subtitle": "Consumer prices index, change on a year earlier",
        "target": 2.0,
        "obr": "cpi",
        "zero": False,
    },
    "jobs": {
        "title": "Jobs",
        "scale": [2, 10],
        "subtitle": "Unemployment rate, Labour Force Survey; no official target",
        "target": None,
        "obr": "unemployment",
        "zero": False,
    },
    "pay": {
        "title": "Pay",
        "scale": [-4, 6],
        "subtitle": "Average weekly earnings, regular pay, deflated by CPIH (ONS's headline measure)",
        "target": None,
        "obr": None,
        "zero": True,
    },
    "growth": {
        "title": "Growth",
        "scale": [-1.5, 1.5],
        "subtitle": "Gross value added, 3 months on the previous 3 months",
        "target": None,
        "obr": "gdp",
        "zero": True,
    },
}


def build_dials(
    registry: Registry,
    payloads: dict,
    efo: dict | None,
    out_dir: Path,
    now: str,
    report: Report,
) -> None:
    dials = []
    for s in registry.series:
        if not s.dial or s.id not in payloads:
            continue
        spec = DIAL_SPECS[s.dial]
        p = payloads[s.id]
        obs = [o for o in p["observations"] if o["value"] is not None]
        if not obs:
            continue
        last, prev = obs[-1], (obs[-2] if len(obs) > 1 else None)
        name = display.period_name(last["period"], s.period_convention, s.frequency)
        prev_name = (
            display.period_name(prev["period"], s.period_convention, s.frequency)
            if prev
            else None
        )
        text, direction = display.change_text(
            last["value"],
            prev["value"] if prev else None,
            prev_name,
            s.unit,
            s.decimals,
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
                    "label": "2% target",
                    "source": "Bank of England inflation target set by the Chancellor",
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
        if spec["obr"] and efo:
            grid = periods.to_grid_month(last["period"], s.period_convention)
            q = periods.quarter_of_month(grid)
            v = efo[spec["obr"]]["quarters"].get(q)
            if v is not None:
                what = (
                    "quarter on quarter"
                    if spec["obr"] == "gdp"
                    else "quarterly average"
                )
                refs.append(
                    {
                        "kind": "obr_forecast",
                        "value": _r(v, 2),
                        "period": q,
                        "label": f"OBR {display.short_month(efo['vintage'])[:-5].strip()} {efo['vintage'][:4]} forecast for {q.replace('-', ' ')} ({what})",
                        "source": f"{efo['publication']}, {efo[spec['obr']]['source']}",
                    }
                )
        spark = [{"period": o["period"], "value": o["value"]} for o in obs[-24:]]
        dials.append(
            {
                "id": s.dial,
                "title": spec["title"],
                "series": s.id,
                "label": s.label,
                "good": s.good,
                "subtitle": spec["subtitle"],
                "unit": s.unit,
                "decimals": s.decimals,
                "value": last["value"],
                "period": last["period"],
                "period_label": last.get("label"),
                "period_name": name,
                "data_through": p["data_through"],
                "data_through_label": p.get("data_through_label"),
                "previous": {
                    "value": prev["value"],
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
                    "definition": f"{s.label}. {p['source']['publisher']}, series {p['source']['series_id']} ({p['source']['dataset']}).",
                    "references": " ".join(
                        r["label"] + "." for r in refs if r["kind"] != "zero_line"
                    ),
                    "source": p["source"].get("url"),
                },
            }
        )
    order = ["prices", "jobs", "pay", "growth"]
    dials.sort(key=lambda d: order.index(d["id"]))
    write_if_changed(
        out_dir / "dials.json", {"dials": dials}, report, {"generated_at": now}
    )


# --- forecast vintages ---------------------------------------------------------------------

VINTAGE_VARS = {
    "gdp": {
        "label": "Real GDP growth",
        "unit": "percent",
        "period_type": "calendar_year",
    },
    "cpi": {
        "label": "CPI inflation",
        "unit": "percent",
        "period_type": "calendar_year",
    },
    "unemployment": {
        "label": "Unemployment rate (ILO, 16 and over)",
        "unit": "percent",
        "period_type": "calendar_year",
    },
    "psnb": {
        "label": "Public sector net borrowing",
        "unit": "gbp_bn",
        "period_type": "fiscal_year",
    },
}


def vintage_outturn(var: str, payloads: dict) -> list[dict]:
    out = []
    if var == "gdp":
        for o in (payloads.get("gdp_annual") or {}).get("observations", []):
            if o["value"] is not None:
                out.append(
                    {"period": o["period"], "value": o["value"], "source": "ONS IHYP"}
                )
    elif var == "cpi":
        idx = _obs(payloads.get("cpi_index"))
        years = sorted({p[:4] for p in idx})
        avg = {
            y: sum(idx[f"{y}-{m:02d}"] for m in range(1, 13)) / 12
            for y in years
            if all(f"{y}-{m:02d}" in idx for m in range(1, 13))
        }
        for y in sorted(avg):
            if str(int(y) - 1) in avg:
                out.append(
                    {
                        "period": y,
                        "value": round((avg[y] / avg[str(int(y) - 1)] - 1) * 100, 3),
                        "source": "PolicyEngine from ONS D7BT (change in the annual-average index)",
                    }
                )
    elif var == "unemployment":
        m = _obs(payloads.get("unemp_rate"))
        # calendar quarters: ONS dates Jan-Mar by February, and so on
        years = sorted({p[:4] for p in m})
        for y in years:
            q = [m.get(f"{y}-{mm:02d}") for mm in (2, 5, 8, 11)]
            if None not in q:
                out.append(
                    {
                        "period": y,
                        "value": round(sum(q) / 4, 3),
                        "source": "PolicyEngine from ONS MGSX (average of the four calendar quarters)",
                    }
                )
    elif var == "psnb":
        m = _obs(payloads.get("psnb"))
        sums: dict[str, list] = {}
        for p, v in m.items():
            sums.setdefault(periods.fiscal_year_of_month(p), []).append(v)
        for fy in sorted(sums):
            if len(sums[fy]) == 12:
                out.append(
                    {
                        "period": fy,
                        "value": round(sum(sums[fy]) / 1000, 3),
                        "source": "PolicyEngine from ONS DZLS (financial-year sum, £ billion)",
                    }
                )
    return out


def _released(payload: dict | None) -> str:
    """'the ONS release of 12 November 2026' from a series' last release date."""
    d = ((payload or {}).get("release") or {}).get("last_release")
    if not d:
        return "the latest ONS release"
    day = date.fromisoformat(d)
    return f"the ONS release of {day.day} {day.strftime('%B %Y')}"


# The headers of the "£PSNB" sheets in the OBR's historical forecasts database
# (the second marks December 2012 to March 2014 with the footnote), its
# contents page, and the OBR's March 2012 outlook (Cm 8303), para 1.5 and table 4.29:
# £92 billion for 2012-13, £120 billion excluding the Royal Mail transfer.
PSNB_DEFINITIONS_NOTE = (
    "Each forecast uses the definitions of its time, so part of a gap can be a change of "
    "definition: the March 2012 forecast for 2012-13 counts a one-off £28 billion reduction from "
    "the transfer of Royal Mail's historic pension deficit, the OBR marks its December 2012 to March 2014 "
    "forecasts as including Royal Mail and Asset Purchase Facility transfers, and its figures "
    "prior to November 1994 are the public sector borrowing requirement."
)


def vintage_outturn_note(var: str, payloads: dict) -> str:
    """What each outturn line is, and whether ONS revises it."""
    if var == "gdp":
        return (
            "Outturn is real GDP growth (ONS IHYP) as in "
            f"{_released(payloads.get('gdp_annual'))}. ONS revises GDP, so the figures each "
            "forecast was made against differed. The OBR says its "
            "forecast figures prior to 1998 relate to GDP at factor cost."
        )
    if var == "cpi":
        cpi = (payloads.get("cpi") or {}).get("observations", [])
        held = [o for o in cpi if o.get("first_published") is not None]
        same = sum(1 for o in held if abs(o["first_published"] - o["value"]) < 1e-9)
        check = (
            f" The {len(held)} first prints the pipeline holds (each September from "
            f"{held[0]['period'][:4]}) all match today's figures."
            if held and same == len(held)
            else ""
        )
        return (
            "Outturn is calendar-year average CPI inflation, calculated from the CPI index "
            "(ONS D7BT) as published. ONS does not revise CPI once published, except to "
            "correct errors, so this is the figure each forecast was made against."
            + check
        )
    if var == "unemployment":
        return (
            "Outturn is the ILO unemployment rate, 16 and over, seasonally adjusted (ONS MGSX "
            "from the Labour Force Survey), as in "
            f"{_released(payloads.get('unemp_rate'))}. ONS publishes rolling three-month "
            "averages dated by their middle month; each year is the average of January to "
            "March, April to June, July to September and October to December. ONS revises "
            "past LFS estimates when it reweights the survey to new population estimates."
        )
    if var == "psnb":
        return (
            "Outturn is public sector net borrowing excluding public sector banks (ONS DZLS), "
            "summed over each financial year, as in the latest public sector finances "
            f"release ({_released(payloads.get('psnb')).removeprefix('the ONS release of ')}). "
            "ONS revises borrowing for several years after the first estimate, most of all "
            "for the latest year, so the figures each forecast was made against differed. "
            + PSNB_DEFINITIONS_NOTE
        )
    raise ValueError(var)


FIRST_RELEASE_NOTE = (
    "Outturn is real GDP growth as ONS first published it: each year's four quarters over "
    "the four before, both from the first release with that year's fourth quarter (ONS "
    "real-time database, ABMI). For 2002 to 2017 that was January's preliminary "
    "estimate; before and since, mostly February's estimate."
)


FIRST_RELEASE_NAME = "GDP as first published"


def gdp_first_release(
    fetched: Fetched | None, previous: dict | None, report: Report
) -> dict:
    """The outturn_first_release block of vintages/gdp.json. If the source
    failed, or returned fewer years than the file holds, the file's own block
    stays; a year the file holds keeps its figure whatever the source now says.
    A first estimate never changes, so an old one is never wrong. Each problem
    is a note that starts with FIRST_RELEASE_NAME, which cmd_build reports."""
    key = "outturn_first_release"
    kept = {
        k: previous[k] for k in (key, f"{key}_note") if previous and previous.get(k)
    }
    failed = fetched is None or fetched.status != "ok"
    rows = [] if failed else fetched.observations
    lost = {o["period"] for o in kept.get(key, [])} - {o["period"] for o in rows}
    if failed or lost:
        reason = (
            f"years missing: {', '.join(sorted(lost))}"
            if not failed
            else fetched.error
            if fetched
            else "not fetched this run"
        )
        report.notes.append(f"{FIRST_RELEASE_NAME}: last data kept ({reason})")
        return kept
    held = {o["period"]: o for o in kept.get(key, [])}
    changed = [
        o["period"]
        for o in rows
        if o["period"] in held and held[o["period"]]["value"] != o["value"]
    ]
    if changed:
        report.notes.append(
            f"{FIRST_RELEASE_NAME}: the source's figures for {', '.join(changed)} "
            "differ from the ones held, which are kept"
        )
    return {
        key: [
            held.get(o["period"]) or dict(o, source=ons_realtime.SOURCE) for o in rows
        ],
        f"{key}_note": FIRST_RELEASE_NOTE,
    }


GDP_LEVEL_INDEX_BASE = "2019"
GDP_LEVEL_METHOD = (
    "Implied level path: each forecast's growth rates applied to today's estimate of GDP in "
    "the year before the forecast. The first forecast year is the vintage's own year for "
    "forecasts made from March onwards (the previous year's fourth quarter is then published) "
    "and the year before for forecasts made in January or February; the path starts from "
    "today's ONS estimate (ABMI) for the year before that and compounds the vintage's "
    "calendar-year growth rates. The OBR forecast against the data at the time, which has "
    "since been revised, so a path shows the growth each forecast expected, not the level it "
    "expected."
)


def first_forecast_year(vintage_id: str) -> int:
    year, month = int(vintage_id[:4]), int(vintage_id[5:7])
    return year if month >= 3 else year - 1


def base_period(vintage_id: str, period_type: str) -> str:
    """The year (or financial year) before a vintage's first forecast period:
    a forecast published in March or later starts with that calendar year (and
    the financial year that begins in April), so the year before is the last
    one the forecaster could only estimate."""
    first = first_forecast_year(vintage_id)
    if period_type == "fiscal_year":
        return f"{first - 1}-{str(first)[-2:]}"
    return str(first - 1)


BASE_SOURCE = {
    "database": "OBR historical forecasts database",
    "efo_tables": "OBR Economic and fiscal outlook tables",
}


def vintage_base(vintage: dict, period_type: str) -> dict | None:
    """The forecaster's own estimate for the period before its first forecast
    period, from the same row of the database (or the same EFO tables), so a
    forecast line can start from where the forecaster thought it stood. None
    when that row has no value for it."""
    period = base_period(vintage["id"], period_type)
    value = {x["period"]: x["value"] for x in vintage["values"]}.get(period)
    if value is None:
        return None
    source = BASE_SOURCE[vintage["source"]]
    if vintage["publisher"] != "OBR":
        source += " (HM Treasury forecast)"
    return {"period": period, "value": value, "source": source}


def implied_level_path(
    growth: dict[str, float], levels: dict[str, float], vintage_id: str
) -> list[dict] | None:
    """[{period, value (£ bn), index}] from the anchor year to the vintage's last
    year, or None if today's level for the anchor year or a year's growth is
    missing."""
    first = first_forecast_year(vintage_id)
    anchor = str(first - 1)
    base = levels.get(GDP_LEVEL_INDEX_BASE)
    years = sorted(int(p) for p in growth if int(p) >= first)
    if anchor not in levels or not years or not base:
        return None
    if years != list(range(first, years[-1] + 1)):
        return None
    level = levels[anchor]
    path = [
        {"period": anchor, "value": _r(level, 3), "index": _r(level / base * 100, 3)}
    ]
    for y in years:
        level *= 1 + growth[str(y)] / 100
        path.append(
            {
                "period": str(y),
                "value": _r(level, 3),
                "index": _r(level / base * 100, 3),
            }
        )
    return path


def gdp_level_check(
    vintage_id: str,
    path: list[dict],
    obr_levels: dict[str, float],
    levels: dict[str, float],
) -> dict:
    """The implied path against the OBR's own published level for the same
    vintage, in £ bn and as an index (each on its own 2019 = 100)."""
    base_obr = obr_levels.get(GDP_LEVEL_INDEX_BASE)
    rows = []
    for x in path:
        o = obr_levels.get(x["period"])
        if o is None:
            continue
        obr_index = o / base_obr * 100 if base_obr else None
        rows.append(
            {
                "period": x["period"],
                "implied_gbp_bn": x["value"],
                "obr_gbp_bn": _r(o, 3),
                "gap_gbp_bn": _r(x["value"] - o, 3),
                "gap_percent": _r((x["value"] / o - 1) * 100, 3),
                "implied_index": x["index"],
                "obr_index": _r(obr_index, 3),
                "index_gap": _r(x["index"] - obr_index, 3) if obr_index else None,
            }
        )
    anchor = path[0]["period"]
    return {
        "vintage": vintage_id,
        "anchor_year": anchor,
        "rows": rows,
        "max_abs_gap_percent": _r(max(abs(r["gap_percent"]) for r in rows), 3)
        if rows
        else None,
        "max_abs_index_gap": _r(
            max(abs(r["index_gap"]) for r in rows if r["index_gap"] is not None), 3
        )
        if rows
        else None,
        "note": (
            "£ bn gaps mix two things: the price base (ONS ABMI and the OBR's tables can use "
            "different reference years) and revisions to the level since the forecast. The "
            "index gap (each source on its own 2019 = 100) removes the price base."
        ),
    }


def build_gdp_level_vintages(
    growth_vintages: list[dict],
    payloads: dict,
    files: dict,
    var_files: list[dict],
    out_dir: Path,
    now: str,
    today: date,
    report: Report,
) -> str | None:
    """vintages/gdp_level.json: the GDP growth vintages turned into implied
    level paths on today's ONS level (ABMI)."""
    level_payload = payloads.get("gdp_level_annual") or {}
    levels = {
        o["period"]: o["value"] / 1000
        for o in level_payload.get("observations", [])
        if o["value"] is not None
    }
    if not levels or GDP_LEVEL_INDEX_BASE not in levels:
        report.notes.append("no ABMI annual level: vintages/gdp_level.json not built")
        return None
    base = levels[GDP_LEVEL_INDEX_BASE]
    vintages = []
    for v in growth_vintages:
        growth = {x["period"]: x["value"] for x in v["values"]}
        path = implied_level_path(growth, levels, v["id"])
        if path:
            vintages.append(
                {k: v[k] for k in ("id", "label", "publisher", "source")}
                | {"anchor_year": path[0]["period"], "values": path}
            )
    outturn = [
        {
            "period": p,
            "value": _r(x, 3),
            "index": _r(x / base * 100, 3),
            "source": "ONS ABMI, £ million / 1,000",
        }
        for p, x in sorted(levels.items())
    ]
    # headline: the implied level for the following calendar year against today's level
    out_map = dict(sorted(levels.items()))
    diffs = []
    for v in vintages:
        if v["publisher"] != "OBR":
            continue
        target = str(int(v["id"][:4]) + 1)
        if target in ("2020", "2021"):
            continue
        fv = {x["period"]: x["value"] for x in v["values"]}.get(target)
        if fv is not None and target in out_map:
            diffs.append(abs(fv / out_map[target] - 1) * 100)
    # the OBR's own levels for the vintages whose EFO tables are vendored
    checks = []
    for role in ("efo_economy_check", "efo_economy"):
        f = files.get(role)
        if not f:
            continue
        obr_levels = obr.read_efo_column(
            f["path"], r"GDP expenditure components.*chain-linked.*", r"Real GDP"
        )["years"]
        v = next((x for x in vintages if x["id"] == f["vintage"]), None)
        if v:
            checks.append(gdp_level_check(v["id"], v["values"], obr_levels, levels))
    payload = {
        "variable": "gdp_level",
        "label": "Real GDP, level (implied from each forecast's growth rates)",
        "unit": "gbp_bn",
        "unit_label": "£ billion, chained volume measures (ONS reference-year prices)",
        "index_unit": f"index, {GDP_LEVEL_INDEX_BASE} = 100",
        "index_base": GDP_LEVEL_INDEX_BASE,
        "period_type": "calendar_year",
        "default_view": True,
        "growth_file": "gdp.json",
        "outturn": [dict(o, as_of=today.isoformat()) for o in outturn],
        "outturn_note": (
            "Outturn is real GDP, chained volume measures (ONS ABMI), as in "
            f"{_released(level_payload)}, in £ billion and as an index ({GDP_LEVEL_INDEX_BASE} = 100). "
            "ONS revises GDP. " + GDP_LEVEL_METHOD
        ),
        "method_note": GDP_LEVEL_METHOD,
        "outturn_as_at_last_forecast": [],
        "vintages": vintages,
        "latest_vintage": vintages[-1]["id"] if vintages else None,
        "summary": {
            "horizon": "the following calendar year",
            "n_forecasts": len(diffs),
            "mean_abs_difference": _r(sum(diffs) / len(diffs), 3) if diffs else None,
            "difference_unit": "percent of today's level",
            "excluded_periods": ["2020", "2021"],
            "since": "2010-06",
        },
        "obr_level_check": checks,
        "reproduction_check": None,
        "source_files": var_files,
        "licence": "OGL-UK-3.0",
    }
    write_if_changed(
        out_dir / "vintages" / "gdp_level.json", payload, report, {"generated_at": now}
    )
    return payload["latest_vintage"]


def build_vintages(
    payloads: dict,
    efo: dict | None,
    out_dir: Path,
    now: str,
    today: date,
    report: Report,
    obr_dir: Path = OBR_INPUTS,
    first_release: Fetched | None = None,
) -> dict:
    files = obr_files(obr_dir)
    if "historical_forecasts_database" not in files:
        report.notes.append(
            "no OBR historical forecasts database in data_inputs/obr: vintages not built"
        )
        return {}
    hfd_file = files["historical_forecasts_database"]
    source_files = [
        {
            "name": hfd_file["name"],
            "sha256": hfd_file["sha256"],
            "publication": hfd_file["publication"],
        }
    ]
    checks = {}
    if "efo_economy_check" in files:
        march = obr.efo_economy_forecast(files["efo_economy_check"]["path"])
        checks["march_2026_efo_reproduces_database"] = None  # filled per variable
    summary = {}
    for var, meta in VINTAGE_VARS.items():
        parsed = obr.parse_hfd_sheet(hfd_file["path"], obr.HFD_SHEETS[var])
        vintages = []
        for v in parsed["vintages"]:
            vintages.append(
                {
                    "id": v["id"],
                    "label": v["label"],
                    "publisher": "OBR" if v["id"] >= "2010-06" else "HM Treasury",
                    "source": "database",
                    "values": [
                        {"period": x["period"], "value": _r(x["value"], 4)}
                        for x in v["values"]
                    ],
                }
            )
        var_files = list(source_files)
        if efo and efo["vintage"] not in {v["id"] for v in vintages}:
            ef = files["efo_economy"] if var != "psnb" else files.get("efo_aggregates")
            if var == "psnb" and efo.get("psnb"):
                values = efo["psnb"]["fiscal"]
            elif var != "psnb":
                values = {
                    y: v
                    for y, v in efo[var]["years"].items()
                    if int(y) >= int(efo["vintage"][:4]) - 1
                }
            else:
                values = {}
            if values and ef:
                vintages.append(
                    {
                        "id": efo["vintage"],
                        "label": display.short_month(efo["vintage"]),
                        "publisher": "OBR",
                        "source": "efo_tables",
                        "values": [
                            {"period": k, "value": _r(v, 4)}
                            for k, v in sorted(values.items())
                        ],
                    }
                )
                var_files.append(
                    {
                        "name": ef["name"],
                        "sha256": ef["sha256"],
                        "publication": ef["publication"],
                    }
                )
        # reproduction check: the March 2026 EFO tables against the database's March 2026 row
        check = None
        if var != "psnb" and "efo_economy_check" in files:
            row = next(
                (
                    v
                    for v in parsed["vintages"]
                    if v["id"] == files["efo_economy_check"]["vintage"]
                ),
                None,
            )
            if row:
                diffs = [
                    abs(march[var]["years"][x["period"]] - x["value"])
                    for x in row["values"]
                    if x["period"] in march[var]["years"]
                ]
                check = {
                    "vintage": row["id"],
                    "years_compared": len(diffs),
                    "max_abs_difference": _r(max(diffs), 6) if diffs else None,
                    "passed": bool(diffs) and max(diffs) < 0.005,
                }
                if not check["passed"]:
                    report.errors.append(
                        f"vintages {var}: EFO reader does not reproduce the database's {row['id']} row ({check})"
                    )
        for v in vintages:
            v["base"] = vintage_base(v, meta["period_type"])
        outturn = vintage_outturn(var, payloads)
        # headline statistic: OBR forecasts for the following period against the latest outturn
        out_map = {o["period"]: o["value"] for o in outturn}
        diffs = []
        for v in vintages:
            if v["publisher"] != "OBR":
                continue
            year = int(v["id"][:4])
            target = (
                str(year + 1)
                if meta["period_type"] == "calendar_year"
                else f"{year + 1 if int(v['id'][5:7]) >= 4 else year}-{str((year + 2 if int(v['id'][5:7]) >= 4 else year + 1))[-2:]}"
            )
            if meta["period_type"] == "calendar_year" and target in ("2020", "2021"):
                continue
            if meta["period_type"] == "fiscal_year" and target in (
                "2020-21",
                "2021-22",
            ):
                continue
            fv = {x["period"]: x["value"] for x in v["values"]}.get(target)
            if fv is not None and target in out_map:
                diffs.append(abs(fv - out_map[target]))
        payload = {
            "variable": var,
            "label": meta["label"],
            "unit": meta["unit"],
            "period_type": meta["period_type"],
            "outturn": [dict(o, as_of=today.isoformat()) for o in outturn],
            "outturn_note": vintage_outturn_note(var, payloads),
            "outturn_as_at_last_forecast": parsed["outturn_as_at_last_forecast"],
            "vintages": vintages,
            "latest_vintage": vintages[-1]["id"] if vintages else None,
            "summary": {
                "horizon": "the following calendar year"
                if meta["period_type"] == "calendar_year"
                else "the following financial year",
                "n_forecasts": len(diffs),
                "mean_abs_difference": _r(sum(diffs) / len(diffs), 3)
                if diffs
                else None,
                "excluded_periods": ["2020", "2021"]
                if meta["period_type"] == "calendar_year"
                else ["2020-21", "2021-22"],
                "since": "2010-06",
            },
            "reproduction_check": check,
            "source_files": var_files,
            "licence": "OGL-UK-3.0",
        }
        path = out_dir / "vintages" / f"{var}.json"
        if var == "gdp":
            payload.update(gdp_first_release(first_release, read_json(path), report))
        write_if_changed(path, payload, report, {"generated_at": now})
        summary[var] = payload["latest_vintage"]
        if var == "gdp":
            summary["gdp_level"] = build_gdp_level_vintages(
                vintages, payloads, files, var_files, out_dir, now, today, report
            )
    return summary


# --- OBR comparison table, HCI groups, calendar -------------------------------------------------


def build_obr_comparison(
    payloads: dict, efo: dict | None, out_dir: Path, now: str, report: Report
) -> None:
    if not efo:
        return
    rows = []

    def add(series_id, label, var, kind):
        p = payloads.get(series_id)
        if not p:
            return
        obs = [o for o in p["observations"] if o["value"] is not None]
        if not obs:
            return
        last = obs[-1]
        grid = periods.to_grid_month(last["period"], p["period_convention"])
        q = periods.quarter_of_month(grid)
        if kind == "quarter_average":
            # the latest complete calendar quarter of outturn
            months = {o["period"]: o["value"] for o in obs}
            q_end = periods.quarter_end_month(q)
            if q_end != grid:
                q = periods.add_quarters(q, -1)
                q_end = periods.quarter_end_month(q)
            vals = [months.get(periods.add_months(q_end, -k)) for k in range(3)]
            if None in vals:
                return
            outturn = sum(vals) / 3
            when = display.period_name(q, "quarter", "Q")
        elif kind == "lfs_quarter":
            # the LFS window that is a calendar quarter: dated by its middle month
            months = {o["period"]: o["value"] for o in obs}
            mid = periods.add_months(periods.quarter_end_month(q), -1)
            if mid not in months:
                q = periods.add_quarters(q, -1)
                mid = periods.add_months(periods.quarter_end_month(q), -1)
            if mid not in months:
                return
            outturn = months[mid]
            when = display.period_name(q, "quarter", "Q")
        else:  # quarterly series
            q = last["period"]
            outturn = last["value"]
            when = display.period_name(q, "quarter", "Q")
        forecast = efo[var]["quarters"].get(q)
        if forecast is None:
            return
        rows.append(
            {
                "measure": label,
                "series": series_id,
                "period": q,
                "period_name": when,
                "outturn": _r(outturn, 3),
                "forecast": _r(forecast, 3),
                "difference": _r(outturn - forecast, 3),
                "unit": "percent",
                "forecast_source": efo[var]["source"],
            }
        )

    add(
        "cpi",
        "CPI inflation, quarterly average of the 12-month rate",
        "cpi",
        "quarter_average",
    )
    add("unemp_rate", "Unemployment rate (16 and over)", "unemployment", "lfs_quarter")
    add("gdp_qoq", "Real GDP growth, quarter on quarter", "gdp", "quarter")
    psnb_row = None
    fytd = payloads.get("psnb_fytd")
    if fytd and efo.get("psnb"):
        last = [o for o in fytd["observations"] if o["value"] is not None][-1]
        fy = periods.fiscal_year_of_month(last["period"])
        full = efo["psnb"]["fiscal"].get(fy)
        if full is not None:
            psnb_row = {
                "measure": "Public sector net borrowing",
                "fiscal_year": fy,
                "year_to_date_to": last["period"],
                "year_to_date_name": f"April to {periods.describe_month(last['period'])}",
                "year_to_date_gbp_bn": _r(last["value"] / 1000, 3),
                "obr_full_year_gbp_bn": _r(full, 3),
                "share_of_forecast": _r(last["value"] / 1000 / full * 100, 1)
                if full
                else None,
                "forecast_source": efo["psnb"]["source"],
                "note": "Year to date against the OBR's full-year forecast; the OBR's monthly profile is not used (no verified source).",
            }
    payload = {
        "vintage": efo["vintage"],
        "publication": efo["publication"],
        "rows": rows,
        "psnb": psnb_row,
    }
    write_if_changed(
        out_dir / "obr_comparison.json", payload, report, {"generated_at": now}
    )


def build_hci_groups(
    fetched: dict[str, Fetched], out_dir: Path, now: str, report: Report
) -> None:
    f = fetched.get("hci_all")
    if not f or f.status != "ok" or "hci_groups" not in f.extra:
        return
    g = f.extra["hci_groups"]
    payload = dict(
        g,
        unit="percent",
        measure="Household Costs Indices, all items, 12-month rate",
        source={
            "publisher": "ONS",
            "dataset": "HCI for UK household groups, Table 1",
            "file": f.source_file,
            "licence": "OGL-UK-3.0",
        },
    )
    write_if_changed(
        out_dir / "hci_groups.json", payload, report, {"generated_at": now}
    )


# --- manifest ------------------------------------------------------------------------------


def build_manifest(
    registry: Registry,
    payloads: dict,
    heat: dict,
    vintages: dict,
    out_dir: Path,
    now: str,
    report: Report,
    force: bool = False,
    calendar: dict | None = None,
    checked: bool = False,
) -> bool:
    """manifest.json. ``updated`` moves when any data file changed; ``checked``
    moves on every online build (``checked=True``), changed or not."""
    from .calendar import latest_and_next

    acknowledged = load_acknowledged()

    flags = [
        dict(f, acknowledged=is_acknowledged(f, acknowledged)) for f in report.flags
    ]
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
            }
        )
    households = read_json(out_dir / "households.json")
    fiscal = read_json(out_dir / "fiscal_drag.json")
    previous = read_json(out_dir / "manifest.json") or {}
    data_changed = [c for c in report.changed if not c.endswith(NOT_DATA)]
    payload = {
        "product": "UK economy tracker",
        "country": "uk",
        "data_through": {t: v["data_through"] for t, v in heat.items()},
        "data_through_period": {t: v["data_through_period"] for t, v in heat.items()},
        "baseline": {
            "default": bl.DEFAULT_WINDOW,
            "windows": {w: {"start": a, "end": b} for w, (a, b) in bl.WINDOWS.items()},
            "sd_ddof": 1,
            "min_observations": bl.MIN_OBS,
            "clamp": bl.CLAMP,
        },
        "policyengine": {
            "version": policyengine_versions()["policyengine"],
            "policyengine_uk": policyengine_versions()["policyengine_uk"],
        },
        "sources": sources,
        "flags": flags,
        "vintages": vintages,
        "households": {"status": (households or {}).get("status", "missing")},
        "fiscal_drag": {"status": (fiscal or {}).get("status", "missing")},
        "files": {"excel": "all-data.xlsx", "csv": "all-data.csv.zip"},
        "excluded": registry.excluded,
    }
    latest_release, next_release = latest_and_next(calendar)
    payload["latest_release"] = latest_release
    payload["next_release"] = next_release
    same = previous.get("content_hash") == content_hash(payload)
    if not data_changed and not force and same and not checked:
        return False
    stamp = {
        "updated": now
        if data_changed or not previous
        else previous.get("updated", now),
        # an offline rebuild read no source, so it keeps the last check
        "checked": now if checked else previous.get("checked", now),
    }
    payload["content_hash"] = content_hash(payload)
    payload.update(stamp)
    (out_dir / "manifest.json").write_text(
        json.dumps(payload, indent=1, ensure_ascii=False) + "\n"
    )
    report.changed.append(str((out_dir / "manifest.json").relative_to(REPO_ROOT)))
    return True


def refresh_manifest_status(out_dir: Path = PUBLIC_DATA) -> None:
    """Update the households and fiscal-drag status in an existing manifest
    (those files are written by separate jobs)."""
    path = out_dir / "manifest.json"
    manifest = read_json(path)
    if manifest is None:
        return
    for key, name in (
        ("households", "households.json"),
        ("fiscal_drag", "fiscal_drag.json"),
    ):
        manifest[key] = {
            "status": (read_json(out_dir / name) or {}).get("status", "missing")
        }
    stamp = {k: manifest.pop(k) for k in ("updated", "checked") if k in manifest}
    manifest.pop("content_hash", None)
    manifest["content_hash"] = content_hash(manifest)
    manifest.update(stamp)
    path.write_text(json.dumps(manifest, indent=1, ensure_ascii=False) + "\n")


def build_all(
    registry: Registry,
    fetched: dict[str, Fetched],
    today: date,
    out_dir: Path = PUBLIC_DATA,
    calendar: dict | None = None,
    now: str | None = None,
    checked: bool = False,
) -> Report:
    """Build every output. ``checked``: this run read the sources (an online
    build), so manifest.checked moves to now even when no data changed."""
    from . import export

    now = now or datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    report = Report()
    out_dir.mkdir(parents=True, exist_ok=True)
    payloads = build_series(registry, fetched, today, now, out_dir, report)
    heat = build_heatmaps(registry, payloads, out_dir, now, report)
    efo = None
    try:
        efo = latest_efo()
    except Exception as error:  # noqa: BLE001
        report.errors.append(f"OBR EFO tables: {error}")
    build_dials(registry, payloads, efo, out_dir, now, report)
    vintages = {}
    try:
        vintages = build_vintages(
            payloads,
            efo,
            out_dir,
            now,
            today,
            report,
            first_release=fetched.get(GDP_FIRST_RELEASE),
        )
    except Exception as error:  # noqa: BLE001
        report.errors.append(f"forecast vintages: {error}")
    build_obr_comparison(payloads, efo, out_dir, now, report)
    build_hci_groups(fetched, out_dir, now, report)
    from .modal_fiscal_drag import write_pending

    write_pending(out_dir / "fiscal_drag.json")
    if calendar is not None:
        from .calendar import assign_status

        assign_status(
            calendar,
            payloads,
            datetime.fromisoformat(now.replace("Z", "+00:00")),
            previous=read_json(out_dir / "calendar.json"),
            latest_vintage=(vintages or {}).get("gdp"),
        )
        write_if_changed(
            out_dir / "calendar.json", calendar, report, {"generated_at": now}
        )
    if [c for c in report.changed if not c.endswith(NOT_DATA)] or not (
        out_dir / "all-data.xlsx"
    ).exists():
        export.write_all_data(registry, payloads, out_dir, now, report)
    build_manifest(
        registry,
        payloads,
        heat,
        vintages,
        out_dir,
        now,
        report,
        calendar=calendar
        if calendar is not None
        else read_json(out_dir / "calendar.json"),
        checked=checked,
    )
    return report
