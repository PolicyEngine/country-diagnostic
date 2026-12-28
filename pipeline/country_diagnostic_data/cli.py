"""Command line: ``uv run country-diagnostic-data <command>``.

fetch       download every source into the local cache and print a status table
build       fetch (cache allowing) and write public/data
validate    the CI checks: schema, sanity-bounds, stale-data, data-only
households  benefit uprating and triple lock (needs the 'households' extra)
reviews     the hand-kept dates and amounts due a check, and CBO's repos
"""

from __future__ import annotations

import argparse
import json
import sys
from datetime import date, datetime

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


def cmd_build_us(args) -> int:
    """The US files (public/data/us) from CBO's repos at pinned commits."""
    from .paths import US_PUBLIC_DATA
    from .sources.cbo import CboDataError
    from .us.cli import add_stale
    from .us_build import build_us

    fetcher = Fetcher(max_age=args.max_age, offline=args.offline)
    try:
        report = build_us(fetcher)
    except CboDataError as error:
        # Nothing was written. In the refresh workflow (--summary) the committed
        # files stay and the run goes on; anywhere else it is an error.
        if args.summary and (US_PUBLIC_DATA / "cbo_baseline_changes.json").exists():
            print("STALE CBO files (the committed ones are kept):", error)
            add_stale(args.summary, {"CBO budget files": str(error)})
            return 0
        print("ERROR", error)
        return 1
    print(f"{len(report.changed)} file(s) changed")
    for path in report.changed:
        print("  ", path)
    return 0


def cmd_build(args) -> int:
    if getattr(args, "country", "uk") == "us":
        return cmd_build_us(args)
    from .build import FIRST_RELEASE_NAME, build_all, read_json
    from .calendar import build_calendar
    from .fetch import add_first_published, fetch_all
    from .us.cli import not_updated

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
        fetcher,
        today,
        previous=read_json(PUBLIC_DATA / "calendar.json"),
        registry=r,
    )
    # an online run checked the sources: manifest.checked moves even if
    # nothing changed (the refresh workflow commits that at most once a day)
    report = build_all(r, fetched, today, calendar=calendar, checked=not args.offline)
    summary = {
        "changed": report.changed,
        "errors": report.errors,
        "flags": report.flags,
        "new_observations": report.new_observations,
        "failed_sources": {
            k: v["error"] for k, v in report.statuses.items() if v["status"] == "failed"
        },
        # everything the dashboard still shows from an earlier run, failed
        # fetches included: refresh-data.yml opens an issue for these
        "stale_sources": not_updated(r, report.statuses, calendar),
        "notes": report.notes,
    }
    # not a registry series, so its problems come as notes
    for note in report.notes:
        name, _, why = note.partition(": ")
        if name == FIRST_RELEASE_NAME:
            summary["stale_sources"][name] = why
    if args.summary:
        with open(args.summary, "w") as f:
            json.dump(summary, f, indent=1)
    print(
        f"{len(report.changed)} file(s) changed; {len(report.errors)} error(s); {len(report.flags)} flag(s)"
    )
    for e in report.errors:
        print("ERROR", e)
    for n in report.notes:
        print("NOTE", n)
    for k, v in summary["failed_sources"].items():
        print("FAILED", k, v)
    for k, v in summary["stale_sources"].items():
        print("STALE", k, v)
    return 1 if report.errors else 0


def cmd_validate(args) -> int:
    from . import validate

    checks = args.check or validate.ALL_CHECKS
    now = datetime.fromisoformat(args.now) if args.now else None
    return validate.run(
        checks,
        today=_today(args.today),
        base_ref=args.base_ref,
        strict=True if args.strict else None,
        now=now,
        report=args.report,
    )


def cmd_households(args) -> int:
    from . import households

    households.build(today=_today(args.today), offline=args.offline)
    from .modal_fiscal_drag import write_partial

    write_partial(_today(args.today))  # the part of fiscal drag that needs no Modal
    return 0


def cmd_refresh_commit(args) -> int:
    """Print (and write to $GITHUB_OUTPUT) what this refresh changed: kind
    (data | checked | none) and the commit message."""
    import os

    from . import refresh

    paths = refresh.changed_paths()
    kind = refresh.kind(paths, args.country)
    msg = refresh.message(paths, _today(args.today).isoformat(), args.country)
    print(f"kind={kind}")
    print(f"message={msg}")
    out = os.environ.get("GITHUB_OUTPUT")
    if out:
        with open(out, "a") as f:
            f.write(f"kind={kind}\nmessage={msg}\n")
    return 0


def cmd_reviews(args) -> int:
    """Print what is due a check by hand. With --body, also write it to a file
    for the issue; $GITHUB_OUTPUT gets needed=true|false."""
    import os

    from . import reviews

    result = reviews.review(_today(args.today))
    text = reviews.markdown(result)
    print(text, end="")
    if args.body:
        with open(args.body, "w") as f:
            f.write(text)
    out = os.environ.get("GITHUB_OUTPUT")
    if out:
        with open(out, "a") as f:
            f.write(f"needed={'true' if result.needed else 'false'}\n")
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
                "--country",
                choices=["uk", "us"],
                default="uk",
                help="uk (default) or us (CBO's repos -> public/data/us)",
            )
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
    p.add_argument("--now", help="override now (ISO 8601 with offset)")
    p.add_argument(
        "--strict",
        action="store_true",
        help="stale-data: apply the data-change rules even with no data diff (refresh workflow)",
    )
    p.add_argument(
        "--report",
        help="write a JSON summary: blocking failures, releases not yet in the dashboard, warnings",
    )
    p.set_defaults(fn=cmd_validate)
    p = sub.add_parser("refresh-commit")
    p.add_argument("--country", choices=["uk", "us"], default="uk")
    p.add_argument("--today")
    p.set_defaults(fn=cmd_refresh_commit)
    p = sub.add_parser("households")
    p.add_argument("--today")
    p.add_argument("--offline", action="store_true")
    p.set_defaults(fn=cmd_households)
    p = sub.add_parser("reviews")
    p.add_argument("--today", help="override today's date (YYYY-MM-DD)")
    p.add_argument("--body", help="write the issue's text here (review-due workflow)")
    p.set_defaults(fn=cmd_reviews)
    from .us.cli import register as register_us

    register_us(sub)
    args = parser.parse_args(argv)
    return args.fn(args)


if __name__ == "__main__":
    sys.exit(main())
