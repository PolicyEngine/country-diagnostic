"""ONS time series (``api.beta.ons.gov.uk/v1/data?uri=<path>``).

The JSON has ``months``, ``quarters`` and ``years`` arrays, each item
``{date, value, label, ...}``, plus ``description`` (``cdid``,
``datasetId``, ``releaseDate``, ``nextRelease``) and ``versions`` (one
``/previous/vN`` snapshot per release).

``previous/vN`` is the series as it stood *before* the release dated
``versions[N-1].updateDate``: v131 of KAC3, dated 15 September 2026, ends at
June 2026. So the first-published value of a period is its value in the
earliest snapshot (or the current series) that contains it.
"""

from __future__ import annotations

from datetime import datetime

from .. import periods
from ..http import Fetcher, FetchError

API = "https://api.beta.ons.gov.uk/v1/data?uri="
WEBSITE = "https://www.ons.gov.uk"


class DatasetPinError(FetchError):
    """The series came from a different dataset than the registry pins."""


def _number(text) -> float | None:
    if text is None:
        return None
    text = str(text).strip().replace(",", "")
    if text in ("", "x", "..", "-", "[x]", "[z]"):
        return None
    try:
        return float(text)
    except ValueError:
        return None


def _month_period(item: dict) -> str:
    year = int(item["year"])
    name = item.get("month") or ""
    if name:
        m = periods.MONTH_NAMES.index(name.strip().capitalize()) + 1
    else:  # "2026 OCT"
        m = periods.MONTHS.index(item["date"].split()[1][:3].upper()) + 1
    return periods.month(year, m)


def _quarter_period(item: dict) -> str:
    # "2026 Q3"
    year, q = item["date"].split()
    return periods.quarter(int(year), int(q[1]))


def parse_timeseries(data: dict, frequency: str) -> list[dict]:
    """Observations for one frequency, sorted, with ONS's own label."""
    key = {"M": "months", "Q": "quarters", "A": "years"}[frequency]
    out = {}
    for item in data.get(key) or []:
        value = _number(item.get("value"))
        if frequency == "M":
            period = _month_period(item)
        elif frequency == "Q":
            period = _quarter_period(item)
        else:
            period = str(int(item["year"] if item.get("year") else item["date"]))
        out[period] = {
            "period": period,
            "value": value,
            "label": item.get("label") or item.get("date"),
        }
    return [out[p] for p in sorted(out, key=periods.sort_key)]


def _date(text: str | None) -> str | None:
    if not text:
        return None
    for fmt in ("%Y-%m-%dT%H:%M:%S.%fZ", "%Y-%m-%dT%H:%M:%SZ"):
        try:
            return datetime.strptime(text, fmt).date().isoformat()
        except ValueError:
            pass
    try:
        return datetime.strptime(text.strip(), "%d %B %Y").date().isoformat()
    except ValueError:
        return None


def release_info(data: dict) -> dict:
    d = data.get("description") or {}
    return {
        "last_release": _date(d.get("releaseDate")),
        "next_release": _date(d.get("nextRelease")),
    }


def check_pin(data: dict, cdid: str, dataset: str, uri: str) -> None:
    d = data.get("description") or {}
    got_cdid = (d.get("cdid") or "").upper()
    got_dataset = (d.get("datasetId") or "").upper()
    if got_cdid != cdid.upper():
        raise DatasetPinError(f"{uri}: CDID {got_cdid!r}, expected {cdid!r}")
    if got_dataset != dataset.upper():
        raise DatasetPinError(
            f"{uri}: dataset {got_dataset!r}, registry pins {dataset!r} "
            "(a stale twin in another dataset?)"
        )


def fetch_timeseries(fetcher: Fetcher, uri: str) -> dict:
    """API first, then the website's /data JSON."""
    try:
        return fetcher.get_json(API + uri)
    except FetchError:
        return fetcher.get_json(WEBSITE + uri + "/data")


def fetch_latest(fetcher: Fetcher, source: dict) -> dict:
    """The series from its pinned dataset or, if ONS released it later there,
    from one of ``also_datasets``.

    ONS publishes quarterly GDP in two datasets: PN2 with the first estimate,
    then QNA with the full accounts some six weeks later. Each keeps its own
    figures until its next release, so the current ones are in whichever came
    out last. If another dataset can't be read the fetch fails, rather than
    show a superseded figure as the current one.
    """
    uris = [(source["dataset"], source["uri"])]
    folder = source["uri"].rsplit("/", 1)[0]
    uris += [(d, f"{folder}/{d.lower()}") for d in source.get("also_datasets") or []]
    found = []
    for dataset, uri in uris:
        data = fetch_timeseries(fetcher, uri)
        check_pin(data, source["series_id"], dataset, uri)
        found.append(data)
    return max(found, key=lambda d: release_info(d)["last_release"] or "")


def released_in(data: dict, source: dict) -> dict | None:
    """``{dataset, url}`` when ``fetch_latest`` could have picked another
    dataset than the pinned one, so the page links to the figures it shows."""
    if not source.get("also_datasets"):
        return None
    dataset = data["description"]["datasetId"].upper()
    folder = source["uri"].rsplit("/", 1)[0]
    return {"dataset": dataset, "url": f"{API}{folder}/{dataset.lower()}"}


def first_published(
    fetcher: Fetcher,
    uri: str,
    data: dict,
    frequency: str,
    targets: list[str],
    known: dict[str, float | None],
) -> dict[str, dict]:
    """First-published values for ``targets`` periods.

    ``known`` carries ``{"value", "second"}`` found on earlier runs (they never
    change), so a refresh only looks up new periods. Returns
    ``{period: {"value", "second", "source"}}`` (``second``: the value in the
    next release after the first);
    a period first published before the oldest snapshot (ONS keeps versions
    from December 2015) gets ``value: None``.
    """
    versions = data.get("versions") or []
    found: dict[str, dict] = {}
    cache: dict[int, dict[str, float | None]] = {}

    def snapshot(i: int) -> dict[str, float | None]:
        """i in 0..len(versions)-1 -> previous/v(i+1); len -> current."""
        if i not in cache:
            if i == len(versions):
                payload = data
            else:
                payload = fetch_timeseries(fetcher, versions[i]["uri"])
            cache[i] = {
                o["period"]: o["value"] for o in parse_timeseries(payload, frequency)
            }
        return cache[i]

    for period in targets:
        if period in known:
            found[period] = dict(known[period], source="stored")
            continue
        if not versions:
            continue
        # The earliest snapshot containing the period: binary search,
        # narrowed by dates. A snapshot superseded on or before the period's
        # last day cannot contain it; one superseded 100 days after it
        # almost always does (checked, not assumed).
        end = periods.period_end_date(period)
        dates = [_date(v.get("updateDate")) or "" for v in versions]
        lo, hi = 0, len(versions)
        if period not in snapshot(hi):
            continue
        before = [i for i, d in enumerate(dates) if d and d <= end.isoformat()]
        if before:
            lo = before[-1]
        late = end.toordinal() + 100
        after = [
            i
            for i, d in enumerate(dates)
            if d and datetime.fromisoformat(d).toordinal() >= late and i > lo
        ]
        if after and period in snapshot(after[0]):
            hi = after[0]
        if period in snapshot(lo):
            found[period] = {
                "value": None,
                "second": None,
                "source": "first published before the oldest ONS snapshot",
            }
            continue
        while hi - lo > 1:
            mid = (lo + hi) // 2
            if period in snapshot(mid):
                hi = mid
            else:
                lo = mid
        label = "current" if hi == len(versions) else versions[hi]["label"]
        # The next snapshot holds the figure as revised one month later: for
        # May-July earnings, the October release published alongside
        # September CPI. None while no later release exists.
        second = snapshot(hi + 1).get(period) if hi < len(versions) else None
        found[period] = {
            "value": snapshot(hi)[period],
            "second": second,
            "source": f"ONS {label}",
        }
    return found
