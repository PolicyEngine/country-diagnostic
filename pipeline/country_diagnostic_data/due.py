"""Should this scheduled refresh run? (the first step of refresh-data.yml)

Standard library only, so the workflow can call it before installing
anything: ``PYTHONPATH=pipeline python3 -m country_diagnostic_data.due``.

``SLOTS`` maps each cron line of the workflow to its country and kind. Each
local run time has one cron for winter and one for summer (UTC); the gate
drops the firing that is out of season or not needed, on that country's own
clock (the UK and the US change theirs on different dates).

- A daily slot runs once a day, at the first firing at or after the
  country's ``daily_from``: 07:20 in the UK, 06:40 US Eastern. The other
  firing that day is skipped.
- A release slot (weekdays, shortly after the publishers' release times)
  runs only if public/data/<country>/calendar.json lists a release today
  whose time has passed and that the dashboard does not hold yet. Releases
  the calendar marks as not tracked (US retail sales without a Census key)
  never trigger a run.
- A manual run (workflow_dispatch) always runs, for the country chosen
  (``COUNTRY``: uk, us or both; uk if none is given).

Writes ``run``, ``reason``, ``first_of_day`` and ``matrix`` to
$GITHUB_OUTPUT when set. ``matrix`` lists the countries to refresh, as JSON
for the refresh job's strategy. ``first_of_day`` is true when
manifest.checked is not from today (that country's date), so a run that
finds no new data may still commit the day's "checked" stamp.
"""

from __future__ import annotations

import json
import os
import sys
from datetime import date, datetime, time, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

UK = ZoneInfo("Europe/London")
ET = ZoneInfo("America/New_York")
DAILY_CRON = "20 6,7 * * *"
DAILY_FROM = time(7, 0)
US_DAILY_CRON = "40 10,11 * * *"
COUNTRIES = {
    "uk": {"tz": UK, "tz_name": "UK", "daily_from": DAILY_FROM},
    "us": {"tz": ET, "tz_name": "ET", "daily_from": time(6, 30)},
}
# cron line -> (country, kind); the same lines as in refresh-data.yml
SLOTS = {
    DAILY_CRON: ("uk", "daily"),
    "5 6,7 * * 1-5": ("uk", "release"),  # 07:05
    "30 6,7 * * 1-5": ("uk", "release"),  # 07:30
    "0 8,9 * * 1-5": ("uk", "release"),  # 09:00
    "35 8,9 * * 1-5": ("uk", "release"),  # 09:35
    "0 9,10 * * 1-5": ("uk", "release"),  # 10:00
    "0 11,12 * * 1-5": ("uk", "release"),  # 12:00
    "0 12,13 * * 1-5": ("uk", "release"),  # 13:00
    US_DAILY_CRON: ("us", "daily"),  # 06:40 ET
    "45 12,13 * * 1-5": ("us", "release"),  # 08:45 ET
    "20 14,15 * * 1-5": ("us", "release"),  # 10:20 ET
    "20 18,19 * * 1-5": ("us", "release"),  # 14:20 ET
}
ROOT = Path(__file__).resolve().parents[2]


def _load(path: Path) -> dict:
    try:
        return json.loads(path.read_text())
    except (OSError, ValueError):
        return {}


def _release_at(r: dict, tz: ZoneInfo = UK) -> datetime | None:
    if not r.get("time"):
        return None
    hh, mm = (int(x) for x in r["time"].split(":"))
    return datetime.combine(date.fromisoformat(r["date"]), time(hh, mm), tz)


def first_of_day(manifest: dict, now: datetime, tz: ZoneInfo = UK) -> bool:
    checked = manifest.get("checked")
    if not checked:
        return True
    when = datetime.fromisoformat(checked.replace("Z", "+00:00")).astimezone(tz)
    return when.date() < now.astimezone(tz).date()


def decide(
    schedule: str | None, now: datetime, calendar: dict, manifest: dict
) -> tuple[bool, str]:
    """Whether the firing of cron line ``schedule`` should run, given the
    calendar and manifest of the country it belongs to."""
    if not schedule:
        return True, "manual run"
    country, kind = SLOTS.get(schedule, ("uk", "release"))
    tz, tz_name = COUNTRIES[country]["tz"], COUNTRIES[country]["tz_name"]
    daily_from = COUNTRIES[country]["daily_from"]
    local = now.astimezone(tz)
    if kind == "daily":
        if local.time() < daily_from:
            return (
                False,
                f"daily slot fired at {local:%H:%M} {tz_name}, before {daily_from:%H:%M}",
            )
        if not first_of_day(manifest, now, tz):
            return False, "daily check already done today"
        return True, "daily check"
    due = [
        r
        for r in calendar.get("releases") or []
        if r.get("date") == local.date().isoformat()
        and _release_at(r, tz) is not None
        and _release_at(r, tz) <= local
        and r.get("status") not in ("in_dashboard", "not_tracked")
        and r.get("tracked", True)
    ]
    if not due:
        return False, "no release due now that the dashboard lacks"
    return True, "release due: " + ", ".join(
        f"{r['publisher']} {r['label']} {r['time']}" for r in due
    )


def countries_for(schedule: str | None, chosen: str | None) -> list[str]:
    """The countries a firing is for: its slot's, or the one picked by hand."""
    if schedule:
        return [SLOTS.get(schedule, ("uk", "release"))[0]]
    chosen = (chosen or "uk").strip().lower()
    if chosen == "both":
        return list(COUNTRIES)
    if chosen not in COUNTRIES:
        raise SystemExit(f"unknown country {chosen!r}: use uk, us or both")
    return [chosen]


def main(argv: list[str] | None = None) -> int:
    argv = sys.argv[1:] if argv is None else argv
    schedule = (os.environ.get("SCHEDULE") or (argv[0] if argv else "")).strip()
    now = datetime.now(timezone.utc)
    if os.environ.get("NOW"):
        now = datetime.fromisoformat(os.environ["NOW"])
    matrix, reasons, firsts = [], [], []
    for country in countries_for(schedule or None, os.environ.get("COUNTRY")):
        data = ROOT / "public" / "data" / country
        calendar, manifest = (
            _load(data / "calendar.json"),
            _load(data / "manifest.json"),
        )
        run, reason = decide(schedule or None, now, calendar, manifest)
        first = first_of_day(manifest, now, COUNTRIES[country]["tz"])
        reasons.append(f"{country}: {reason}")
        firsts.append(first)
        if run:
            matrix.append({"country": country, "first_of_day": first})
    out_lines = {
        "run": str(bool(matrix)).lower(),
        "first_of_day": str(any(firsts)).lower(),
        "matrix": json.dumps(matrix, separators=(",", ":")),
        "reason": "; ".join(reasons),
    }
    print(
        f"run={out_lines['run']} first_of_day={out_lines['first_of_day']} "
        f"matrix={out_lines['matrix']} ({out_lines['reason']})"
    )
    out = os.environ.get("GITHUB_OUTPUT")
    if out:
        with open(out, "a") as f:
            f.writelines(f"{k}={v}\n" for k, v in out_lines.items())
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
