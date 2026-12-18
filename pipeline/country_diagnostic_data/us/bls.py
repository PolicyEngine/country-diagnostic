"""Bureau of Labor Statistics: the public data API and the flat files.

API (PLAN-US.md section 9):

- With ``BLS_API_KEY``: v2, 50 series and 20 years a query.
- Without it: v1, 25 series and 10 years a query, 25 queries a day. The
  scheduled run asks only for the last two years and the build appends
  them to the committed history; a first run (no committed file) backfills
  from ``BACKFILL_FROM`` in 10-year windows.
- A v2 call refused for a bad key falls back to v1 with a note.

Values of ``"-"`` (October 2025 CPI: "Data unavailable due to the 2025
lapse in appropriations") become ``None``; some series (the household
survey) simply have no row for that month.

Flat files (``download.bls.gov/pub/time.series``) carry the full CPI-U and
CPI-W history with annual averages (M13); the Households tab uses them.
They answer scripts that send an identifying User-Agent.
"""

from __future__ import annotations

import os
from datetime import date

from ..http import FetchError

API_V1 = "https://api.bls.gov/publicAPI/v1/timeseries/data/"
API_V2 = "https://api.bls.gov/publicAPI/v2/timeseries/data/"
FLAT = "https://download.bls.gov/pub/time.series/{survey}/{survey}.data.{file}"
BACKFILL_FROM = 2007  # 12-month changes from 2008; the 2010-19 window needs 2009
LIMITS = {"v1": {"series": 25, "years": 10}, "v2": {"series": 50, "years": 20}}
SHUTDOWN_NOTE = "Data unavailable due to the 2025 lapse in appropriations"


def _period(year: str, period: str) -> tuple[str | None, str]:
    """BLS period codes -> our period. M13 (annual average) and Q05 are
    returned as ('YYYY', 'annual')."""
    if period.startswith("M") and period != "M13":
        return f"{year}-{period[1:]}", "M"
    if period.startswith("Q") and period != "Q05":
        return f"{year}-Q{int(period[1:])}", "Q"
    if period in ("M13", "Q05", "A01"):
        return year, "A"
    return None, ""


def _value(raw: str) -> float | None:
    raw = (raw or "").strip().replace(",", "")
    if raw in ("", "-", "(NA)"):
        return None
    try:
        return float(raw)
    except ValueError:
        return None


def parse_api_series(series: dict) -> tuple[list[dict], dict[str, float | None]]:
    """(monthly or quarterly observations, annual averages) from one API
    series object, oldest first."""
    obs, annual = [], {}
    for row in series.get("data", []):
        period, kind = _period(row["year"], row["period"])
        if period is None:
            continue
        value = _value(row.get("value", ""))
        notes = [
            f.get("text") for f in row.get("footnotes") or [] if f and f.get("text")
        ]
        if kind == "A":
            annual[period] = value
            continue
        item = {"period": period, "value": value, "label": None}
        if value is None and notes:
            item["note"] = "; ".join(notes)
        obs.append(item)
    obs.sort(key=lambda o: o["period"])
    return obs, annual


def _chunks(items: list, n: int):
    for i in range(0, len(items), n):
        yield items[i : i + n]


def windows(start: int, end: int, years: int) -> list[tuple[int, int]]:
    out = []
    y = start
    while y <= end:
        out.append((y, min(end, y + years - 1)))
        y += years
    return out


def fetch_api(
    fetcher,
    series_ids: list[str],
    start_year: int,
    end_year: int,
    notes: list[str],
) -> dict[str, dict]:
    """{series_id: API series object (data merged across windows)}."""
    key = (os.environ.get("BLS_API_KEY") or "").strip()
    version = "v2" if key else "v1"
    out: dict[str, dict] = {}

    def run(version: str) -> None:
        lim = LIMITS[version]
        for a, b in windows(start_year, end_year, lim["years"]):
            for chunk in _chunks(series_ids, lim["series"]):
                body = {"seriesid": chunk, "startyear": str(a), "endyear": str(b)}
                cache_body = dict(body, api=version)
                if version == "v2":
                    body = dict(body, registrationkey=key, annualaverage=True)
                url = API_V2 if version == "v2" else API_V1
                try:
                    data = fetcher.post_json(url, body, cache_body=cache_body)
                    if data.get("status") != "REQUEST_SUCCEEDED":
                        fetcher.post_cache_path(url, cache_body).unlink(missing_ok=True)
                        raise FetchError(
                            f"BLS {version}: {data.get('status')}: {' '.join(data.get('message') or [])[:200]}"
                        )
                except FetchError as error:
                    # The day's quota can run out part-way. Keep the series that
                    # did come (the headline ones are asked for first), unless
                    # this is a backfill, which must be whole or not at all.
                    if version == "v1" and out and (a, b) == (start_year, end_year):
                        notes.append(f"BLS: {len(out)} of {len(series_ids)} series")
                        missing = [i for i in series_ids if i not in out]
                        out.update({i: {"error": str(error)} for i in missing})
                        return
                    raise
                for s in data["Results"]["series"]:
                    cur = out.setdefault(
                        s["seriesID"], {"seriesID": s["seriesID"], "data": []}
                    )
                    cur["data"].extend(s.get("data", []))

    try:
        run(version)
    except FetchError as error:
        if version != "v2":
            raise
        notes.append(f"BLS v2 refused the key ({error}); fell back to v1")
        out.clear()
        run("v1")
    return out


def parse_flat(text: str, wanted: set[str]) -> dict[str, tuple[list[dict], dict]]:
    """A BLS flat file (tab-separated: series_id year period value footnote)."""
    rows: dict[str, list[dict]] = {}
    for line in text.splitlines()[1:]:
        parts = [p.strip() for p in line.split("\t")]
        if len(parts) < 4 or parts[0] not in wanted:
            continue
        rows.setdefault(parts[0], []).append(
            {"year": parts[1], "period": parts[2], "value": parts[3], "footnotes": []}
        )
    return {sid: parse_api_series({"data": data}) for sid, data in rows.items()}


def fetch_flat(fetcher, survey: str, file: str, wanted: set[str]):
    text = fetcher.get_text(FLAT.format(survey=survey, file=file), max_age=24 * 3600)
    return parse_flat(text, wanted)


def default_window(today: date, has_history: bool) -> tuple[int, int]:
    if has_history:
        return today.year - 1, today.year
    return BACKFILL_FROM, today.year
