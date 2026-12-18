"""US commands, registered on the main CLI as ``us-fetch``, ``us-build``,
``us-households`` and ``us-validate``."""

from __future__ import annotations

import json
from datetime import date


def _today(value: str | None) -> date:
    return date.fromisoformat(value) if value else date.today()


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
        "stale_sources": {
            k: v["error"] for k, v in report.statuses.items() if v["status"] == "stale"
        },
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

    households.build(today=_today(args.today), offline=args.offline)
    return 0


def cmd_validate(args) -> int:
    from . import validate

    return validate.run(
        args.check or validate.ALL_CHECKS,
        today=_today(args.today),
        base_ref=args.base_ref,
        strict=True if args.strict else None,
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
        p.set_defaults(fn=fn)
    p = sub.add_parser(
        "us-households",
        help="US: Social Security COLA, indexing, example family, frozen thresholds",
    )
    p.add_argument("--today")
    p.add_argument("--offline", action="store_true")
    p.set_defaults(fn=cmd_households)
    p = sub.add_parser(
        "us-validate", help="US: schema, sanity-bounds, stale-data on public/data/us"
    )
    p.add_argument(
        "--check", action="append", help="schema | sanity-bounds | stale-data"
    )
    p.add_argument("--base-ref", default="origin/main")
    p.add_argument("--today")
    p.add_argument("--strict", action="store_true")
    p.add_argument("--report")
    p.set_defaults(fn=cmd_validate)
