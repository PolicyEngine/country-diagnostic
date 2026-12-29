"""The US data checks (``country-diagnostic-data us-validate``), mirroring
the UK ones on public/data/us:

schema         every file validates against schemas/us/*.schema.json
sanity-bounds  hard bounds (post-2010 values), unacknowledged review flags,
               an upcoming BLS CPI and jobs release in the calendar (a
               warning if that calendar could not be read this run), the
               COLA rule against the COLAs SSA published, the example
               family's rows against its net income; a warning where a
               published amount and policyengine-us differ
stale-data     no series moves backwards against the base ref, and no file
               loses data it had there (``check_lost``); a series stale
               today says so in its file (strict on a data change)
"""

from __future__ import annotations

import json
import subprocess
from datetime import date, datetime, time, timezone
from pathlib import Path

from jsonschema import Draft202012Validator

from .. import periods
from ..build import staleness
from . import published
from .paths import REPO_ROOT, US_DATA, US_SCHEMAS_DIR
from .registry import load
from .vintages import PUBLISHED

ALL_CHECKS = ["schema", "sanity-bounds", "stale-data"]
PREFIX = "public/data/us/"
SCHEMA_FOR = {
    "manifest.json": "manifest",
    "dials.json": "dials",
    "calendar.json": "calendar",
    "households.json": "households",
    "frozen_thresholds.json": "frozen_thresholds",
}
DIR_SCHEMA = {"series": "series", "heatmap": "heatmap", "vintages": "vintages"}
BINARY = {"all-data.xlsx", "all-data.csv.zip"}
# files other modules write into public/data/us (the CBO build, build --country us)
FOREIGN_PREFIXES = ("cbo", "forecast_comparison", "public_finances")
HARD_BOUNDS_FROM = "2010"
# COLAs SSA announced (ssa.gov/oact/cola/colaseries.html), payable from January of the year
PUBLISHED_COLAS = {
    2012: 3.6,
    2013: 1.7,
    2014: 1.5,
    2015: 1.7,
    2016: 0.0,
    2017: 0.3,
    2018: 2.0,
    2019: 2.8,
    2020: 1.6,
    2021: 1.3,
    2022: 5.9,
    2023: 8.7,
    2024: 3.2,
    2025: 2.5,
    2026: 2.8,
}


def _load(path: Path):
    return json.loads(path.read_text()) if path.exists() else None


def check_schema(data_dir: Path = US_DATA) -> list[str]:
    errors: list[str] = []
    validators: dict[str, Draft202012Validator] = {}
    registry_ids = {s.id for s in load().series}
    for path in sorted(data_dir.rglob("*")):
        if path.is_dir():
            continue
        rel = path.relative_to(data_dir)
        if rel.as_posix() in BINARY:
            continue
        name = SCHEMA_FOR.get(rel.as_posix()) or (
            DIR_SCHEMA.get(rel.parts[0]) if len(rel.parts) == 2 else None
        )
        if name == "series" and path.stem not in registry_ids:
            continue  # a series file another module writes (public finances)
        if name is None:
            if rel.parts[0].startswith(FOREIGN_PREFIXES) or rel.name.startswith(
                FOREIGN_PREFIXES
            ):
                continue
            errors.append(f"us/{rel}: no schema for this file")
            continue
        if name == "heatmap" and path.stem not in load().heatmap_tabs:
            continue  # a heat map another module writes
        if name == "vintages" and path.stem.startswith("deficit"):
            continue
        schema_path = US_SCHEMAS_DIR / f"{name}.schema.json"
        if not schema_path.exists():
            errors.append(f"us/{rel}: schema {schema_path.name} missing")
            continue
        v = validators.setdefault(
            name, Draft202012Validator(json.loads(schema_path.read_text()))
        )
        for e in sorted(
            v.iter_errors(json.loads(path.read_text())),
            key=lambda e: list(e.absolute_path),
        )[:5]:
            errors.append(
                f"us/{rel}: {'/'.join(map(str, e.absolute_path))}: {e.message[:200]}"
            )
    for required in ["manifest.json", "dials.json", "calendar.json", *BINARY]:
        if not (data_dir / required).exists():
            errors.append(f"us/{required}: missing")
    return errors


def check_sanity(data_dir: Path = US_DATA, today: date | None = None) -> list[str]:
    today = today or date.today()
    errors = []
    r = load()
    for s in r.series:
        p = _load(data_dir / "series" / f"{s.id}.json")
        if p is None:
            if s.extra.get("requires_key"):
                continue
            errors.append(f"{s.id}: series file missing")
            continue
        if s.hard_bounds:
            lo, hi = s.hard_bounds
            bad = [
                o
                for o in p["observations"]
                if o["value"] is not None
                and o["period"] >= HARD_BOUNDS_FROM
                and not lo <= o["value"] <= hi
            ]
            if bad:
                errors.append(
                    f"{s.id}: {len(bad)} value(s) outside hard bounds [{lo}, {hi}], e.g. {bad[-1]['period']} = {bad[-1]['value']}"
                )
    manifest = _load(data_dir / "manifest.json") or {}
    for f in manifest.get("flags", []):
        if not f.get("acknowledged"):
            errors.append(
                f"review flag {f['kind']} on {f['series']} {f['period']}: {f['detail']} (acknowledge in pipeline/config/us/acknowledged_flags.yaml once checked)"
            )
    cal = _load(data_dir / "calendar.json") or {}
    ahead = {
        x["label"]
        for x in cal.get("releases", [])
        if x["publisher"] == "BLS" and x["date"] >= today.isoformat()
    }
    # a calendar that could not be read is a warning (calendar_warnings): its
    # releases are kept, and the daily run still brings in the data
    if not (cal.get("source_status") or {}).get("bls", "").startswith("failed"):
        for need in ("Consumer Price Index", "Employment Situation"):
            if need not in ahead:
                errors.append(f"calendar.json: no upcoming BLS {need} release")
    hh = _load(data_dir / "households.json")
    if hh:
        errors += published.family_errors(hh.get("example_family"))
        colas = PUBLISHED_COLAS | {
            y: e["cola_percent"] for y, e in (published.load().get("ssa") or {}).items()
        }
        for h in hh["social_security"]["history"]:
            known = colas.get(h["year"])
            if known is not None and abs(known - h["cola_percent"]) > 1e-9:
                errors.append(
                    f"COLA {h['year']}: the rule gives {h['cola_percent']}% but SSA's is {known}%"
                )
    return errors


def calendar_warnings(data_dir: Path = US_DATA) -> list[str]:
    cal = _load(data_dir / "calendar.json") or {}
    return [
        f"calendar.json: {name} calendar {st}"
        for name, st in (cal.get("source_status") or {}).items()
        if st.startswith("failed")
    ]


def _git(*args: str) -> str:
    return subprocess.run(
        ["git", *args], cwd=REPO_ROOT, capture_output=True, text=True, check=True
    ).stdout


def _at_ref(ref: str, rel: str):
    try:
        return json.loads(_git("show", f"{ref}:{rel}"))
    except (subprocess.CalledProcessError, json.JSONDecodeError):
        return None


def _ref_exists(ref: str | None) -> bool:
    if not ref:
        return False
    try:
        _git("rev-parse", "--verify", "--quiet", ref)
        return True
    except subprocess.CalledProcessError:
        return False


def touches_data(base_ref: str | None) -> bool:
    if not base_ref:
        return True
    merge_base = _git("merge-base", base_ref, "HEAD").strip()
    changed = _git("diff", "--name-only", merge_base).splitlines()
    changed += _git("ls-files", "--others", "--exclude-standard", PREFIX).splitlines()
    return any(p.startswith(PREFIX) for p in changed)


MAX_LOST_SHARE = 0.02  # of a series' observations, before it counts as lost


def _values(payload: dict | None) -> int:
    return sum(o["value"] is not None for o in (payload or {}).get("observations", []))


def _rows(tab: dict | None) -> dict[str, int]:
    """{series id: cells with a value} of a heat map."""
    return {
        r["series"]: sum(c["value"] is not None for c in r["cells"])
        for g in (tab or {}).get("groups", [])
        for r in g["rows"]
    }


def check_lost(base_ref: str, data_dir: Path = US_DATA) -> list[str]:
    """Data on ``base_ref`` that is gone now: a series file, part of a
    series' history, a heat-map row or its values, a dial, forecast
    vintages, or a section of the Households tab. A failed source must keep
    what was committed; this catches a build that did not."""

    def old(rel: str) -> dict | None:
        return _at_ref(base_ref, PREFIX + rel)

    errors = []
    r = load()
    ids = {s.id for s in r.series}
    for s in r.series:
        rel = f"series/{s.id}.json"
        before = _values(old(rel))
        now = _values(_load(data_dir / rel))
        if now < before * (1 - MAX_LOST_SHARE):
            errors.append(f"{s.id}: {before} observations on {base_ref}, {now} now")
    for tab in r.heatmap_tabs:
        before, now = (
            old(f"heatmap/{tab}.json"),
            _load(data_dir / f"heatmap/{tab}.json"),
        )
        rows = _rows(now)
        lost = [
            sid
            for sid, cells in _rows(before).items()
            if sid in ids and cells and not rows.get(sid)
        ]
        if lost:
            errors.append(f"heatmap {tab}: no values now for {', '.join(lost)}")
    before, now = (
        {d["id"] for d in (x or {}).get("dials", [])}
        for x in (old("dials.json"), _load(data_dir / "dials.json"))
    )
    dials = {s.dial for s in r.series if s.dial}
    errors += [
        f"dials.json: the {d} dial is gone" for d in sorted((before - now) & dials)
    ]
    for name in _git("ls-tree", "--name-only", base_ref, PREFIX + "vintages/").split():
        rel = name.removeprefix(PREFIX)
        if Path(rel).stem.removesuffix("_spf") not in PUBLISHED:
            continue  # no longer published
        before, now = old(rel) or {}, _load(data_dir / rel) or {}
        for key in ("vintages", "outturn"):
            if len(now.get(key) or []) < len(before.get(key) or []):
                errors.append(f"{rel}: fewer {key} than on {base_ref}")

    before, now = (
        old("households.json") or {},
        _load(data_dir / "households.json") or {},
    )
    for at in (
        ("example_family", "rows"),
        ("social_security", "history"),
        ("social_security", "ssi", "rows"),
        ("indexing", "chained_vs_cpi_u", "path"),
        ("indexing", "poverty_guidelines", "rows"),
        ("indexing", "snap", "rows"),
        ("indexing", "irs", "rows"),
    ):
        a, b = before, now
        for key in at:
            a, b = (a or {}).get(key), (b or {}).get(key)
        if len(b or []) < len(a or []):
            errors.append(
                f"households.json: {'/'.join(at)} has {len(b or [])} rows, {len(a)} on {base_ref}"
            )
    name = "frozen_thresholds.json"
    if len((_load(data_dir / name) or {}).get("thresholds") or []) < len(
        (old(name) or {}).get("thresholds") or []
    ):
        errors.append(f"{name}: fewer thresholds than on {base_ref}")
    return errors


def check_stale(
    today: date, base_ref: str | None, data_dir: Path = US_DATA, strict: bool = True
) -> tuple[list[str], list[str]]:
    errors, warnings = [], []
    for s in load().series:
        p = _load(data_dir / "series" / f"{s.id}.json")
        if p is None:
            continue
        if base_ref:
            old = _at_ref(base_ref, f"{PREFIX}series/{s.id}.json")
            if old and old.get("data_through") and p.get("data_through"):
                if periods.sort_key(p["data_through"]) < periods.sort_key(
                    old["data_through"]
                ):
                    errors.append(
                        f"{s.id}: data_through moved backwards ({old['data_through']} on {base_ref} -> {p['data_through']})"
                    )
        if p["status"] == "ok":
            status, note = staleness(
                s, p.get("data_through"), p.get("release") or {}, None, today
            )
            if status == "stale":
                (errors if strict else warnings).append(
                    f"{s.id}: stale today ({note}) but its file says status ok"
                )
    return errors, warnings


def run(
    checks: list[str],
    today: date,
    base_ref: str | None,
    strict: bool | None = None,
    now: datetime | None = None,
    report: str | None = None,
) -> int:
    from .calendar import awaiting_overdue

    now = now or (
        datetime.now(timezone.utc)
        if today == date.today()
        else datetime.combine(today, time(23, 59), timezone.utc)
    )
    failed = False
    summary = {"blocking": [], "awaiting_releases": [], "warnings": []}
    for check in checks:
        warnings: list[str] = []
        awaiting: list[dict] = []
        if check == "schema":
            errors = check_schema()
        elif check == "sanity-bounds":
            errors = check_sanity(today=today)
            warnings = calendar_warnings()
            warnings += published.differences(_load(US_DATA / "households.json") or {})
        elif check == "stale-data":
            ref = base_ref if _ref_exists(base_ref) else None
            hard = touches_data(ref) if strict is None else strict
            errors, warnings = check_stale(today, ref, strict=hard)
            if ref:
                (errors if hard else warnings).extend(check_lost(ref))
            overdue = awaiting_overdue(_load(US_DATA / "calendar.json"), now)
            if strict:
                awaiting = overdue
            else:
                warnings += [
                    f"{r['publisher']} {r['label']} ({r['date']} ET) is not in the dashboard 24 hours after release (warning)"
                    for r in overdue
                ]
        else:
            raise SystemExit(f"unknown check {check!r}")
        print(f"us {check}: {'FAIL' if errors or awaiting else 'ok'}")
        for e in errors:
            print(f"::error title=us {check}::{e}")
        for r in awaiting:
            print(
                f"::error title=us {check} (release not in the dashboard)::{r['publisher']} {r['label']} {r['date']}"
            )
        for w in warnings:
            print(f"::warning title=us {check}::{w}")
        failed |= bool(errors or awaiting)
        summary["blocking"] += [f"{check}: {e}" for e in errors]
        summary["awaiting_releases"] += [
            {
                k: r.get(k)
                for k in (
                    "id",
                    "label",
                    "publisher",
                    "date",
                    "time",
                    "series",
                    "source",
                )
            }
            for r in awaiting
        ]
        summary["warnings"] += [f"{check}: {w}" for w in warnings]
    if report:
        Path(report).write_text(json.dumps(summary, indent=1) + "\n")
    return 1 if failed else 0
