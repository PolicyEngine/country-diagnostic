"""Fetch every US registry series. Returns ``{series_id: Fetched}``.

One failing source fails only its own series (the build keeps the committed
file). A series whose ``requires_key`` environment variable is not set is
returned with status ``skipped_no_key`` and no request is made.

BLS history: the build merges the fetched window into the committed
observations (see ``build.merge_history``), so the keyless two-year window
never shortens the history.
"""

from __future__ import annotations

import os
import traceback
from datetime import date

from ..fetch import Fetched
from ..http import FetchError
from . import (
    atlanta,
    bea,
    bls,
    breadth,
    census,
    fed,
    files,
    fred,
    nyfed,
    regional,
    treasury,
)
from .paths import US_DATA
from .registry import USRegistry, required_key


def _fail(error: Exception) -> Fetched:
    from .http import redact

    return Fetched(status="failed", error=redact(f"{type(error).__name__}: {error}"))


def _once(cache: dict, key: str, fn, fetcher):
    """``fn(fetcher)`` once per run (a table shared by several series)."""
    if key not in cache:
        cache[key] = fn(fetcher)
    return cache[key]


def _has_history(sid: str) -> bool:
    return (US_DATA / "series" / f"{sid}.json").exists()


def fetch_all(
    registry: USRegistry,
    fetcher,
    today: date,
    only: set[str] | None = None,
    notes: list[str] | None = None,
) -> dict[str, Fetched]:
    notes = notes if notes is not None else []
    out: dict[str, Fetched] = {}
    wanted = []
    for s in registry.series:
        if only is not None and s.id not in only:
            continue
        key = required_key(s)
        if key and not (os.environ.get(key) or "").strip():
            out[s.id] = Fetched(
                status="skipped_no_key",
                error=f"{key} is not set: skipped without a request",
            )
            continue
        wanted.append(s)
    by_kind: dict[str, list] = {}
    for s in wanted:
        by_kind.setdefault(s.source["kind"], []).append(s)

    def guarded(ids, fn):
        try:
            fn()
        except Exception as error:  # noqa: BLE001 - one source must not stop the run
            for i in ids:
                out[i] = _fail(error)
            if not isinstance(error, FetchError):
                traceback.print_exc()

    def ok(sid, obs, extra=None):
        if not obs:
            out[sid] = Fetched(status="failed", error="no observations in the response")
        else:
            out[sid] = Fetched(observations=obs, extra=extra or {})

    # BLS: one batch for every series, window by committed history
    bls_series = by_kind.get("bls", [])
    if bls_series:
        # Series with committed history ask for the last two years; new ones
        # backfill. Two batches, so one new id does not make every BLS series
        # backfill (the keyless API allows 25 queries a day).
        for history in (True, False):
            batch = [s for s in bls_series if _has_history(s.id) is history]
            if not batch:
                continue

            def run_bls(batch=batch, history=history):
                start, end = bls.default_window(today, history)
                data = bls.fetch_api(
                    fetcher, [s.source["series_id"] for s in batch], start, end, notes
                )
                for s in batch:
                    raw = data.get(s.source["series_id"])
                    if raw is None or raw.get("error"):
                        out[s.id] = Fetched(
                            status="failed",
                            error=(raw or {}).get("error")
                            or "series missing from the BLS response",
                        )
                        continue
                    obs, annual = bls.parse_api_series(raw)
                    ok(s.id, obs, {"annual": annual, "window": [start, end]})

            guarded([s.id for s in batch], run_bls)

    # BEA flat files (the breadth rows read the PCE detail in the monthly file)
    breadth_series = by_kind.get("bea_breadth", [])
    for freq in ("M", "Q"):
        group = [s for s in by_kind.get("bea", []) if s.source["file"] == freq]
        extra = breadth_series if freq == "M" else []
        if not group and not extra:
            continue

        def run_bea(group=group, freq=freq, extra=extra):
            cats = breadth.categories() if extra else []
            data = bea.fetch(
                fetcher,
                freq,
                {s.source["series_id"] for s in group} | breadth.wanted(cats),
            )
            for s in group:
                ok(s.id, data.get(s.source["series_id"], []))
            for s in extra:
                ok(
                    s.id,
                    breadth.compute(data, cats, s.source["measure"]),
                    {"categories": len(cats)},
                )

        guarded([s.id for s in group + extra], run_bea)

    # Federal Reserve Board zips (one per release)
    fed_series = by_kind.get("fed", [])
    # the H.15 zip also carries the two breakeven inputs
    extra_h15 = {"RIFLGFCY05_N.M": "M", "RIFLGFCY05_XII_N.M": "M"}
    fed_extra: dict[str, list[dict]] = {}
    rels = sorted(
        {s.source["rel"] for s in fed_series}
        | (
            {"H15"}
            if "breakeven_5y"
            in {s.id for s in registry.series if only is None or s.id in only}
            else set()
        )
    )
    for rel in rels:
        group = [s for s in fed_series if s.source["rel"] == rel]

        def run_fed(rel=rel, group=group):
            wanted_names = {
                s.source["series_name"]: s.source.get("fed_frequency") or s.frequency
                for s in group
            }
            if rel == "H15":
                wanted_names.update(extra_h15)
            data = fed.fetch(fetcher, rel, wanted_names)
            for s in group:
                ok(s.id, data.get(s.source["series_name"], []))
            for name in extra_h15:
                if name in data:
                    fed_extra[name] = data[name]

        guarded([s.id for s in group], run_fed)

    # NY Fed EFFR target range
    effr = by_kind.get("nyfed_effr", [])
    if effr:

        def run_effr():
            data = nyfed.fetch_effr(fetcher, today)
            for s in effr:
                ok(
                    s.id,
                    data[s.source["bound"]],
                    {
                        "steps": data["steps"],
                        "latest": data["latest"],
                        "points": data["points"],
                    },
                )

        guarded([s.id for s in effr], run_effr)

    tables: dict = {}
    simple = {
        "sce": lambda s, cache={}: cache.setdefault("x", nyfed.fetch_sce(fetcher))[
            s.id
        ],
        "fhfa": lambda s: files.fetch_fhfa(fetcher),
        "census_bfs": lambda s: files.fetch_bfs(fetcher, s.source["bfs_series"]),
        "umich": lambda s: files.fetch_umich(fetcher, s.source["column"]),
        "pmms": lambda s: files.fetch_pmms(fetcher, s.source["column"], today),
        "atlanta": lambda s: atlanta.fetch(fetcher),
        "regional": lambda s: regional.fetch(fetcher, s),
        "fred": lambda s: fred.fetch(fetcher, s.source["series_id"]),
        "census_api": lambda s: census.fetch(
            fetcher, s.source["program"], s.source["category"], s.source["data_type"]
        ),
        # Census M3 and the weekly claims: one download shared by their series
        "census_m3": lambda s: census.m3_series(
            _once(tables, "m3", census.fetch_m3, fetcher),
            s.source["category"],
            s.source["data_type"],
        ),
        "dol_claims": lambda s: files.monthly_mean(
            _once(tables, "claims", lambda f: files.fetch_claims(f, today), fetcher)[
                s.source["measure"]
            ],
            today,
        ),
        # Treasury Fiscal Data: one request per table, shared by its series
        "mts1": lambda s: _once(tables, "mts1", treasury.fetch_mts1, fetcher)[
            s.source["field"]
        ],
        "mts9": lambda s: _once(tables, "mts9", treasury.fetch_mts9, fetcher)[
            s.source["line"]
        ],
        "mspd": lambda s: treasury.fetch_mspd(fetcher),
    }
    for kind, fn in simple.items():
        for s in by_kind.get(kind, []):
            guarded([s.id], lambda s=s, fn=fn: ok(s.id, fn(s)))

    # derived inputs that are not registry series
    for name, obs in fed_extra.items():
        out[f"_fed:{name}"] = Fetched(observations=obs)
    return out
