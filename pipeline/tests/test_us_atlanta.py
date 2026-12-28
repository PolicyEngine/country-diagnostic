"""The Atlanta Fed Wage Growth Tracker: the link on its page, the workbook
(a small one built here) and what a failure of the source does."""

from datetime import date, datetime

import pytest
from country_diagnostic_data.http import FetchError
from country_diagnostic_data.us import atlanta, export
from country_diagnostic_data.us import fetch as us_fetch
from country_diagnostic_data.us import registry as us_registry
from openpyxl import Workbook

LINK = "/-/media/Project/Atlanta/data/wage-growth-tracker/wage-growth-data.xlsx"
PAGE = f'<a href="/other.xlsx">x</a><a href="{LINK}">Data</a><a href="{LINK}">Again</a>'
TITLE = "Sources: CPS.  Reported as 3-month moving averages of monthly series"
HEADER = [None, "Overall: Weighted", "Services", "Overall"]
MONTHS = [
    [datetime(2026, 8, 1), 4.3, 3.9, 4.1],
    [datetime(2026, 9, 1), 4.2, 3.7, 3.9],
    [datetime(2026, 10, 1), ".", ".", "."],
    [datetime(2026, 11, 1), 4.1, 3.6, 3.9],
]


class Site:
    """The page and its workbook, as the fetcher returns them."""

    def __init__(self, path, page=PAGE):
        self.path, self.page, self.urls = path, page, []

    def get_text(self, url, max_age=None):
        self.urls.append(url)
        return self.page

    def get_file(self, url, max_age=None):
        self.urls.append(url)
        return self.path


def site(tmp_path, title=TITLE, header=HEADER, months=MONTHS, sheet="data_overall"):
    wb = Workbook()
    wb.active.title = "Definitions"
    ws = wb.create_sheet(sheet)
    for row in ([title], header, *months):
        ws.append(row)
    path = tmp_path / "wgt.xlsx"
    wb.save(path)
    return Site(path)


def test_reads_the_overall_column_and_keeps_a_missing_month_empty(tmp_path):
    s = site(tmp_path)
    obs = atlanta.fetch(s)
    assert [(o["period"], o["value"]) for o in obs] == [
        ("2026-08", 4.1),
        ("2026-09", 3.9),
        ("2026-10", None),
        ("2026-11", 3.9),
    ]
    # the address comes from the page
    assert s.urls == [atlanta.PAGE, f"https://www.atlantafed.org{LINK}"]


@pytest.mark.parametrize(
    "change, message",
    [
        ({"sheet": "Overall 12ma"}, "no 'data_overall' sheet"),
        ({"header": [None, "Overall: Weighted", "Services", "All"]}, "no 'Overall'"),
        ({"title": "Reported as 12-month moving averages"}, "no longer says"),
        ({"months": [[datetime(2026, 11, 1), 4.1, 3.6, "n/a"]]}, "not a number"),
        ({"months": [["Nov-26", 4.1, 3.6, 3.9]]}, "a value with no month"),
    ],
)
def test_a_changed_workbook_fails_loudly(tmp_path, change, message):
    with pytest.raises(FetchError, match=message):
        atlanta.fetch(site(tmp_path, **change))


@pytest.mark.parametrize(
    "page",
    [
        "<html>moved</html>",
        '<a href="https://example.com/wage-growth-data.xlsx">x</a>',
        PAGE + '<a href="/old/wage-growth-data-2024.xlsx">x</a>',
    ],
)
def test_the_page_must_link_one_workbook_on_the_banks_site(page):
    with pytest.raises(FetchError, match="expected one"):
        atlanta.workbook_url(page)


def test_a_failure_marks_the_series_and_does_not_stop_the_run():
    class Down:
        def get_text(self, url, max_age=None):
            raise FetchError("HTTP 404")

        get_file = get_text

    out = us_fetch.fetch_all(
        us_registry.load(), Down(), date(2026, 12, 26), only={"atl_wgt"}
    )
    assert out["atl_wgt"].status == "failed"
    assert "404" in out["atl_wgt"].error


def test_registry_entry_is_neutral_nominal_and_left_out_of_the_downloads():
    reg = us_registry.load()
    s = reg.get("atl_wgt")
    assert (s.tab, s.group, s.good, s.dial) == ("pay", "Earnings", "neutral", None)
    assert "not adjusted for inflation" in s.label and "same people" in s.label
    assert s.source["url"] == atlanta.PAGE
    assert "atl_wgt" not in {x.id for x in export._subset(reg).series}
    assert "atl_wgt" not in {e["plan_id"] for e in reg.excluded}
