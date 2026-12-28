"""Census Bureau economic indicators API (EITS), behind ``CENSUS_API_KEY``.

Without the key the series are skipped before any request (manifest status
``skipped_no_key``). The category and data-type codes below follow the
Census EITS documentation and are checked on the first keyed run: a
response with no matching rows fails that series, not the run.

Manufacturers' shipments, inventories and orders (M3) come without a key from
Census's bulk files (census.gov/econ/currentdata), one zip each for the
advance durable goods report and the full report a week or so later. Both
hold the whole history from 1992; the file updated last has the newer
estimates, so its values win and the other fills any month it lacks.
"""

from __future__ import annotations

import csv
import io
import os
import zipfile
from datetime import datetime

from ..http import FetchError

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


M3_URL = "https://www.census.gov/econ_getzippedfile/?programCode={program}"
M3_PROGRAMS = ("M3ADV", "M3")
M3_FIRST = "1992"  # both files hold the whole history


def parse_m3(text: str) -> dict:
    """``{"updated": datetime, "values": {(category, data type): {month: value}}}``,
    seasonally adjusted, from a bulk file: titled sections of CSV rows."""
    sections: dict[str, list[list[str]]] = {}
    rows = None
    for r in csv.reader(io.StringIO(text)):
        if len(r) == 1 and r[0].isupper():
            rows = sections.setdefault(r[0], [])
        elif r and rows is not None:
            rows.append(r)
    try:
        cats = {r[0]: r[1] for r in sections["CATEGORIES"][1:]}
        types = {r[0]: r[1] for r in sections["DATA TYPES"][1:]}
        months = {
            r[0]: datetime.strptime(r[1], "%b-%Y").strftime("%Y-%m")
            for r in sections["TIME PERIODS"][1:]
        }
        # "Wednesday, 23-Dec-26 07:34:11 EST"; both files are in Eastern time
        stamp = " ".join(sections["DATA UPDATED ON"][0][1].split()[:2])
        updated = datetime.strptime(stamp, "%d-%b-%y %H:%M:%S")
        header, *data = sections["DATA"]
        ix = {h: i for i, h in enumerate(header)}
        values: dict[tuple[str, str], dict[str, float]] = {}
        for r in data:
            if r[ix["is_adj"]] != "1":
                continue
            try:
                v = float(r[ix["val"]])
            except ValueError:
                continue  # not available
            key = (cats[r[ix["cat_idx"]]], types[r[ix["dt_idx"]]])
            values.setdefault(key, {})[months[r[ix["per_idx"]]]] = v
    except (KeyError, IndexError, ValueError) as error:
        raise FetchError(
            f"Census M3: not the expected bulk file ({error!r})"
        ) from error
    return {"updated": updated, "values": values}


def m3_series(files: list[dict], category: str, data_type: str) -> list[dict]:
    """One series from the bulk files, the file updated last first."""
    merged: dict[str, float] = {}
    for f in sorted(files, key=lambda f: f["updated"]):
        got = f["values"].get((category, data_type)) or {}
        if not got or not min(got).startswith(M3_FIRST):
            raise FetchError(
                f"Census M3: {category} {data_type} is missing or cut short"
            )
        merged |= got
    return [{"period": m, "value": merged[m], "label": None} for m in sorted(merged)]


def fetch_m3(fetcher) -> list[dict]:
    """Both files or neither: the full report alone can end a month before
    the advance report already published."""
    out = []
    for program in M3_PROGRAMS:
        url = M3_URL.format(program=program)
        path = fetcher.get_file(url, max_age=6 * 3600)
        try:
            with zipfile.ZipFile(path) as z:
                text = z.read(f"{program}-mf.csv").decode("utf-8-sig")
            out.append(parse_m3(text))
        except (zipfile.BadZipFile, KeyError, UnicodeDecodeError) as error:
            path.unlink(missing_ok=True)
            raise FetchError(
                f"Census {program}: not the expected zip ({error!r})"
            ) from error
        except FetchError:
            path.unlink(missing_ok=True)
            raise
    return out
