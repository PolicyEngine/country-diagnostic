"""US commands, registered on the main CLI as ``us-fetch``, ``us-build``,
``us-households`` and ``us-validate``."""

from __future__ import annotations

import json
from datetime import date, datetime
from pathlib import Path


def _today(value: str | None) -> date:
    return date.fromisoformat(value) if value else date.today()


def add_stale(summary: str | None, stale: dict[str, str]) -> None:
    """Add sources to the ``stale_sources`` of the run summary us-build wrote
    (the refresh workflow lists them in the US stale-data issue)."""
    if not summary or not stale:
        return
    path = Path(summary)
    data = json.loads(path.read_text()) if path.exists() else {}
    data.setdefault("stale_sources", {}).update(stale)
    path.write_text(json.dumps(data, indent=1))


def not_updated(registry, statuses: dict, calendar: dict) -> dict[str, str]:
    """{source: why} for everything kept from an earlier run: series whose
    fetch failed or whose data are overdue, the forecast files and the
    release calendars. Series of one publisher that failed for one reason
    (a BLS quota) make one entry."""
    publisher = {s.id: s.source.get("publisher") for s in registry.series}
    groups: dict[tuple, list[str]] = {}
    for sid, v in statuses.items():
        if v["status"] in ("failed", "stale"):
            why = v["error"] or "an input series was not updated"
            groups.setdefault((publisher.get(sid) or sid, why), []).append(sid)
    out = {}
    for (source, why), ids in groups.items():
        if len(ids) > 3:
            key = f"{source} ({len(ids)} series)"
            out[key if key not in out else f"{key}: {ids[0]} and others"] = why
        else:
            out.update({i: why for i in ids})
    for name, st in (calendar.get("source_status") or {}).items():
        if st.startswith("failed"):
            out[f"release calendar: {name}"] = st
    # the UK calendar keeps one status for each of its two publishers
    for name in ("ONS", "GOV.UK"):
        st = calendar.get(f"{name.lower().replace('.', '')}_status") or ""
        if st.startswith("failed"):
            out[f"release calendar: {name}"] = st
    return out


def cmd_fetch(args) -> int:
    from .fetch import fetch_all
    from .http import USFetcher
    from .registry import load

    notes: list[str] = []
    fetcher = USFetcher(max_age=args.max_age, offline=args.offline)
    only = set(args.only.split(",")) if args.only else None
    fetched = fetch_all(load(), fetcher, _today(args.today), only, notes)
    bad = 0
    for sid, f in sorted(fetched.items()):
        if sid.startswith("_"):
            continue
        last = next(
            (o for o in reversed(f.observations) if o.get("value") is not None), {}
        )
        print(
            f"{f.status:15} {sid:26} {last.get('period', '-'):9} {last.get('value', '')!s:>14} {f.error or ''}"
        )
        bad += f.status not in ("ok", "skipped_no_key")
    for n in notes:
        print("NOTE", n)
    print(
        f"{sum(1 for k, f in fetched.items() if not k.startswith('_') and f.status == 'ok')} ok, {bad} failed"
    )
    return 0


def cmd_build(args) -> int:
    from ..build import read_json
    from .build import build_all
    from .calendar import build_calendar
    from .fetch import fetch_all
    from .http import USFetcher
    from .paths import US_DATA
    from .registry import load

    registry = load()
    today = _today(args.today)
    fetcher = USFetcher(max_age=args.max_age, offline=args.offline)
    notes: list[str] = []
    fetched = fetch_all(registry, fetcher, today, None, notes)
    calendar = build_calendar(
        fetcher, today, previous=read_json(US_DATA / "calendar.json")
    )
    report = build_all(
        registry,
        fetched,
        today,
        fetcher=fetcher,
        calendar=calendar,
        now=args.now,
        checked=not args.offline,
        notes=notes,
    )
    summary = {
        "changed": report.changed,
        "errors": report.errors,
        "flags": report.flags,
        "new_observations": report.new_observations,
        "failed_sources": {
            k: v["error"] for k, v in report.statuses.items() if v["status"] == "failed"
        },
        "skipped_no_key": sorted(
            k for k, v in report.statuses.items() if v["status"] == "skipped_no_key"
        ),
        # everything the dashboard still shows from an earlier run
        "stale_sources": not_updated(registry, report.statuses, calendar),
        "notes": report.notes,
    }
    if args.summary:
        with open(args.summary, "w") as f:
            json.dump(summary, f, indent=1)
    print(
        f"{len(report.changed)} file(s) changed; {len(report.errors)} error(s); {len(report.flags)} flag(s)"
    )
    for e in report.errors:
        print("ERROR", e)
    for k, v in summary["failed_sources"].items():
        print("FAILED", k, v)
    for k in summary["skipped_no_key"]:
        print("SKIPPED (no key)", k)
    for k, v in summary["stale_sources"].items():
        print("STALE", k, v)
    for n in report.notes:
        print("NOTE", n)
    return 1 if report.errors else 0


def cmd_households(args) -> int:
    from . import households

    report = households.build(today=_today(args.today), offline=args.offline)
    add_stale(args.summary, {k: v["error"] for k, v in report.statuses.items()})
    return 0


def cmd_validate(args) -> int:
    from . import validate

    return validate.run(
        args.check or validate.ALL_CHECKS,
        today=_today(args.today),
        base_ref=args.base_ref,
        strict=True if args.strict else None,
        now=datetime.fromisoformat(args.now) if args.now else None,
        report=args.report,
    )


def register(sub) -> None:
    for name, fn in (("us-fetch", cmd_fetch), ("us-build", cmd_build)):
        p = sub.add_parser(name, help=f"US: {name[3:]} (public/data/us)")
        p.add_argument(
            "--offline", action="store_true", help="use the local cache only"
        )
        p.add_argument(
            "--max-age", type=float, default=3 * 3600, help="cache lifetime in seconds"
        )
        p.add_argument("--today", help="override today's date (YYYY-MM-DD)")
        if name == "us-fetch":
            p.add_argument("--only", help="comma-separated series ids")
        else:
            p.add_argument("--summary", help="write a JSON run summary here")
            p.add_argument("--now", help="override now (YYYY-MM-DDTHH:MM:SSZ)")
        p.set_defaults(fn=fn)
    p = sub.add_parser(
        "us-households",
        help="US: Social Security COLA, indexing, example family, frozen thresholds",
    )
    p.add_argument("--today")
    p.add_argument("--offline", action="store_true")
    p.add_argument("--summary", help="add sources not updated to this run summary")
    p.set_defaults(fn=cmd_households)
    p = sub.add_parser(
        "us-validate", help="US: schema, sanity-bounds, stale-data on public/data/us"
    )
    p.add_argument(
        "--check", action="append", help="schema | sanity-bounds | stale-data"
    )
    p.add_argument("--base-ref", default="origin/main")
    p.add_argument("--today")
    p.add_argument("--now", help="override now (ISO 8601 with offset)")
    p.add_argument("--strict", action="store_true")
    p.add_argument("--report")
    p.set_defaults(fn=cmd_validate)
