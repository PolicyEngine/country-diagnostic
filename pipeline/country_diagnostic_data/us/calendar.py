"""US release calendar (PLAN-US.md section 11), in Eastern time.

Sources, each parsed on every run (a failing source is reported in
``source_status`` and the run goes on):

- BLS: the per-release schedule pages (``www.bls.gov/schedule/news_release/
  <code>.htm``), which answer a script that identifies itself and already
  list the next year's dates. (``bls.ics`` also answers, but ends with the
  current year.)
- Census: the economic indicator calendar list view; each row's hidden id
  ``AYYYYMMDDHHMM`` encodes the date and time.
- BEA: the full schedule page. It gives month and day but no year and shows
  only the current year, so its rows are dated in the current year. BEA's
  file of release dates (``release_dates.json``) has the dates after those,
  next year's included.
- FOMC: the meeting calendar; the statement comes at 2:00 pm on the
  meeting's last day, and meetings marked * carry projections.
- Hand-entered: ``pipeline/config/us/release_dates.yaml`` (SSA, IRS, USDA,
  HHS, CBO), with a note when no date is announced.
"""

from __future__ import annotations

import html
import os
import re
from datetime import date, datetime, time, timedelta, timezone
from zoneinfo import ZoneInfo

import yaml

from ..periods import add_months
from .paths import US_RELEASE_DATES_FILE

ET = ZoneInfo("America/New_York")
PAST_DAYS = 21
AHEAD_DAYS = 45
MONTHS = [
    "January", "February", "March", "April", "May", "June", "July",
    "August", "September", "October", "November", "December",
]  # fmt: skip

BLS_PAGE = "https://www.bls.gov/schedule/news_release/{code}.htm"
BLS_RELEASES = [
    {"code": "cpi", "label": "Consumer Price Index", "tabs": ["prices", "households"], "series": ["cpi", "cpi_sa", "core_cpi", "cpi_services_less_energy", "cpi_core_goods", "cpi_shelter", "cpi_food_home", "cpi_food_away", "cpi_energy", "cpi_gasoline", "cpi_electricity", "cpi_rent", "cpi_medical", "cpi_used_cars", "cpi_w", "c_cpi_u", "cpi_northeast", "cpi_midwest", "cpi_south", "cpi_west"]},
    {"code": "realer", "label": "Real Earnings", "tabs": ["pay"], "series": ["real_ahe"]},
    {"code": "empsit", "label": "Employment Situation", "tabs": ["jobs", "pay"], "series": ["payrolls", "epop_prime", "unemp_rate", "u6", "unemp_youth", "unemp_black", "lt_unemp_share", "unemp_level", "lfpr", "lfpr_prime", "pter", "ahe", "ahe_pns"]},
    {"code": "jolts", "label": "Job Openings and Labor Turnover Survey", "tabs": ["jobs"], "series": ["openings", "openings_rate", "quits_rate", "layoffs_rate", "v_u"]},
    {"code": "ppi", "label": "Producer Price Index", "tabs": ["prices"], "series": ["ppi_final_demand", "ppi_core"]},
    {"code": "ximpim", "label": "Import and Export Price Indexes", "tabs": ["prices"], "series": ["import_prices"]},
    {"code": "eci", "label": "Employment Cost Index", "tabs": ["pay"], "series": ["eci_wages", "eci_comp"]},
    {"code": "prod2", "label": "Productivity and Costs", "tabs": ["pay"], "series": ["productivity", "ulc"]},
    {"code": "wkyeng", "label": "Usual Weekly Earnings", "tabs": ["pay"], "series": ["median_weekly", "real_median_weekly"]},
]  # fmt: skip

CENSUS_PAGE = "https://www.census.gov/economic-indicators/calendar-listview.html"
CENSUS_RELEASES = {
    "Advance Monthly Sales for Retail and Food Services": {"label": "Retail sales", "tabs": ["growth"], "series": ["retail_sales"]},
    # the advance report alone: the full report a week later can leave these three as they were
    "Advance Report on Durable Goods": {"label": "Durable goods orders", "tabs": ["growth"], "series": ["durable_orders", "core_capex_orders", "core_capex_shipments"]},
    "New Residential Construction": {"label": "Housing starts", "tabs": ["money_housing"], "series": ["housing_starts"]},
    "New Residential Sales": {"label": "New home sales", "tabs": ["money_housing"], "series": ["new_home_sales"]},
    "Business Formation Statistics": {"label": "Business formation", "tabs": ["growth"], "series": ["business_apps", "business_apps_hp"]},
}  # fmt: skip
KEYED = {"retail_sales"}  # needs CENSUS_API_KEY

BEA_PAGE = "https://www.bea.gov/news/schedule/full"
BEA_DATES = "https://apps.bea.gov/API/signup/release_dates.json"
BEA_RELEASES = [
    {"match": "Personal Income and Outlays", "label": "Personal income and outlays", "tabs": ["prices", "pay", "growth"], "series": ["pce_price", "core_pce", "rdpi_pc", "saving_rate", "real_pce"]},
    {"match": "GDP", "label": "Gross domestic product", "tabs": ["growth"], "series": ["gdp_saar", "gdp_level", "gdi_real", "gdp_pc", "nonres_inv", "res_inv", "ngdp"]},
    {"match": "Gross Domestic Product", "label": "Gross domestic product", "tabs": ["growth"], "series": ["gdp_saar", "gdp_level", "gdi_real", "gdp_pc", "nonres_inv", "res_inv", "ngdp"]},
]  # fmt: skip
# Breakdowns on the same page ("GDP by County and Personal Income by County"):
# they move no national series, so they are not tracked
BEA_BREAKDOWN = re.compile(r"(GDP|Gross Domestic Product) by ", re.I)

FOMC_PAGE = "https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm"
# The target range alone: the monthly fed funds rate is in the H.15 release,
# which the Fed posts every weekday, so the page gives it no release date
FOMC_SERIES = ["fed_target_lower", "fed_target_upper"]

MTS_PAGE = "https://fiscaldata.treasury.gov/datasets/monthly-treasury-statement/"
MTS_SERIES = [
    "mts_deficit", "mts_receipts", "mts_outlays", "mts_net_interest", "mts_customs",
    "deficit_12m_pct_gdp", "receipts_12m_pct_gdp", "interest_12m_pct_gdp", "customs_12m",
]  # fmt: skip


def _slug(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")


def release_id(r: dict) -> str:
    return f"{_slug(r['publisher'])}-{_slug(r['label'])}-{r['date']}"


def _clean(text: str) -> str:
    return re.sub(r"\s+", " ", html.unescape(text)).strip()


def _hhmm(text: str) -> str | None:
    m = re.match(r"(\d{1,2}):(\d{2})\s*([AP]M)", text.strip(), re.I)
    if not m:
        return None
    h = int(m.group(1)) % 12 + (12 if m.group(3).upper() == "PM" else 0)
    return f"{h:02d}:{m.group(2)}"


def _release(
    publisher, label, title, d, t, tabs, series, source, provisional=False
) -> dict:
    r = {
        "date": d,
        "time": t,
        "label": label,
        "title": title,
        "publisher": publisher,
        "tabs": tabs,
        "series": series,
        "provisional": provisional,
        "source": source,
    }
    r["id"] = release_id(r)
    return r


def parse_bls_page(text: str, spec: dict) -> list[dict]:
    out = []
    for ref, when, at in re.findall(
        r"<tr[^>]*>\s*<td>([^<]+)</td>\s*<td>([^<]+)</td>\s*<td>([^<]+)</td>", text
    ):
        try:
            d = datetime.strptime(when.strip().replace(".", ""), "%b %d, %Y").date()
        except ValueError:
            try:
                d = datetime.strptime(when.strip(), "%B %d, %Y").date()
            except ValueError:
                continue
        out.append(
            _release(
                "BLS",
                spec["label"],
                f"{spec['label']}: {_clean(ref)}",
                d.isoformat(),
                _hhmm(at),
                spec["tabs"],
                spec["series"],
                BLS_PAGE.format(code=spec["code"]),
            )
        )
    return out


def parse_census(text: str) -> list[dict]:
    out = []
    for row in re.findall(r"<tr[^>]*>(.*?)</tr>", text, re.S):
        link = re.search(r"<a[^>]*>([^<]+)</a>", row)
        stamp = re.search(r"A(\d{12})", row)
        cells = [_clean(c) for c in re.findall(r"<td[^>]*>(.*?)</td>", row, re.S)]
        if not link or not stamp:
            continue
        name = _clean(link.group(1))
        spec = next((v for k, v in CENSUS_RELEASES.items() if name.startswith(k)), None)
        if spec is None:
            continue
        s = stamp.group(1)
        ref = cells[3] if len(cells) > 3 else ""
        out.append(
            _release(
                "Census Bureau",
                spec["label"],
                f"{name}: {re.sub(r'<[^>]+>', '', ref)}".strip(": "),
                f"{s[:4]}-{s[4:6]}-{s[6:8]}",
                f"{s[8:10]}:{s[10:12]}",
                spec["tabs"],
                spec["series"],
                CENSUS_PAGE,
            )
        )
    return out


def parse_bea(text: str, year: int) -> list[dict]:
    out = []
    rows = re.findall(
        r'release-date">([^<]+)</div>\s*<small[^>]*>([^<]+)</small>.*?release-title[^>]*>([^<]+)<',
        text,
        re.S,
    )
    for day, at, title in rows:
        title = _clean(title)
        spec = next((b for b in BEA_RELEASES if title.startswith(b["match"])), None)
        if spec is None or BEA_BREAKDOWN.match(title):
            continue
        # In the first days of January the page can still list last year's
        # dates: a January release about a period two years back is one of them
        about = [int(y) for y in re.findall(r"\b(20\d{2})\b", title)]
        if about and year - max(about) > 1:
            continue
        try:
            d = datetime.strptime(f"{_clean(day)} {year}", "%B %d %Y").date()
        except ValueError:
            continue
        out.append(
            _release(
                "BEA",
                spec["label"],
                title,
                d.isoformat(),
                _hhmm(at),
                spec["tabs"],
                spec["series"],
                BEA_PAGE,
            )
        )
    return out


def parse_bea_dates(data: dict, after: str) -> list[dict]:
    """The releases dated later than ``after`` (ISO) in BEA's file of dates:
    ``{release name: {"release_dates": [UTC timestamps]}}``."""
    out = []
    for name, entry in data.items():
        spec = next((b for b in BEA_RELEASES if name == b["match"]), None)
        if spec is None:
            continue
        for stamp in entry.get("release_dates") or []:
            when = datetime.fromisoformat(stamp).astimezone(ET)
            if when.date().isoformat() > after:
                out.append(
                    _release(
                        "BEA",
                        spec["label"],
                        name,
                        when.date().isoformat(),
                        when.strftime("%H:%M"),
                        spec["tabs"],
                        spec["series"],
                        BEA_PAGE,
                    )
                )
    return out


def _nth_weekday(year: int, month: int, weekday: int, n: int) -> date:
    """The n-th ``weekday`` (0 = Monday) of the month; n = -1 for the last."""
    if n > 0:
        d = date(year, month, 1)
        d += timedelta(days=(weekday - d.weekday()) % 7)
        return d + timedelta(weeks=n - 1)
    d = date(year + month // 12, month % 12 + 1, 1) - timedelta(days=1)
    return d - timedelta(days=(d.weekday() - weekday) % 7)


def federal_holidays(year: int) -> set[date]:
    """Federal holidays (5 U.S.C. 6103) as observed: a Saturday holiday is
    observed on the Friday before, a Sunday holiday on the Monday after."""
    fixed = [date(year, 1, 1), date(year, 6, 19), date(year, 7, 4)]
    fixed += [date(year, 11, 11), date(year, 12, 25)]
    out = set()
    for d in fixed + [date(year + 1, 1, 1)]:
        if d.weekday() == 5:
            d -= timedelta(days=1)
        elif d.weekday() == 6:
            d += timedelta(days=1)
        if d.year == year:
            out.add(d)
    out |= {
        _nth_weekday(year, 1, 0, 3),  # Martin Luther King Jr. Day
        _nth_weekday(year, 2, 0, 3),  # Washington's Birthday
        _nth_weekday(year, 5, 0, -1),  # Memorial Day
        _nth_weekday(year, 9, 0, 1),  # Labor Day
        _nth_weekday(year, 10, 0, 2),  # Columbus Day
        _nth_weekday(year, 11, 3, 4),  # Thanksgiving Day
    }
    return out


def nth_business_day(year: int, month: int, n: int) -> date:
    holidays = federal_holidays(year)
    d = date(year, month, 1)
    count = 0
    while True:
        if d.weekday() < 5 and d not in holidays:
            count += 1
            if count == n:
                return d
        d += timedelta(days=1)


def treasury_mts(start: date, end: date) -> list[dict]:
    """The Monthly Treasury Statement: by rule, the 8th business day of the
    month at 2:00 pm ET (Fiscal Data's calendar API answered 404), so the
    dates are provisional."""
    out = []
    y, m = start.year, start.month
    while date(y, m, 1) <= end:
        d = nth_business_day(y, m, 8)
        prev = date(y, m, 1) - timedelta(days=1)
        out.append(
            _release(
                "Treasury",
                "Monthly Treasury Statement",
                f"Monthly Treasury Statement: {MONTHS[prev.month - 1]} {prev.year}",
                d.isoformat(),
                "14:00",
                ["public_finances"],
                MTS_SERIES,
                MTS_PAGE,
                provisional=True,
            )
        )
        y, m = (y + 1, 1) if m == 12 else (y, m + 1)
    return out


def parse_fomc(text: str) -> list[dict]:
    heads = sorted(
        (m.start(), int(m.group(1)))
        for m in re.finditer(r"(\d{4}) FOMC Meetings", text)
    )
    out = []
    for i, (start, year) in enumerate(heads):
        end = heads[i + 1][0] if i + 1 < len(heads) else len(text)
        section = text[start:end]
        for month, days in re.findall(
            r"fomc-meeting__month[^>]*><strong>([^<]+)</strong>.*?fomc-meeting__date[^>]*>([^<]+)<",
            section,
            re.S,
        ):
            days = _clean(days)
            m = re.match(r"(\d{1,2})(?:-(\d{1,2}))?(\*)?$", days)
            if not m:
                continue  # notation votes and unscheduled meetings
            last_month = month.split("/")[-1].strip()
            names = [n for n in MONTHS if n.startswith(last_month[:3])]
            if not names:
                continue
            day = int(m.group(2) or m.group(1))
            d = date(year, MONTHS.index(names[0]) + 1, day)
            sep = bool(m.group(3))
            out.append(
                _release(
                    "Federal Reserve",
                    "FOMC statement" + (" and projections" if sep else ""),
                    f"FOMC meeting, {month} {days.rstrip('*')} {year}"
                    + (" (with the Summary of Economic Projections)" if sep else ""),
                    d.isoformat(),
                    "14:00",
                    ["money_housing"],
                    FOMC_SERIES,
                    FOMC_PAGE,
                )
            )
    return out


def hand_entered(path=US_RELEASE_DATES_FILE) -> tuple[list[dict], list[dict]]:
    cfg = yaml.safe_load(path.read_text()) or {}
    releases, notes = [], []
    for item in cfg.get("releases", []):
        dates = item.get("dates") or []
        for d in dates:
            when = d["date"] if isinstance(d, dict) else d
            at = d.get("time") if isinstance(d, dict) else None
            releases.append(
                _release(
                    item["publisher"],
                    item["label"],
                    item["label"],
                    str(when),
                    at,
                    item["tabs"],
                    item["series"],
                    item["source"],
                )
            )
        notes.append(
            {
                "publisher": item["publisher"],
                "label": item["label"],
                "source": item["source"],
                "checked": str(item["checked"]),
                "next_date": None,
                "dates_in_window": 0,
                "note": item.get("note"),
                "maintainer_note": item.get("maintainer_note"),
            }
        )
    return releases, notes


def registry_releases() -> dict[str, list[str]]:
    """{release label: series ids} from the registry's ``calendar_release`` field, for
    series added after the release lists above were written."""
    from .registry import load

    out: dict[str, list[str]] = {}
    for s in load().series:
        label = s.extra.get("calendar_release")
        if label:
            out.setdefault(label, []).append(s.id)
    return out


def build_calendar(fetcher, today: date, previous: dict | None = None) -> dict:
    start, end = today - timedelta(days=PAST_DAYS), today + timedelta(days=AHEAD_DAYS)
    status: dict[str, str] = {}
    releases: list[dict] = []

    def take(name: str, fn):
        try:
            got = fn()
            releases.extend(got)
            status[name] = "ok" if got else "no releases found"
        except Exception as error:  # noqa: BLE001 - one calendar must not stop the run
            status[name] = f"failed: {type(error).__name__}: {str(error)[:160]}"

    def bls_all():
        out = []
        for spec in BLS_RELEASES:
            out += parse_bls_page(
                fetcher.get_text(BLS_PAGE.format(code=spec["code"]), max_age=24 * 3600),
                spec,
            )
        return out

    take("bls", bls_all)
    take(
        "census", lambda: parse_census(fetcher.get_text(CENSUS_PAGE, max_age=24 * 3600))
    )
    take(
        "bea",
        lambda: parse_bea(fetcher.get_text(BEA_PAGE, max_age=24 * 3600), today.year),
    )
    # past the page's last date (or all of them, when the page gave none)
    listed = max((r["date"] for r in releases if r["publisher"] == "BEA"), default="")
    take(
        "bea_dates",
        lambda: parse_bea_dates(
            fetcher.get_json(BEA_DATES, max_age=24 * 3600), after=listed
        ),
    )
    take("fomc", lambda: parse_fomc(fetcher.get_text(FOMC_PAGE, max_age=24 * 3600)))
    take("treasury", lambda: treasury_mts(start, end))
    hand, hand_notes = hand_entered()
    releases.extend(hand)
    # a failed source keeps its releases from the previous calendar
    for name, st in status.items():
        if st.startswith("failed") and previous:
            pub = {
                "bls": "BLS",
                "census": "Census Bureau",
                "bea": "BEA",
                "bea_dates": "BEA",
                "fomc": "Federal Reserve",
                "treasury": "Treasury",
            }[name]
            releases.extend(
                r for r in previous.get("releases", []) if r["publisher"] == pub
            )
    extra = registry_releases()
    for r in releases:
        more = [sid for sid in extra.get(r["label"], []) if sid not in r["series"]]
        if more:
            r["series"] = list(r["series"]) + more
    # only the series and tabs the tracker has, and the releases that move them
    from .registry import load

    reg = load()
    tab_of = {s.id: s.tab for s in reg.series}
    releases = [
        dict(
            r,
            series=[sid for sid in r["series"] if sid in tab_of],
            tabs=[
                t
                for t in r["tabs"]
                if t == "households" or t in {tab_of.get(sid) for sid in r["series"]}
            ],
        )
        for r in releases
        if tab_of.keys() & set(r["series"])
    ]
    for r in releases:
        if (
            r["publisher"] == "Census Bureau"
            and set(r["series"]) <= KEYED
            and r["series"]
            and not (os.environ.get("CENSUS_API_KEY") or "").strip()
        ):
            r["tracked"] = False
            r["note"] = "Not tracked (no Census API key)"
    unique = {}
    for r in releases:
        if start.isoformat() <= r["date"] <= end.isoformat():
            unique[r["id"]] = r
    for n in hand_notes:
        n["dates_in_window"] = sum(
            1 for r in unique.values() if r["label"] == n["label"]
        )
    if not any(
        r["publisher"] == "BEA" and r["date"] > today.isoformat()
        for r in unique.values()
    ):
        status["bea_note"] = "BEA has posted no release dates in the weeks shown."
    return {
        "today": today.isoformat(),
        "from": start.isoformat(),
        "to": end.isoformat(),
        "timezone": "America/New_York",
        "source_status": status,
        "hand_entered": hand_notes,
        "releases": sorted(
            unique.values(), key=lambda r: (r["date"], r["time"] or "99", r["id"])
        ),
    }


def release_datetime(r: dict) -> datetime:
    d = date.fromisoformat(r["date"])
    hh, mm = (int(x) for x in (r.get("time") or "23:59").split(":"))
    return datetime.combine(d, time(hh, mm), ET)


def _stamp(when: datetime) -> str:
    return when.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def series_labels() -> dict[str, str]:
    """{series id: the label of the release it comes out in}, for the refresh
    commit's message."""
    out: dict[str, str] = {}
    specs = [*BLS_RELEASES, *CENSUS_RELEASES.values(), *BEA_RELEASES]
    groups = [(x["label"], x["series"]) for x in specs]
    groups += [("FOMC", FOMC_SERIES), ("Monthly Treasury Statement", MTS_SERIES)]
    for label, ids in groups + list(registry_releases().items()):
        for sid in ids:
            out.setdefault(sid, label)
    return out


def series_releases(
    calendar: dict | None, today: date, now: datetime | None = None
) -> dict[str, dict]:
    """{series id: {last_release, next_release}} from the calendar. With
    ``now``, a release later today is still the next one."""
    out: dict[str, dict] = {}
    for r in sorted((calendar or {}).get("releases", []), key=lambda r: r["date"]):
        for sid in r.get("series") or []:
            cur = out.setdefault(sid, {"last_release": None, "next_release": None})
            out_now = (
                release_datetime(r) <= now if now else r["date"] <= today.isoformat()
            )
            if out_now:
                cur["last_release"] = r["date"]
            elif cur["next_release"] is None:
                cur["next_release"] = r["date"]
    return out


def _reflected(r: dict, payloads: dict) -> tuple[str, datetime | None] | None:
    """(how the dashboard shows it holds release ``r``, when its data changed),
    or None. Held means that the observations of one of its series changed
    after the release time (``fetched_at``). Two releases are also judged by
    the month their series reach: the FOMC statement, which can leave the
    range as it was, and the Treasury statement, whose date here is a rule
    and can be a day out."""
    released_at = release_datetime(r)
    if r["publisher"] == "Federal Reserve":
        # held only once a day after the statement has been read (a change
        # takes effect the next day; a hold counts too), not from the month
        for sid in r.get("series") or []:
            p = payloads.get(sid) or {}
            for d in p.get("decisions") or []:
                if d["date"] == r["date"]:
                    return f"{sid}: range for {d['effective']} read", None
            through = p.get("data_through") or ""
            if p.get("decisions") is None and through > r["date"][:7]:
                return f"{sid}: data through {through}", None
        return None
    for sid in r.get("series") or []:
        p = payloads.get(sid) or {}
        fetched = p.get("fetched_at")
        changed = (
            datetime.fromisoformat(fetched.replace("Z", "+00:00")) if fetched else None
        )
        if changed and changed >= released_at:
            return f"{sid}: data changed after the release ({_stamp(changed)})", changed
        if r["publisher"] == "Federal Reserve":
            continue
        if r["publisher"] == "Treasury":
            through = p.get("data_through") or ""
            if through >= add_months(r["date"][:7], -1):
                return f"{sid}: data through {through}", None
    return None


def fomc_outcome(r: dict, payloads: dict) -> dict | None:
    """range, previous range, change (upper bound) and held/raised/cut."""
    for d in (payloads.get("fed_target_upper") or {}).get("decisions") or []:
        if d["date"] == r["date"]:
            return {
                k: d[k] for k in ("rate", "previous", "change", "decision", "effective")
            }
    return None


def assign_status(
    calendar: dict, payloads: dict, now: datetime, previous: dict | None = None
) -> dict:
    """upcoming | in_dashboard | awaiting, as for the UK. Releases not tracked
    (no key) and hand-entered ones carry no 24-hour alert."""
    before = {r["id"]: r for r in (previous or {}).get("releases") or [] if r.get("id")}
    for r in calendar["releases"]:
        tracked = r.get("tracked", True) and bool(r.get("series"))
        r["alert_after_hours"] = 24 if tracked else None
        if release_datetime(r) > now:
            r.update(status="upcoming", reflected_at=None, reflected_by=None)
            if r["publisher"] == "Federal Reserve":
                r["outcome"] = None
            continue
        if not tracked:
            r.update(status="not_tracked", reflected_at=None, reflected_by=None)
            continue
        found = _reflected(r, payloads)
        if r["publisher"] == "Federal Reserve":
            r["outcome"] = fomc_outcome(r, payloads)
        old = before.get(r["id"]) or {}
        if found or old.get("status") == "in_dashboard":
            how, when = found or (old.get("reflected_by"), None)
            kept = old.get("status") == "in_dashboard" and old.get("reflected_at")
            r.update(
                status="in_dashboard",
                reflected_at=kept or _stamp(when or now),
                reflected_by=how,
            )
        else:
            r.update(status="awaiting", reflected_at=None, reflected_by=None)
    return calendar


def latest_and_next(calendar: dict | None) -> tuple[dict | None, dict | None]:
    releases = (calendar or {}).get("releases") or []
    done = [r for r in releases if r.get("status") == "in_dashboard"]
    ahead = [r for r in releases if r.get("status") == "upcoming"]
    latest = max(done, key=release_datetime, default=None)
    nxt = min(ahead, key=release_datetime, default=None)
    return (
        {k: latest[k] for k in ("label", "publisher", "date", "series")}
        if latest
        else None,
        {k: nxt[k] for k in ("label", "publisher", "date", "time")} if nxt else None,
    )


def awaiting_overdue(calendar: dict | None, now: datetime) -> list[dict]:
    out = []
    for r in (calendar or {}).get("releases") or []:
        hours = r.get("alert_after_hours")
        if (
            r.get("status") not in ("in_dashboard", "not_tracked")
            and hours is not None
            and release_datetime(r) + timedelta(hours=hours) < now
        ):
            out.append(r)
    return out
