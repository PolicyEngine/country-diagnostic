"""US series read from their own publisher rather than FRED: Census M3, the
Labor Department's weekly claims, the Cleveland Fed's trimmed mean and the
Atlanta Fed's sticky- and flexible-price CPI."""

import io
import zipfile
from datetime import date
from pathlib import Path

import httpx
import pytest
from country_diagnostic_data.http import FetchError
from country_diagnostic_data.us import census, files, regional
from country_diagnostic_data.us import fetch as us_fetch
from country_diagnostic_data.us import registry as us_registry
from country_diagnostic_data.us.http import USFetcher
from country_diagnostic_data.us.paths import US_DATA

# The US list before it was cut to the model inputs (29 December 2026): the
# fetchers of the series left out are still in the package
FULL_US = Path(__file__).parent / "fixtures" / "us_series_before_trim.yaml"

HTML = "<!DOCTYPE html><html><body>Access denied</body></html>"
TODAY = date(2026, 12, 27)


# --- Census M3 -----------------------------------------------------------------------


def m3_file(updated: str, rows: list[str], last: str = "Nov-2026") -> str:
    return f"""CATEGORIES
cat_idx,cat_code,cat_desc,cat_indent
1,MDM,"Durable Goods",0
2,NXA,"Nondefense Capital Goods Excluding Aircraft",0


DATA TYPES
dt_idx,dt_code,dt_desc,dt_unit
1,VS,"Value of Shipments",MLN$
2,NO,"New Orders",MLN$


TIME PERIODS
per_idx,per_name
1,Feb-1992
2,Oct-2026
3,{last}


NOTES
"A note, with a comma."


DATA UPDATED ON
{updated}


DATA
per_idx,cat_idx,dt_idx,geo_idx,is_adj,val
{chr(10).join(rows)}
"""


ADVANCE = m3_file(
    "Wednesday, 23-Dec-26 07:34:11 EST",
    ["1,1,2,1,0,999", "1,1,2,1,1,100", "2,1,2,1,1,346253", "3,1,2,1,1,340567"],
)
FULL = m3_file(
    "Thursday, 03-Dec-26 09:02:41 EST",
    ["1,1,2,1,1,100", "2,1,2,1,1,346848", "3,1,2,1,1,NA"],
)


def values(obs):
    return {o["period"]: o["value"] for o in obs}


def test_m3_takes_the_file_updated_last_whatever_the_order():
    a, f = census.parse_m3(ADVANCE), census.parse_m3(FULL)
    for order in ([a, f], [f, a]):
        assert values(census.m3_series(order, "MDM", "NO")) == {
            "1992-02": 100.0,
            "2026-10": 346253.0,
            "2026-11": 340567.0,
        }


def test_m3_full_report_wins_once_it_is_the_newer_and_keeps_later_months():
    full = census.parse_m3(
        m3_file("Thursday, 07-Jan-27 10:00:00 EST", ["1,1,2,1,1,101", "2,1,2,1,1,7"])
    )
    assert values(census.m3_series([census.parse_m3(ADVANCE), full], "MDM", "NO")) == {
        "1992-02": 101.0,
        "2026-10": 7.0,
        "2026-11": 340567.0,
    }


def test_m3_rejects_a_missing_series_a_short_history_and_a_page():
    a = census.parse_m3(ADVANCE)
    with pytest.raises(FetchError):
        census.m3_series([a], "NXA", "VS")
    short = census.parse_m3(
        m3_file("Wednesday, 23-Dec-26 07:34:11 EST", ["3,1,2,1,1,5"])
    )
    with pytest.raises(FetchError):
        census.m3_series([short], "MDM", "NO")
    with pytest.raises(FetchError):
        census.parse_m3(HTML)


class FileFetcher:
    """get_file from {address fragment: bytes}; a missing one fails."""

    def __init__(self, tmp_path, answers):
        self.tmp_path, self.answers = tmp_path, answers

    def get_file(self, url, max_age=None):
        program = url.rsplit("=", 1)[-1]
        if program not in self.answers:
            raise FetchError(f"HTTP 503 for {url}")
        path = self.tmp_path / program
        path.write_bytes(self.answers[program])
        return path


def zipped(name: str, text: str) -> bytes:
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w") as z:
        z.writestr(name, text)
    return out.getvalue()


def test_m3_needs_both_files_so_the_series_never_steps_back(tmp_path):
    adv, full = zipped("M3ADV-mf.csv", ADVANCE), zipped("M3-mf.csv", FULL)
    both = FileFetcher(tmp_path, {"M3ADV": adv, "M3": full})
    assert len(census.fetch_m3(both)) == 2
    with pytest.raises(FetchError):
        census.fetch_m3(FileFetcher(tmp_path, {"M3": full}))
    with pytest.raises(FetchError):
        census.fetch_m3(FileFetcher(tmp_path, {"M3ADV": HTML.encode(), "M3": full}))
    assert not (tmp_path / "M3ADV").exists()  # a bad answer is not kept


# --- weekly claims -------------------------------------------------------------------


def week(ending: str, initial: str, continued: str) -> str:
    return (
        f"<week><weekEnded>{ending}</weekEnded>"
        f"<InitialClaims><NSA>1</NSA><SF>90.1</SF><SA>{initial}</SA></InitialClaims>"
        f"<ContinuedClaims><NSA>1</NSA><SF>90.1</SF><SA>{continued}</SA></ContinuedClaims></week>"
    )


BLANK = "&#160;"
CLAIMS = (
    '<r539cyNational rundate="12/27/2026">'
    + week("01/07/1967", "208,000", "1,134,000")
    + week("11/21/2026", "200,000", "1,700,000")
    + week("11/28/2026", "210,000", "1,720,000")
    + week("12/19/2026", "195,000", BLANK)
    + week("01/02/2027", BLANK, BLANK)
    + "</r539cyNational>"
).encode()


def test_claims_average_the_weeks_of_completed_months():
    data = files.parse_claims(CLAIMS)
    assert values(files.monthly_mean(data["InitialClaims"], TODAY)) == {
        "1967-01": 208000.0,
        "2026-11": 205000.0,
    }
    assert data["ContinuedClaims"][-1] == ("2026-11-28", 1720000.0)


def test_claims_reject_a_page_and_a_short_history():
    with pytest.raises(FetchError):
        files.parse_claims(HTML.encode())
    with pytest.raises(FetchError):
        files.parse_claims(
            f"<r>{week('11/28/2026', '210,000', '1,720,000')}</r>".encode()
        )


def test_claims_form_is_posted_once_and_a_bad_answer_is_not_cached(tmp_path):
    answers, sent = [HTML.encode(), CLAIMS], []

    def answer(request):
        sent.append(request.content.decode())
        return httpx.Response(200, content=answers[len(sent) - 1])

    fetcher = USFetcher(cache_dir=tmp_path)
    fetcher._wait = lambda host: None
    fetcher.client = httpx.Client(transport=httpx.MockTransport(answer))
    with pytest.raises(FetchError):
        files.fetch_claims(fetcher, TODAY)
    files.fetch_claims(fetcher, TODAY)
    files.fetch_claims(fetcher, TODAY)  # from the cache
    assert len(sent) == 2
    assert "strtdate=1967" in sent[0] and "enddate=2026" in sent[0]


# --- Reserve Banks -------------------------------------------------------------------


def test_trimmed_mean_compounds_twelve_months_and_skips_a_gap():
    head = "date ,trim_monthly_chg,trim_ann_monthly_chg\n"
    rows = [f"{m}/1/2025,0.01,12.7\n" for m in range(1, 13)]
    text = head + "".join(rows) + "1/1/2026,0.02,26.8\n"
    assert values(regional.parse_cleveland_trim(text)) == {
        "2025-12": round((1.01**12 - 1) * 100, 6),
        "2026-01": round((1.01**11 * 1.02 - 1) * 100, 6),
    }
    gap = head + "".join(rows[:5] + rows[6:]) + "1/1/2026,0.02,26.8\n"
    assert regional.parse_cleveland_trim(gap) == []
    with pytest.raises(FetchError):
        regional.parse_cleveland_trim(HTML)


def test_atlanta_reads_the_12_month_column_of_the_measure_asked_for():
    block = ["1-mo annualized percent change", "3-mo a.r.", "12mo"]
    rows = [
        ["Date", "Flexible CPI (monthly)", *block, "Core Sticky CPI (monthly)", *block],
        [date(1967, 2, 1), 0.1, 1.0, "na", "na", 0.2, 2.0, "na", "na"],
        [date(2026, 11, 1), 0.1, 1.0, 2.0, 4.9703548549, 0.2, 2.0, 3.0, 3.2153561],
    ]
    for measure, value in (
        ("Flexible CPI (monthly)", 4.970355),
        ("Core Sticky CPI (monthly)", 3.215356),
    ):
        assert values(regional.parse_atlanta_sticky(rows, measure)) == {
            "2026-11": value
        }
    with pytest.raises(FetchError):
        regional.parse_atlanta_sticky(rows, "Sticky CPI (monthly)")


def test_atlanta_workbook_comes_from_the_page():
    link = '<a href="/-/media/x/sticky-price/sticky-price.xlsx?sc=1&amp;v=2">data</a>'
    assert regional.sticky_workbook_url(link) == (
        "https://www.atlantafed.org/-/media/x/sticky-price/sticky-price.xlsx?sc=1&v=2"
    )
    for page in (HTML, '<a href="https://example.org/sticky-price.xlsx">x</a>'):
        with pytest.raises(FetchError):
            regional.sticky_workbook_url(page)


# --- the registry and a failing publisher --------------------------------------------


def test_nothing_is_read_from_fred():
    """FRED's terms bar storing its content without consent."""
    r = us_registry.load()
    assert not [
        s.id
        for s in r.series
        if s.source["kind"] == "fred" or "stlouisfed" in str(s.source)
    ]
    assert "cfnai_ma3" in {e["plan_id"] for e in r.excluded}
    for path in US_DATA.rglob("*.json"):
        text = path.read_text()
        assert "via FRED" not in text and "stlouisfed.org/graph" not in text, path
        assert '"series": "cfnai_ma3"' not in text, path
        assert '"id": "cfnai_ma3"' not in text, path


def test_a_publisher_that_refuses_fails_its_own_series(monkeypatch):
    def refuse(*_):
        raise FetchError("HTTP 403")

    monkeypatch.setattr(files, "fetch_claims", refuse)
    monkeypatch.setattr(census, "fetch_m3", lambda _: [census.parse_m3(ADVANCE)])
    only = {"initial_claims", "continuing_claims", "durable_orders"}
    out = us_fetch.fetch_all(us_registry.load(FULL_US), None, TODAY, only)
    assert out["durable_orders"].status == "ok"
    assert {out[i].status for i in only - {"durable_orders"}} == {"failed"}
