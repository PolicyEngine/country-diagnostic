"""Census Bureau economic indicators API (EITS), behind ``CENSUS_API_KEY``.

Without the key the series are skipped before any request (manifest status
``skipped_no_key``). The category and data-type codes below follow the
Census EITS documentation and are checked on the first keyed run: a
response with no matching rows fails that series, not the run.
"""

from __future__ import annotations

import os

URL = (
    "https://api.census.gov/data/timeseries/eits/{program}"
    "?get=cell_value,data_type_code,category_code,seasonally_adj,time_slot_id"
    "&time=from+2007&key={key}"
)


def key() -> str | None:
    return (os.environ.get("CENSUS_API_KEY") or "").strip() or None


def parse(rows: list[list], category: str, data_type: str) -> list[dict]:
    header = rows[0]
    ix = {h: i for i, h in enumerate(header)}
    out = []
    for r in rows[1:]:
        if (
            r[ix["category_code"]] == category
            and r[ix["data_type_code"]] == data_type
            and r[ix["seasonally_adj"]] == "yes"
        ):
            try:
                v = float(r[ix["cell_value"]])
            except (TypeError, ValueError):
                v = None
            out.append({"period": r[ix["time"]][:7], "value": v, "label": None})
    return sorted(out, key=lambda o: o["period"])


def fetch(fetcher, program: str, category: str, data_type: str) -> list[dict]:
    rows = fetcher.get_json(URL.format(program=program, key=key()), max_age=6 * 3600)
    return parse(rows, category, data_type)
