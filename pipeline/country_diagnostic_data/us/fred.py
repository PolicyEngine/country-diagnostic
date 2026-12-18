"""FRED (Federal Reserve Bank of St. Louis) ``fredgraph.csv``, keyless, for
series whose publisher has no machine-readable file we can use:

- Census M3 (durable goods and core capital goods orders and shipments):
  the Census time-series API needs a key and the M3 export returns nothing
  to a script;
- Department of Labor weekly claims, seasonally adjusted national totals
  (``oui.doleta.gov``'s ``ar539.csv`` is by state and not seasonally
  adjusted);
- Atlanta Fed sticky- and flexible-price CPI (the Bank's workbook path is a
  404) and the Cleveland Fed 16% trimmed-mean CPI (no file found);
- the Chicago Fed National Activity Index (the Bank's workbook ended in
  April 2026 when checked on 18 December 2026).

Each id is its own request; a body that is not the expected CSV (FRED
sometimes answers a script with a bot-check page) fails that series only.
Weekly series are averaged into calendar months; only completed months are
kept.
"""

from __future__ import annotations

import csv
import io
from datetime import date

from ..http import FetchError

URL = "https://fred.stlouisfed.org/graph/fredgraph.csv?id={id}"


def parse(text: str, series_id: str) -> list[tuple[str, float]]:
    """[(YYYY-MM-DD, value)] from a fredgraph CSV; '.' (missing) skipped."""
    head = text.lstrip()[:200]
    if not head.startswith(("observation_date", "DATE")) or series_id not in head:
        raise FetchError(f"FRED {series_id}: not a fredgraph CSV")
    out = []
    reader = csv.reader(io.StringIO(text))
    next(reader, None)
    for r in reader:
        if len(r) < 2:
            continue
        try:
            out.append((r[0].strip(), float(r[1])))
        except ValueError:
            continue
    return out


def to_monthly(rows: list[tuple[str, float]], how: str, today: date) -> list[dict]:
    """Monthly observations: ``first`` keeps one value per month (monthly
    series), ``mean`` averages the weeks ending in each completed month."""
    by: dict[str, list[float]] = {}
    for d, v in rows:
        by.setdefault(d[:7], []).append(v)
    current = f"{today.year}-{today.month:02d}"
    out = []
    for m, vs in sorted(by.items()):
        if how == "mean":
            if m >= current:
                continue
            out.append(
                {
                    "period": m,
                    "value": round(sum(vs) / len(vs), 3),
                    "label": f"average of {len(vs)} weekly figures",
                }
            )
        else:
            out.append({"period": m, "value": vs[0], "label": None})
    return out


def fetch(fetcher, series_id: str, how: str, today: date) -> list[dict]:
    text = fetcher.get_text(URL.format(id=series_id), max_age=6 * 3600)
    try:
        rows = parse(text, series_id)
    except FetchError:
        fetcher._cache_path(URL.format(id=series_id)).unlink(missing_ok=True)
        raise
    return to_monthly(rows, how, today)
