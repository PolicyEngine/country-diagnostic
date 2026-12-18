"""Bureau of Economic Analysis NIPA flat files (keyless).

``NipaDataM.txt`` and ``NipaDataQ.txt`` hold every NIPA series by code:
``%SeriesCode,Period,Value`` with periods like ``2026M10`` and ``2026Q3`` and
values with thousands separators. Each file is about 37 MB, so the cache
keeps it for 12 hours.
"""

from __future__ import annotations

import csv
import io

URL = "https://apps.bea.gov/national/Release/TXT/NipaData{freq}.txt"


def parse(text: str, wanted: set[str]) -> dict[str, list[dict]]:
    out: dict[str, list[dict]] = {w: [] for w in wanted}
    reader = csv.reader(io.StringIO(text))
    next(reader, None)
    for row in reader:
        if len(row) < 3 or row[0] not in wanted:
            continue
        period = row[1]
        if "M" in period:
            y, m = period.split("M")
            p = f"{y}-{int(m):02d}"
        elif "Q" in period:
            y, q = period.split("Q")
            p = f"{y}-Q{int(q)}"
        else:
            continue
        raw = row[2].replace(",", "").strip()
        try:
            value = float(raw)
        except ValueError:
            value = None
        out[row[0]].append({"period": p, "value": value, "label": None})
    for v in out.values():
        v.sort(key=lambda o: o["period"])
    return out


def fetch(fetcher, freq: str, wanted: set[str]) -> dict[str, list[dict]]:
    text = fetcher.get_text(URL.format(freq=freq), max_age=12 * 3600)
    return parse(text, wanted)
