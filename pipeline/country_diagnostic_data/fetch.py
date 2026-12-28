"""Fetch every registry series into raw observations.

Returns ``{series_id: Fetched}``. A source that fails keeps going: its
series get ``status: "failed"`` and the build keeps the committed file.
A dataset-pin mismatch is a failure for that series only.
"""

from __future__ import annotations

import traceback
from dataclasses import dataclass, field
from datetime import date

from . import decisions, periods
from .http import Fetcher, FetchError
from .registry import Registry, Series
from .sources import boe, files, ofgem, ons


@dataclass
class Fetched:
    observations: list[dict] = field(default_factory=list)
    release: dict = field(
        default_factory=lambda: {"last_release": None, "next_release": None}
    )
    status: str = "ok"
    error: str | None = None
    source_file: str | None = None
    raw: dict | None = None  # ONS JSON, kept for first-published lookups
    extra: dict = field(default_factory=dict)


# Not a registry series: GDP growth as first published, for vintages/gdp.json
GDP_FIRST_RELEASE = "gdp_first_release"


def _fail(error: Exception) -> Fetched:
    return Fetched(status="failed", error=f"{type(error).__name__}: {error}")


def fetch_all(
    registry: Registry, fetcher: Fetcher, today: date, only: set[str] | None = None
) -> dict[str, Fetched]:
    out: dict[str, Fetched] = {}
    wanted = [s for s in registry.series if only is None or s.id in only]
    by_kind: dict[str, list[Series]] = {}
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

    # ONS time series
    for s in by_kind.get("ons", []):

        def one(s=s):
            data = ons.fetch_latest(fetcher, s.source)
            out[s.id] = Fetched(
                observations=ons.parse_timeseries(data, s.frequency),
                release=ons.release_info(data),
                raw=data,
                extra={"released_in": ons.released_in(data, s.source)},
            )

        guarded([s.id], one)

    if only is None or GDP_FIRST_RELEASE in only:

        def run_first_release():
            from .sources import ons_realtime

            rows, release, url = ons_realtime.fetch_first_annual_growth(fetcher)
            out[GDP_FIRST_RELEASE] = Fetched(
                observations=rows, release=release, source_file=url
            )

        guarded([GDP_FIRST_RELEASE], run_first_release)

    # Bank of England IADB: one call for every code
    iadb = by_kind.get("boe_iadb", [])
    if iadb:

        def run_iadb():
            codes = sorted({c for s in iadb for c in s.source["codes"]})
            data = boe.fetch_iadb(fetcher, codes)
            for s in iadb:
                points = data.get(s.source["codes"][0]) or []
                if not points:
                    out[s.id] = Fetched(
                        status="failed",
                        error=f"IADB returned no data for {s.source['codes'][0]}",
                    )
                    continue
                monthly = boe.to_monthly(points, s.source.get("aggregate", "none"))
                if s.source.get("aggregate") == "month_last":
                    # a daily series: keep complete months only, so the heat map
                    # does not run ahead of the monthly rows
                    this_month = periods.month(today.year, today.month)
                    monthly = [o for o in monthly if o["period"] < this_month]
                extra = {}
                if s.source.get("aggregate") == "month_last":
                    from .calendar import hand_dates

                    days = [
                        r["date"]
                        for r in hand_dates()
                        if r["label"] == "Bank Rate decision"
                    ]
                    daily = [(d.isoformat(), v) for d, v in sorted(points)]
                    extra = {
                        "latest_daily": boe.latest_daily(points),
                        "decisions": decisions.outcomes(daily, days, same_day=True),
                    }
                out[s.id] = Fetched(observations=monthly, extra=extra)

        guarded([s.id for s in iadb], run_iadb)

    for s in by_kind.get("boe_glc", []):
        guarded(
            [s.id],
            lambda s=s: out.__setitem__(
                s.id,
                Fetched(
                    observations=boe.fetch_glc_2y(fetcher), source_file=boe.GLC_HISTORY
                ),
            ),
        )
    for s in by_kind.get("boe_ias", []):
        guarded(
            [s.id],
            lambda s=s: out.__setitem__(
                s.id,
                Fetched(
                    observations=boe.parse_ias(fetcher.get_file(boe.IAS_URL)),
                    source_file=boe.IAS_URL,
                ),
            ),
        )
    for s in by_kind.get("boe_mlar", []):
        guarded(
            [s.id],
            lambda s=s: out.__setitem__(
                s.id,
                Fetched(
                    observations=boe.parse_mlar_arrears(fetcher.get_file(boe.MLAR_URL)),
                    source_file=boe.MLAR_URL,
                ),
            ),
        )

    # ONS dataset files
    for kind in ("ons_rti", "ons_pipr", "ons_hci"):
        group = by_kind.get(kind, [])
        if not group:
            continue

        def run_file(kind=kind, group=group):
            url, release = files.resolve_ons_dataset(fetcher, files.ONS_DATASETS[kind])
            path = fetcher.get_file(url)
            for s in group:
                if kind == "ons_rti":
                    obs = files.parse_rti(path, s.source["sheet"], s.source["column"])
                elif kind == "ons_pipr":
                    obs = files.parse_pipr(path)
                else:
                    obs = files.parse_hci(
                        path, s.source["table"], s.source["group_header"]
                    )
                f = Fetched(observations=obs, release=dict(release), source_file=url)
                if kind == "ons_hci":
                    f.extra["hci_groups"] = files.parse_hci_groups(path)
                out[s.id] = f

        guarded([s.id for s in group], run_file)

    # gov.uk attachments
    for s in by_kind.get("insolvency", []):

        def run_insolvency(s=s):
            url, release = files.resolve_insolvency(fetcher, today)
            out[s.id] = Fetched(
                observations=files.parse_insolvency_csv(fetcher.get_text(url)),
                release=release,
                source_file=url,
            )

        guarded([s.id], run_insolvency)

    hmrc = by_kind.get("hmrc", [])
    if hmrc:

        def run_hmrc():
            url, release = files.govuk_attachment(
                fetcher,
                "government/statistics/hmrc-tax-and-nics-receipts-for-the-uk",
                lambda t, u: u.endswith("/NS_Table.ods"),
            )
            path = fetcher.get_file(url)
            for s in hmrc:
                out[s.id] = Fetched(
                    observations=files.parse_hmrc_receipts(path, s.source["column"]),
                    release=dict(release),
                    source_file=url,
                )

        guarded([s.id for s in hmrc], run_hmrc)

    for s in by_kind.get("mhclg", []):

        def run_mhclg(s=s):
            url, release = files.govuk_attachment(
                fetcher,
                "government/statistical-data-sets/live-tables-on-house-building",
                lambda t, u: t.startswith("Table 222:") and u.lower().endswith(".ods"),
            )
            out[s.id] = Fetched(
                observations=files.parse_mhclg_222(fetcher.get_file(url)),
                release=release,
                source_file=url,
            )

        guarded([s.id], run_mhclg)

    for s in by_kind.get("hmlr", []):

        def run_hmlr(s=s):
            url = files.HPI_CSV.format(to=today.isoformat())
            out[s.id] = Fetched(
                observations=files.parse_hpi_csv(fetcher.get_text(url)),
                source_file="https://landregistry.data.gov.uk/app/ukhpi",
            )

        guarded([s.id], run_hmlr)

    for s in by_kind.get("dmp", []):

        def run_dmp(s=s):
            link = files.latest_dmp_link(fetcher.get_text(files.DMP_PAGE))
            out[s.id] = Fetched(
                observations=files.parse_dmp_price_expectations(fetcher.get_file(link)),
                source_file=link,
            )

        guarded([s.id], run_dmp)

    for s in by_kind.get("ofgem", []):

        def run_ofgem(s=s):
            cap = ofgem.fetch_cap(fetcher, today)
            out[s.id] = Fetched(
                observations=cap["observations"],
                release=cap["release"],
                source_file=cap["source_file"],
                extra={"notes": cap["notes"]},
            )

        guarded([s.id], run_ofgem)

    return out


def add_first_published(
    registry: Registry,
    fetched: dict[str, Fetched],
    fetcher: Fetcher,
    previous: dict[str, dict],
) -> None:
    """First-published values for the uprating inputs: September CPI (D7G7)
    and the May-July AWE total pay growth (KAC3, dated July)."""
    target_month = {"cpi": 9, "awe_total": 7}
    for s in registry.series:
        if not s.first_published or s.id not in fetched or fetched[s.id].status != "ok":
            continue
        f = fetched[s.id]
        m = target_month[s.id]
        targets = [
            o["period"]
            for o in f.observations
            if periods.parse_month(o["period"])[1] == m and o["period"] >= "2011-01"
        ]
        known = {}
        for o in (previous.get(s.id) or {}).get("observations", []):
            if "first_published" not in o:
                continue
            # final once the second release exists, or for periods before
            # ONS's oldest snapshot (December 2015)
            if o.get("second_published") is not None or o["period"] < "2015-10":
                known[o["period"]] = {
                    "value": o["first_published"],
                    "second": o.get("second_published"),
                }
        found = ons.first_published(
            fetcher, s.source["uri"], f.raw, s.frequency, targets, known
        )
        for o in f.observations:
            hit = found.get(o["period"]) or {}
            o["first_published"] = hit.get("value")
            o["second_published"] = hit.get("second")
        f.extra["first_published_sources"] = {p: v["source"] for p, v in found.items()}
