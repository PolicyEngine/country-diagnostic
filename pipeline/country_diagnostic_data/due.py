"""Should this scheduled refresh run? (the first step of refresh-data.yml)

Standard library only, so the workflow can call it before installing
anything: ``PYTHONPATH=pipeline python3 -m country_diagnostic_data.due``.

- The daily slot (cron ``DAILY_CRON``, 06:20 and 07:20 UTC) runs once a day,
  at the first firing at or after 07:00 UK time (07:20 UK in both GMT and
  BST). The other firing that day is skipped.
- The release slots (weekdays, shortly after 07:00, 09:30 and 12:00 UK) run
  only if public/data/uk/calendar.json lists a release today whose time has
  passed and that the dashboard does not hold yet.
- A manual run (workflow_dispatch) always runs.

Writes ``run``, ``reason`` and ``first_of_day`` to $GITHUB_OUTPUT when set.
``first_of_day`` is true when manifest.checked is not from today (UK), so a
run that finds no new data may still commit the day's "checked" stamp.
"""

from __future__ import annotations

import json
import os
import sys
from datetime import date, datetime, time, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

UK = ZoneInfo("Europe/London")
DAILY_CRON = "20 6,7 * * *"
DAILY_FROM = time(7, 0)
ROOT = Path(__file__).resolve().parents[2]


def _load(path: Path) -> dict:
    try:
        return json.loads(path.read_text())
    except (OSError, ValueError):
        return {}


def _release_at(r: dict) -> datetime | None:
    if not r.get("time"):
        return None
    hh, mm = (int(x) for x in r["time"].split(":"))
    return datetime.combine(date.fromisoformat(r["date"]), time(hh, mm), UK)


def first_of_day(manifest: dict, now: datetime) -> bool:
    checked = manifest.get("checked")
    if not checked:
        return True
    when = datetime.fromisoformat(checked.replace("Z", "+00:00")).astimezone(UK)
    return when.date() < now.astimezone(UK).date()


def decide(
    schedule: str | None, now: datetime, calendar: dict, manifest: dict
) -> tuple[bool, str]:
    uk_now = now.astimezone(UK)
    if not schedule:
        return True, "manual run"
    if schedule == DAILY_CRON:
        if uk_now.time() < DAILY_FROM:
            return False, f"daily slot fired at {uk_now:%H:%M} UK, before 07:00"
        if not first_of_day(manifest, now):
            return False, "daily check already done today"
        return True, "daily check"
    due = [
        r
        for r in calendar.get("releases") or []
        if r.get("date") == uk_now.date().isoformat()
        and _release_at(r) is not None
        and _release_at(r) <= uk_now
        and r.get("status") != "in_dashboard"
    ]
    if not due:
        return False, "no release due now that the dashboard lacks"
    return True, "release due: " + ", ".join(
        f"{r['publisher']} {r['label']} {r['time']}" for r in due
    )


def main(argv: list[str] | None = None) -> int:
    argv = sys.argv[1:] if argv is None else argv
    schedule = os.environ.get("SCHEDULE") or (argv[0] if argv else "")
    now = datetime.now(timezone.utc)
    if os.environ.get("NOW"):
        now = datetime.fromisoformat(os.environ["NOW"])
    data = ROOT / "public" / "data" / "uk"
    calendar, manifest = _load(data / "calendar.json"), _load(data / "manifest.json")
    run, reason = decide(schedule.strip() or None, now, calendar, manifest)
    first = first_of_day(manifest, now)
    print(f"run={str(run).lower()} first_of_day={str(first).lower()} ({reason})")
    out = os.environ.get("GITHUB_OUTPUT")
    if out:
        with open(out, "a") as f:
            f.write(f"run={str(run).lower()}\n")
            f.write(f"first_of_day={str(first).lower()}\n")
            f.write(f"reason={reason}\n")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
