"""FRED (Federal Reserve Bank of St. Louis) ``fredgraph.csv``, keyless, for the
Chicago Fed National Activity Index alone: the Bank's own page and workbook
ended in April 2026 when checked on 27 December 2026. FRED's terms
(fred.stlouisfed.org/legal) bar storing its content without consent, so add
no series here: read each from its publisher.

A body that is not the expected CSV (FRED sometimes answers a script with a
bot-check page) fails the series.
"""

from __future__ import annotations

import csv
import io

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


def fetch(fetcher, series_id: str) -> list[dict]:
    text = fetcher.get_text(URL.format(id=series_id), max_age=6 * 3600)
    try:
        rows = parse(text, series_id)
    except FetchError:
        fetcher._cache_path(URL.format(id=series_id)).unlink(missing_ok=True)
        raise
    return [{"period": d[:7], "value": v, "label": None} for d, v in rows]
