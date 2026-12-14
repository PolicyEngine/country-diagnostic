"""Command line: ``uv run country-diagnostic-data <command>``.

fetch       download every source into the local cache and print a status table
build       fetch (cache allowing) and write public/data
validate    the CI checks: schema, sanity-bounds, stale-data, data-only
households  benefit uprating and triple lock (needs the 'households' extra)
"""

from __future__ import annotations

import argparse
import json
import sys
from datetime import date

from . import registry as reg
from .http import Fetcher
from .paths import PUBLIC_DATA


def _today(value: str | None) -> date:
    return date.fromisoformat(value) if value else date.today()


def cmd_fetch(args) -> int:
    from .fetch import fetch_all

    r = reg.load()
    fetcher = Fetcher(max_age=args.max_age, offline=args.offline)
    only = set(args.only.split(",")) if args.only else None
    fetched = fetch_all(r, fetcher, _today(args.today), only)
    failed = 0
    for sid, f in sorted(fetched.items()):
        last = f.observations[-1] if f.observations else {}
        print(
            f"{f.status:7} {sid:28} {last.get('period', '-'):9} {last.get('value', '')!s:>12} {f.error or ''}"
        )
        failed += f.status != "ok"
    print(f"{len(fetched) - failed} ok, {failed} failed")
    return 0


def cmd_build(args) -> int:
    from .build import build_all, read_json
    from .calendar import build_calendar
    from .fetch import add_first_published, fetch_all

    r = reg.load()
    today = _today(args.today)
    fetcher = Fetcher(max_age=args.max_age, offline=args.offline)
    fetched = fetch_all(r, fetcher, today)
    previous = {
        s.id: read_json(PUBLIC_DATA / "series" / f"{s.id}.json") for s in r.series
    }
    add_first_published(r, fetched, fetcher, previous)
    # offline, the fetcher reads the cache; on a miss the previous ONS dates are kept
    calendar = build_calendar(
        fetcher, today, previous=read_json(PUBLIC_DATA / "calendar.json")
    )
    report = build_all(r, fetched, today, calendar=calendar)
    summary = {
        "changed": report.changed,
        "errors": report.errors,
        "flags": report.flags,
        "new_observations": report.new_observations,
        "failed_sources": {
            k: v["error"] for k, v in report.statuses.items() if v["status"] == "failed"
        },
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
    for k, v in summary["stale_sources"].items():
        print("STALE", k, v)
    return 1 if report.errors else 0


def cmd_validate(args) -> int:
    from . import validate

    checks = args.check or validate.ALL_CHECKS
    return validate.run(checks, today=_today(args.today), base_ref=args.base_ref)


def cmd_households(args) -> int:
    from . import households

    households.build(today=_today(args.today), offline=args.offline)
    return 0


def cmd_pr_body(args) -> int:
    """Markdown for the data-refresh PR from a build summary."""
    s = json.load(open(args.summary))
    lines = [
        "Automated data refresh. Merges itself when every required check passes.",
        "",
    ]
    new = s.get("new_observations") or {}
    lines.append(
        f"**New observations:** {sum(len(v) for v in new.values())} in {len(new)} series"
    )
    for sid, ps in sorted(new.items()):
        lines.append(f"- `{sid}`: {', '.join(ps[-6:])}")
    revisions = [f for f in s.get("flags", []) if f["kind"] == "revision"]
    others = [f for f in s.get("flags", []) if f["kind"] != "revision"]
    lines += ["", f"**Revisions above threshold:** {len(revisions)}"]
    lines += [f"- `{f['series']}` {f['period']}: {f['detail']}" for f in revisions]
    lines += [
        "",
        f"**Review flags (block auto-merge until acknowledged):** {len(others)}",
    ]
    lines += [
        f"- `{f['series']}` {f['kind']} {f['period']}: {f['detail']}" for f in others
    ]
    for key, title in (
        ("stale_sources", "Stale sources"),
        ("failed_sources", "Failed fetches (previous values kept)"),
    ):
        items = s.get(key) or {}
        lines += ["", f"**{title}:** {len(items)}"]
        lines += [f"- `{k}`: {v}" for k, v in sorted(items.items())]
    if s.get("errors"):
        lines += ["", "**Errors:**"] + [f"- {e}" for e in s["errors"]]
    print("\n".join(lines))
    return 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="country-diagnostic-data")
    sub = parser.add_subparsers(dest="command", required=True)
    for name, fn in (("fetch", cmd_fetch), ("build", cmd_build)):
        p = sub.add_parser(name)
        p.add_argument(
            "--offline", action="store_true", help="use the local cache only"
        )
        p.add_argument(
            "--max-age", type=float, default=3 * 3600, help="cache lifetime in seconds"
        )
        if name == "fetch":
            p.add_argument("--only", help="comma-separated series ids")
        p.add_argument("--today", help="override today's date (YYYY-MM-DD)")
        if name == "build":
            p.add_argument(
                "--summary",
                help="write a JSON run summary here (used by the refresh workflow)",
            )
        p.set_defaults(fn=fn)
    p = sub.add_parser("validate")
    p.add_argument(
        "--check",
        action="append",
        help="schema | sanity-bounds | stale-data | data-only (default: all but data-only)",
    )
    p.add_argument(
        "--base-ref",
        default="origin/main",
        help="git ref to compare against (stale-data, data-only)",
    )
    p.add_argument("--today")
    p.set_defaults(fn=cmd_validate)
    p = sub.add_parser("pr-body")
    p.add_argument("--summary", required=True)
    p.set_defaults(fn=cmd_pr_body)
    p = sub.add_parser("households")
    p.add_argument("--today")
    p.add_argument("--offline", action="store_true")
    p.set_defaults(fn=cmd_households)
    args = parser.parse_args(argv)
    return args.fn(args)


if __name__ == "__main__":
    sys.exit(main())
