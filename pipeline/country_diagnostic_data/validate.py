"""The CI checks on public/data (``country-diagnostic-data validate``).

Each check is one required status check on a data-refresh PR:

schema         every file in public/data validates against schemas/*.schema.json
sanity-bounds  calendar.json has an upcoming ONS release for each tracked topic,
               hard bounds (post-2010 values), unacknowledged review flags in the
               manifest (|z| > 6 newly reached, jumps > 5 baseline SDs, revisions,
               consistency), DZLS = -J5II, triple lock = DWP, OBR reader
               reproduction check, OBR file hashes
stale-data     no series moves backwards against the base ref, and every source
               that is stale today says so in its file. The second part fails only
               when the branch (or the working tree) changes public/data, as a
               data-refresh PR does; on a code PR it is a warning, so a late
               source never blocks code changes
data-only      the branch changes nothing outside public/data
"""

from __future__ import annotations

import json
import subprocess
from datetime import date, datetime, time, timezone
from pathlib import Path

from jsonschema import Draft202012Validator

from . import periods
from . import registry as reg
from .paths import OBR_INPUTS, PUBLIC_DATA, REPO_ROOT, SCHEMAS_DIR, US_PUBLIC_DATA

ALL_CHECKS = ["schema", "sanity-bounds", "stale-data"]
DATA_PREFIX = "public/data/"

SCHEMA_FOR = {
    "manifest.json": "manifest",
    "dials.json": "dials",
    "calendar.json": "calendar",
    "households.json": "households",
    "fiscal_drag.json": "fiscal_drag",
    "obr_comparison.json": "obr_comparison",
    "hci_groups.json": "hci_groups",
}
DIR_SCHEMA = {"series": "series", "heatmap": "heatmap", "vintages": "vintages"}
BINARY = {"all-data.xlsx", "all-data.csv.zip"}
# The US files (public/data/us), each with its own schema where its shape
# differs from the UK file of the same name
US_SCHEMA_FOR = {
    "manifest.json": "us_manifest",
    "cbo_baseline_changes.json": "cbo_baseline_changes",
}
US_REQUIRED = [
    "manifest.json",
    "cbo_baseline_changes.json",
    "vintages/deficit.json",
    "vintages/deficit_debt.json",
]


def _schema(name: str) -> Draft202012Validator:
    return Draft202012Validator(
        json.loads((SCHEMAS_DIR / f"{name}.schema.json").read_text())
    )


def check_schema(
    data_dir: Path = PUBLIC_DATA, us_dir: Path | None = US_PUBLIC_DATA
) -> list[str]:
    """Every UK file (and, unless ``us_dir`` is None, every US file) against
    its schema."""
    errors = []
    validators: dict[str, Draft202012Validator] = {}
    for path in sorted(data_dir.rglob("*")):
        if path.is_dir():
            continue
        rel = path.relative_to(data_dir)
        if rel.as_posix() in BINARY:
            continue
        if path.suffix != ".json":
            errors.append(f"{rel}: unexpected file in public/data")
            continue
        name = SCHEMA_FOR.get(rel.as_posix()) or (
            DIR_SCHEMA.get(rel.parts[0]) if len(rel.parts) == 2 else None
        )
        if name is None:
            errors.append(f"{rel}: no schema for this file")
            continue
        v = validators.setdefault(name, _schema(name))
        for e in sorted(
            v.iter_errors(json.loads(path.read_text())),
            key=lambda e: list(e.absolute_path),
        )[:5]:
            errors.append(
                f"{rel}: {'/'.join(map(str, e.absolute_path))}: {e.message[:200]}"
            )
    for required in ["manifest.json", "dials.json", "calendar.json", *BINARY]:
        if not (data_dir / required).exists():
            errors.append(f"{required}: missing")
    if us_dir is not None and us_dir.exists():
        errors += [f"us/{e}" for e in check_us_schema(us_dir, validators)]
    return errors


def check_us_schema(
    data_dir: Path = US_PUBLIC_DATA, validators: dict | None = None
) -> list[str]:
    """The US public-finances files (public/data/us) against their schemas."""
    errors = []
    validators = {} if validators is None else validators
    for path in sorted(data_dir.rglob("*")):
        if path.is_dir():
            continue
        rel = path.relative_to(data_dir)
        # Only the public-finances files: every other US file belongs to
        # country-diagnostic-data us-validate (schemas/us)
        if rel.as_posix() not in US_SCHEMA_FOR and not (
            rel.parts[0] == "vintages" and rel.stem.startswith("deficit")
        ):
            continue
        name = US_SCHEMA_FOR.get(rel.as_posix()) or "vintages"
        v = validators.setdefault(name, _schema(name))
        for e in sorted(
            v.iter_errors(json.loads(path.read_text())),
            key=lambda e: list(e.absolute_path),
        )[:5]:
            errors.append(
                f"{rel}: {'/'.join(map(str, e.absolute_path))}: {e.message[:200]}"
            )
    for required in US_REQUIRED:
        if not (data_dir / required).exists():
            errors.append(f"{required}: missing")
    return errors


def _load(path: Path):
    return json.loads(path.read_text()) if path.exists() else None


def check_calendar(
    data_dir: Path = PUBLIC_DATA, today: date | None = None
) -> list[str]:
    """The next-releases strip: every tracked ONS topic (CPI, labour market,
    GDP, public finances) has a release in the window, and the last fetch did
    not come back without them."""
    from .calendar import missing_core_topics

    cal = _load(data_dir / "calendar.json")
    if cal is None:
        return ["calendar.json missing"]
    errors = [
        f"calendar.json: no upcoming ONS release for {topic}"
        for topic in missing_core_topics(
            cal.get("releases") or [], today or date.today()
        )
    ]
    if "ONS returned no upcoming releases" in (cal.get("ons_status") or ""):
        errors.append(f"calendar.json: {cal['ons_status']}")
    return errors


def check_sanity(data_dir: Path = PUBLIC_DATA, obr_dir: Path = OBR_INPUTS) -> list[str]:
    from .build import HARD_BOUNDS_FROM, Report, consistency_checks, sign_check
    from .sources.obr import sha256

    errors = []
    r = reg.load()
    payloads = {}
    for s in r.series:
        p = _load(data_dir / "series" / f"{s.id}.json")
        if p is None:
            errors.append(f"{s.id}: series file missing")
            continue
        payloads[s.id] = p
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
    errors += check_calendar(data_dir)
    rep = Report()
    sign_check(payloads, rep)
    consistency_checks(payloads, rep)
    errors += rep.errors
    errors += [
        f"{f['series']} {f['period']}: consistency: {f['detail']}" for f in rep.flags
    ]
    manifest = _load(data_dir / "manifest.json") or {}
    for f in manifest.get("flags", []):
        if not f.get("acknowledged"):
            errors.append(
                f"review flag {f['kind']} on {f['series']} {f['period']}: {f['detail']} (acknowledge in pipeline/config/acknowledged_flags.yaml once checked)"
            )
    hh = _load(data_dir / "households.json")
    if hh and hh.get("status") == "ok":
        cur = hh["triple_lock"]["current"]
        if (
            cur.get("new_state_pension_after_dwp") is not None
            and abs(
                cur["new_state_pension_after_computed"]
                - cur["new_state_pension_after_dwp"]
            )
            > 1e-9
        ):
            errors.append(
                f"triple lock: computed £{cur['new_state_pension_after_computed']} != DWP £{cur['new_state_pension_after_dwp']}"
            )
    if hh and hh.get("status") == "ok":
        from .households import family_errors

        errors += family_errors(hh["benefit_uprating"].get("example_family"))
    errors += fiscal_drag_errors(data_dir)
    for vpath in sorted((data_dir / "vintages").glob("*.json")):
        check = (_load(vpath) or {}).get("reproduction_check")
        if check and not check["passed"]:
            errors.append(
                f"{vpath.name}: EFO reader does not reproduce the forecasts database ({check})"
            )
    obr_manifest = _load(obr_dir / "MANIFEST.json") or {"files": []}
    for f in obr_manifest["files"]:
        path = obr_dir / f["name"]
        if not path.exists():
            errors.append(
                f"data_inputs/obr/{f['name']}: listed in MANIFEST.json but missing"
            )
        elif sha256(path) != f["sha256"]:
            errors.append(
                f"data_inputs/obr/{f['name']}: sha256 differs from MANIFEST.json"
            )
    return errors


def household_warnings(data_dir: Path = PUBLIC_DATA) -> list[str]:
    """Where a published 2027-28 rate and policyengine-uk's differ (the
    published one is shown)."""
    hh = _load(data_dir / "households.json") or {}
    items = ((hh.get("benefit_uprating") or {}).get("dwp_comparison") or {}).get(
        "items"
    ) or []
    return [
        f"households.json: {i['label']} is £{i['dwp']:,.2f} as published, £{i['policyengine']:,.2f} in policyengine-uk"
        for i in items
        if not i["matches"]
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


def touches_data(base_ref: str | None) -> bool:
    """Whether the branch changes public/data against ``base_ref``: committed
    changes since the merge base, uncommitted ones and new files (the refresh
    workflow runs the checks before it commits). With no base ref (a local
    run) the strict rule applies."""
    if not base_ref:
        return True
    merge_base = _git("merge-base", base_ref, "HEAD").strip()
    changed = _git("diff", "--name-only", merge_base).splitlines()
    changed += _git(
        "ls-files", "--others", "--exclude-standard", DATA_PREFIX
    ).splitlines()
    return any(path.startswith(DATA_PREFIX) for path in changed)


def check_stale(
    today: date,
    base_ref: str | None,
    data_dir: Path = PUBLIC_DATA,
    strict: bool = True,
) -> tuple[list[str], list[str]]:
    """Returns (errors, warnings). A series moving backwards is always an
    error; a series stale today whose file says ok is an error when
    ``strict`` (the branch changes public/data) and a warning otherwise."""
    from .build import staleness

    errors, warnings = [], []
    r = reg.load()
    for s in r.series:
        p = _load(data_dir / "series" / f"{s.id}.json")
        if p is None:
            continue
        if base_ref:
            old = _at_ref(base_ref, f"public/data/uk/series/{s.id}.json")
            if old and old.get("data_through") and p.get("data_through"):
                f = "F" if s.frequency == "F" else None
                if periods.sort_key(p["data_through"], f) < periods.sort_key(
                    old["data_through"], f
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
                    + (
                        ""
                        if strict
                        else " (code PR: warning only; the next data refresh marks it)"
                    )
                )
    return errors, warnings


def check_releases(now: datetime, data_dir: Path = PUBLIC_DATA) -> list[dict]:
    """Releases the dashboard still does not hold 24 hours (their
    ``alert_after_hours``) after they came out."""
    from .calendar import awaiting_overdue

    return awaiting_overdue(_load(data_dir / "calendar.json"), now)


def check_data_only(base_ref: str) -> list[str]:
    """Nothing outside public/data changed against ``base_ref``: committed
    changes since the merge base, uncommitted ones and new files (the refresh
    workflow runs this before it commits)."""
    merge_base = _git("merge-base", base_ref, "HEAD").strip()
    changed = [
        line for line in _git("diff", "--name-only", merge_base).splitlines() if line
    ]
    changed += [
        line
        for line in _git("ls-files", "--others", "--exclude-standard").splitlines()
        if line
    ]
    return [
        f"{path}: changed outside public/data"
        for path in changed
        if not path.startswith(DATA_PREFIX)
    ]


def run(
    checks: list[str],
    today: date,
    base_ref: str | None,
    strict: bool | None = None,
    now: datetime | None = None,
    report: Path | None = None,
) -> int:
    """Run the checks; exit code 1 if any fails. ``strict`` forces the strict
    stale-data rules (the refresh workflow); by default they apply when the
    branch changes public/data. ``report`` writes a JSON summary that tells
    blocking failures apart from releases the dashboard has not caught up
    with (those fail stale-data but must not stop a refresh from landing)."""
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
            errors = check_sanity()
            warnings += household_warnings()
        elif check == "stale-data":
            ref = base_ref if _ref_exists(base_ref) else None
            hard = touches_data(ref) if strict is None else strict
            errors, warnings = check_stale(today, ref, strict=hard)
            overdue = check_releases(now)
            # only the refresh job (--strict) fails on a late release; on a
            # PR it is a warning, so CI does not go red with the clock
            if strict:
                awaiting = overdue
            else:
                warnings += [
                    _release_text(r)
                    + " (warning; the refresh job runs this check with --strict)"
                    for r in overdue
                ]
        elif check == "data-only":
            errors = check_data_only(base_ref)
        else:
            raise SystemExit(f"unknown check {check!r}")
        print(f"{check}: {'FAIL' if errors or awaiting else 'ok'}")
        for e in errors:
            print(f"::error title={check}::{e}")
        for r in awaiting:
            print(
                f"::error title={check} (release not in the dashboard)::{_release_text(r)}"
            )
        for w in warnings:
            print(f"::warning title={check}::{w}")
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


def _release_text(r: dict) -> str:
    when = r["date"] + (f" {r['time']}" if r.get("time") else "")
    return (
        f"{r['publisher']} {r['label']} ({when} UK) was released more than 24 hours "
        f"ago and the dashboard does not hold it yet: {', '.join(r.get('series') or []) or 'forecast vintages'}"
    )


def _ref_exists(ref: str | None) -> bool:
    if not ref:
        return False
    try:
        _git("rev-parse", "--verify", "--quiet", ref)
        return True
    except subprocess.CalledProcessError:
        return False


def fiscal_drag_errors(data_dir: Path = PUBLIC_DATA) -> list[str]:
    """fiscal_drag.json thresholds: indices match the £ values, years run on
    without a gap, and the CPI-uprated counterfactual is never below the
    legislated threshold."""
    fd = _load(data_dir / "fiscal_drag.json") or {}
    rows = fd.get("thresholds") or []
    if not rows:
        return []
    out = []
    base = rows[0]
    years = [int(r["year"][:4]) for r in rows]
    if years != list(range(years[0], years[0] + len(years))):
        out.append(f"fiscal_drag.json: threshold years have a gap ({years})")
    for r in rows:
        for key, gbp in (
            ("personal_allowance", "personal_allowance_gbp"),
            ("higher_rate", "higher_rate_gbp"),
        ):
            if abs(r[key] - r[gbp] / base[gbp] * 100) > 0.01:
                out.append(
                    f"fiscal_drag.json {r['year']}: {key} index does not match £{r[gbp]:,.0f}"
                )
    legislated = {r["year"]: r for r in rows}
    for c in (fd.get("counterfactual_thresholds") or {}).get("by_year") or []:
        r = legislated.get(c["year"])
        if r and (
            c["personal_allowance_gbp"] < r["personal_allowance_gbp"]
            or c["higher_rate_gbp"] < r["higher_rate_gbp"]
        ):
            out.append(
                f"fiscal_drag.json {c['year']}: CPI-uprated threshold below the legislated one"
            )
    return out
