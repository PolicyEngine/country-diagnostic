"""Ofgem's price cap, on a small workbook built here with the real one's
labels, spellings and blank columns. Levels are Ofgem's of 25 Nov 2026."""

from datetime import date, datetime

import pytest
from country_diagnostic_data import fetch, registry
from country_diagnostic_data.http import FetchError
from country_diagnostic_data.sources import ofgem
from openpyxl import Workbook, load_workbook

TODAY = date(2026, 12, 26)
CAPS = [
    ("Oct 2018 - Mar 2019", 945.02),
    ("Apr 2019 - Sep 2019", 1039.40),
    ("Oct 2019 - Mar 2020", 979.42),
    ("Apr 2020 - Sep 2020", 967.08),
    ("Oct 2020 - Mar 2021", 898.69),
    ("Apr 2021 - Sep 2021", 978.97),
    ("Oct 2021 - Mar 2022", 1092.57),
    ("Apr 2022 - Sep 2022", 1673.14),
    ("", None),  # the real sheet has a blank column here
    ("Oct 2022 - Dec 2022", 2972.34),
    ("Jan 2023 - Mar 2023", 3582.18),
    ("Apr 2023 - June 2023", 2762.31),
    ("Jul 2023 - Sept 2023", 1765.58),
    ("Oct 2023 - Dec 2023", 1641.47),
    ("Jan 2024 - Mar 2024", 1722.77),
    ("April 2024 - June 2024", 1520.45),
    ("July 2024 - September 2024", 1413.65),
    ("Oct 2024 - Dec 2024", 1543.34),
    ("Jan 2025 - Mar 2025", 1561.49),
    ("Apr 2025 - June 2025", 1655.11),
    ("Jul 2025 - Sept 2025", 1541.38),
    ("Oct 2025 - Dec 2025", 1576.21),
    ("Jan 2026 - Mar 2026", 1583.92),
    ("Apr 2026 - June 2026", 1477.08),
    ("Jul 2026 - Sept 2026", 1663.37),
    ("Oct 2026 - Dec 2026", 1723.36),
    ("Jan 2027 - Mar 2027", 2166.36),
]
FILE = "/sites/default/files/2026-11/annex-9.xlsx"


def _link(href, text):
    return f'<a class="x" href="{href}"><span>{text}</span> [XLSX, 1MB]</a>'


PAGE = "\n".join(
    [
        # An older period first: the newest is found by its dates, not its place
        _link(
            "/old.xlsx",
            "Final levelised cap rates model (Annex 9): 1 October to 31 December 2026",
        ),
        _link(
            FILE,
            "Final levelised cap rates model (Annex&nbsp;9): 1 January to 31 March 2027",
        ),
        _link("/pre.xlsx", "Energy price cap levels: Pre-levelised rates model"),
    ]
)


# As in the real file, misspelling included
USE = "m (benchnark, kWh electricity; benchmark, kWh gas)"


def _write(path, headline=2166.36, use=USE):
    wb = Workbook()
    front = wb.active
    front.title = "Front sheet"
    front.append(["", "Version Control", "Date Published"])
    front.append(["", "v1.0", "23/11/2023"])
    front.append(["", "v1.12", datetime(2026, 11, 25)])

    a = wb.create_sheet(ofgem.HEADLINE_SHEET)
    a.append(["", "28AD Charge Restriction Period:", "January 2027 - March 2027"])
    a.append(["", "Other Payment Method"])
    a.append(["", "Charge Restriction Region", "Gas", "", "Dual fuel (implied)"])
    a.append(["", "", "Nil kWh", "m (benchmark, kWh)", "Nil kWh", use])
    a.append(["", "GB average", 103.06, 1094.47, 302.96, 2111.63])
    a.append(["", "GB average, inc VAT", 108.21, 1149.20, 308.11, headline])

    c = wb.create_sheet(ofgem.HISTORY_SHEET)
    c.append(["", "Electricity: Single-rate", 2.5, 2.7])
    c.append(["", "Gas", 9.5, 11.5])
    n = len(CAPS)
    for method, scale in (("Other Payment Method", 1), ("Standard Credit", 1.1)):
        c.append(["", method])
        c.append([])
        c.append(["", "Gas"] + [""] * (n + 1) + ["Dual fuel (implied)"])
        for title, share in (("Nil consumption", 0.2), ("Typical consumption", 1)):
            labels = [label for label, _ in CAPS]
            values = [v and v * share * scale for _, v in CAPS]
            half = [v and v / 2 for v in values]
            ex_vat = [v and v / 1.05 for v in values]
            c.append(["", title, *labels, "", title, *labels])
            c.append(["", "Total_GB average", *half, "", "Total_GB average", *ex_vat])
            c.append(["", "Total inc VAT", *half, "", "Total inc VAT", *values])
    wb.save(path)
    return path


@pytest.fixture
def workbook(tmp_path):
    return _write(tmp_path / "annex9.xlsx")


class FakeFetcher:
    def __init__(self, path, page=PAGE):
        self.path, self.page, self.asked = path, page, []

    def get_text(self, url):
        return self.page

    def get_file(self, url):
        self.asked.append(url)
        return self.path


def test_newest_final_model_is_found_by_its_text():
    url, month = ofgem.latest_model_link(PAGE)
    assert (url, month) == ("https://www.ofgem.gov.uk" + FILE, "2027-03")
    with pytest.raises(FetchError, match="Annex 9"):
        ofgem.latest_model_link(_link("/pre.xlsx", "Pre-levelised rates model"))


def test_cap_by_quarter(workbook):
    fetcher = FakeFetcher(workbook)
    cap = ofgem.fetch_cap(fetcher, TODAY)
    assert fetcher.asked == ["https://www.ofgem.gov.uk" + FILE]
    obs = {o["period"]: (o["value"], o["label"]) for o in cap["observations"]}
    # From the cap's first quarter to the current period, every quarter
    assert len(obs) == 33
    assert min(obs) == "2019-Q1"
    assert obs["2019-Q1"] == (945.02, "2019 JAN-MAR")
    # A 6-month cap in both its quarters
    assert obs["2021-Q4"] == obs["2022-Q1"] == (1092.57, "2021 OCT-MAR")
    # 3-month caps, whichever way the month is spelt
    assert obs["2023-Q3"] == (1765.58, "2023 JUL-SEP")
    assert obs["2024-Q3"] == (1413.65, "2024 JUL-SEP")
    # Direct Debit including VAT, Ofgem's announced £2,166
    assert obs["2027-Q1"] == (2166.36, "2027 JAN-MAR")
    assert cap["release"]["last_release"] == "2026-11-25"
    assert "2,500 kWh of electricity and 9,500 kWh of gas" in cap["notes"][0]


def test_history_must_end_on_the_headline(tmp_path):
    # The pre-levelised model's figure
    path = _write(tmp_path / "x.xlsx", headline=2157.69)
    with pytest.raises(FetchError, match="sheet 1a"):
        ofgem.fetch_cap(FakeFetcher(path), TODAY)


def test_the_headline_row_may_state_the_vat_rate(workbook):
    wb = load_workbook(workbook)
    for row in wb[ofgem.HEADLINE_SHEET].iter_rows():
        for c in row:
            if c.value == "GB average, inc VAT":
                c.value = "GB average, inc VAT (at 5%)"
    wb.save(workbook)
    cap = ofgem.fetch_cap(FakeFetcher(workbook), TODAY)
    assert cap["observations"][-1]["value"] == 2166.36


def test_a_page_without_the_current_cap_fails(workbook):
    with pytest.raises(FetchError, match="after 2027-03"):
        ofgem.fetch_cap(FakeFetcher(workbook), date(2027, 4, 1))


@pytest.mark.parametrize(
    ("sheet", "label"),
    [
        (ofgem.HISTORY_SHEET, "Total inc VAT"),
        (ofgem.HISTORY_SHEET, "Typical consumption"),
        (ofgem.HISTORY_SHEET, "Dual fuel (implied)"),
        (ofgem.HISTORY_SHEET, "Other Payment Method"),
        (ofgem.HISTORY_SHEET, "Jan 2025 - Mar 2025"),
        (ofgem.HEADLINE_SHEET, "GB average, inc VAT"),
        (ofgem.HEADLINE_SHEET, "Dual fuel (implied)"),
    ],
)
def test_a_changed_label_fails_loudly(workbook, sheet, label):
    wb = load_workbook(workbook)
    cells = [c for row in wb[sheet].iter_rows() for c in row if c.value == label]
    # The first table's only: the next payment method's must not stand in
    direct_debit = min(c.row for c in cells)
    if label in ("Total inc VAT", "Jan 2025 - Mar 2025"):
        # below the "Nil consumption" table
        direct_debit = sorted({c.row for c in cells})[1]
    for c in cells:
        if c.row == direct_debit:
            c.value = "Something else"
    wb.save(workbook)
    with pytest.raises(FetchError, match="Ofgem"):
        ofgem.fetch_cap(FakeFetcher(workbook), TODAY)


def test_a_failure_marks_only_this_series(workbook):
    reg = registry.load()
    broken = FakeFetcher(workbook, page="<html>moved</html>")
    out = fetch.fetch_all(reg, broken, TODAY, only={"ofgem_cap"})
    assert out["ofgem_cap"].status == "failed"
    assert "Annex 9" in out["ofgem_cap"].error
    out = fetch.fetch_all(reg, FakeFetcher(workbook), TODAY, only={"ofgem_cap"})
    assert out["ofgem_cap"].status == "ok"
    assert out["ofgem_cap"].observations[-1]["value"] == 2166.36
