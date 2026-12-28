"""Parsers on fixtures trimmed from the real files downloaded on 14 Dec 2026.
Expected values are the publishers' latest figures on that day."""

import json

import pytest
from country_diagnostic_data import calendar
from country_diagnostic_data.sources import boe, files, ons


def test_ons_timeseries_and_release(fixtures):
    data = json.loads((fixtures / "ons_d7g7.json").read_text())
    obs = ons.parse_timeseries(data, "M")
    assert obs[-1] == {"period": "2026-10", "value": 3.6, "label": "2026 OCT"}
    assert ons.release_info(data)["last_release"] == "2026-11-18"


def test_ons_lfs_keeps_window_label(fixtures):
    data = json.loads((fixtures / "ons_mgsx.json").read_text())
    last = ons.parse_timeseries(data, "M")[-1]
    # ONS dates the Jul-Sep 2026 LFS quarter by its middle month
    assert (last["period"], last["label"], last["value"]) == (
        "2026-08",
        "2026 JUL-SEP",
        4.6,
    )


def test_dataset_pin_rejects_a_stale_twin(fixtures):
    data = json.loads((fixtures / "ons_d7g7.json").read_text())
    ons.check_pin(data, "D7G7", "MM23", "/d7g7/mm23")
    data["description"]["datasetId"] = "MM22"
    with pytest.raises(ons.DatasetPinError):
        ons.check_pin(data, "D7G7", "MM23", "/d7g7/mm23")


class FakeFetcher:
    def __init__(self, pages):
        self.pages = pages
        self.calls = []

    def get_json(self, url):
        self.calls.append(url)
        return self.pages[url.split("uri=")[-1]]


def test_gdp_comes_from_the_dataset_ons_released_last():
    """PN2 keeps the first estimate after QNA has published the revised one."""

    def page(dataset, released, value):
        return {
            "description": {
                "cdid": "IHYQ",
                "datasetId": dataset,
                "releaseDate": f"{released}T00:00:00.000Z",
            },
            "quarters": [{"date": "2026 Q3", "value": value, "year": "2026"}],
        }

    folder = "/economy/timeseries/ihyq"
    source = {
        "series_id": "IHYQ",
        "dataset": "PN2",
        "uri": f"{folder}/pn2",
        "also_datasets": ["QNA"],
    }
    first = page("PN2", "2026-11-12", "0.7")
    accounts = page("QNA", "2026-12-22", "0.6")
    pages = {f"{folder}/pn2": first, f"{folder}/qna": accounts}
    assert ons.fetch_latest(FakeFetcher(pages), source) is accounts
    # and the page links to the dataset the figure came from
    assert ons.released_in(accounts, source) == {
        "dataset": "QNA",
        "url": f"{ons.API}{folder}/qna",
    }
    # the next quarter's first estimate takes over again
    pages[f"{folder}/pn2"] = page("PN2", "2027-02-12", "0.6")
    assert ons.fetch_latest(FakeFetcher(pages), source) is pages[f"{folder}/pn2"]
    # without other datasets, the pinned one only
    del source["also_datasets"]
    assert ons.fetch_latest(FakeFetcher({f"{folder}/pn2": first}), source) is first


def _snapshot(months):
    names = {"OCT": "October", "NOV": "November", "DEC": "December"}
    return {
        "months": [
            {
                "date": f"2025 {m}",
                "value": str(v),
                "label": f"2025 {m}",
                "year": "2025",
                "month": names[m],
            }
            for m, v in months
        ]
    }


def test_first_published_finds_the_earliest_snapshot_with_the_period():
    v1 = _snapshot([("OCT", 0.8), ("NOV", 0.9)])
    v2 = _snapshot([("OCT", 0.8), ("NOV", 0.9), ("DEC", 1.0)])
    current = _snapshot([("OCT", 0.8), ("NOV", 0.9), ("DEC", 1.2)])
    current["versions"] = [
        {
            "uri": "/x/previous/v1",
            "updateDate": "2026-02-15T07:00:00.000Z",
            "label": "v1",
        },
        {
            "uri": "/x/previous/v2",
            "updateDate": "2026-03-15T07:00:00.000Z",
            "label": "v2",
        },
    ]
    fetcher = FakeFetcher({"/x/previous/v1": v1, "/x/previous/v2": v2})
    found = ons.first_published(fetcher, "/x", current, "M", ["2025-12"], {})
    assert found["2025-12"] == {"value": 1.0, "second": 1.2, "source": "ONS v2"}
    # values found on an earlier run are reused without a fetch
    fetcher.calls.clear()
    assert (
        ons.first_published(
            fetcher,
            "/x",
            current,
            "M",
            ["2025-12"],
            {"2025-12": {"value": 1.0, "second": 1.2}},
        )["2025-12"]["value"]
        == 1.0
    )
    assert fetcher.calls == []


def test_boe_iadb_csv_and_month_last(fixtures):
    data = boe.parse_iadb_csv((fixtures / "boe_iadb.csv").read_text())
    assert data["IUMMNPY"][-1][1] == 5.1491
    assert data["CFMHSDE"][-1][1] == 4.05
    monthly = boe.to_monthly(data["IUDBEDR"], "month_last")
    assert monthly[-1]["period"] == "2026-12" and monthly[-1]["value"] == 4.0


def test_boe_files(fixtures):
    assert boe.parse_ias(fixtures / "ias.xlsx")[-1] == {
        "period": "2026-11",
        "value": 3.472,
        "label": "Nov 2026",
    }
    assert boe.parse_mlar_arrears(fixtures / "mlar.xlsx")[-1]["value"] == 1.097
    glc = boe.parse_glc_spot(fixtures / "glc.xlsx")[-1]
    assert glc["period"] == "2026-11" and round(glc["value"], 2) == 4.68


def test_ons_dataset_files(fixtures):
    assert (
        files.parse_rti(
            fixtures / "rti.xlsx", "1. Payrolled employees (UK)", "Payrolled employees"
        )[-1]["value"]
        == 30247443
    )
    assert (
        files.parse_rti(fixtures / "rti.xlsx", "2. Median pay (UK)", "Median pay")[-1][
            "value"
        ]
        == 2669
    )
    assert files.parse_pipr(fixtures / "pipr.xlsx")[-1] == {
        "period": "2026-10",
        "value": 3.807,
        "label": "2026 OCT",
    }
    assert (
        files.parse_hci(fixtures / "hci.xlsx", "Table 23", "All Households")[-1][
            "value"
        ]
        == 3.9
    )
    assert (
        files.parse_hci(fixtures / "hci.xlsx", "Table 3", "Decile 1")[-1]["value"]
        == 4.1
    )
    groups = files.parse_hci_groups(fixtures / "hci.xlsx")
    assert groups["period"] == "2026-09" and groups["groups"][0] == {
        "group": "All Households",
        "value": 3.9,
    }


def test_govuk_and_other_files(fixtures):
    assert (
        files.parse_hmrc_receipts(fixtures / "NS_Table.xlsx", "Income Tax")[-1][
            "period"
        ]
        == "2026-10"
    )
    assert files.parse_mhclg_222(fixtures / "LiveTable222.xlsx")[-1] == {
        "period": "2026-Q2",
        "value": 35910,
        "label": "2026 Q2",
    }
    assert (
        files.parse_insolvency_csv((fixtures / "insolvency.csv").read_text())[-1][
            "value"
        ]
        == 1757
    )
    assert (
        files.parse_hpi_csv((fixtures / "hpi.csv").read_text())[-1]["value"] == 272642
    )
    assert (
        files.parse_dmp_price_expectations(fixtures / "dmp.xlsx")[-1]["value"] == 3.758
    )
    assert files.latest_dmp_link((fixtures / "dmp.html").read_text()).endswith(
        "monthly-dmp-data-november-2026.xlsx"
    )


def test_ons_release_calendar(fixtures):
    releases = calendar.parse_ons_calendar(
        json.loads((fixtures / "calendar_ons.json").read_text())
    )
    labels = {(r["date"], r["label"]) for r in releases}
    assert ("2026-12-16", "CPI") in labels
    assert ("2026-12-15", "Labour market") in labels
    assert not any("time series" in r["title"].lower() for r in releases)


class _CalendarFetcher:
    def __init__(self, data):
        self.data = data

    def get_json(self, url):
        return self.data


def test_release_calendar_covers_core_topics_and_hand_entered(fixtures):
    from datetime import date

    data = json.loads((fixtures / "calendar_ons.json").read_text())
    cal = calendar.build_calendar(_CalendarFetcher(data), date(2026, 12, 14))
    assert cal["ons_status"] == "ok"
    assert calendar.missing_core_topics(cal["releases"]) == []
    obr = next(h for h in cal["hand_entered"] if h["label"] == "OBR forecast")
    assert obr["next_date"] is None and "No date" in obr["note"]
    boe = next(h for h in cal["hand_entered"] if h["label"] == "Bank Rate decision")
    assert boe["next_date"] == "2026-12-17"


def test_release_calendar_with_no_tracked_releases_fails_and_keeps_previous(fixtures):
    from datetime import date

    data = json.loads((fixtures / "calendar_ons.json").read_text())
    previous = calendar.build_calendar(_CalendarFetcher(data), date(2026, 12, 14))
    empty = calendar.build_calendar(
        _CalendarFetcher({"releases": []}), date(2026, 12, 14), previous=previous
    )
    assert empty["ons_status"].startswith("failed: ONS returned no upcoming releases")
    assert "kept" in empty["ons_status"]
    assert calendar.missing_core_topics(empty["releases"]) == []
    # with nothing to keep, the strip has no ONS dates and the check fails
    bare = calendar.build_calendar(
        _CalendarFetcher({"releases": []}), date(2026, 12, 14)
    )
    assert set(calendar.missing_core_topics(bare["releases"])) == set(
        calendar.CORE_TOPICS
    )


def test_hpi_download_asks_for_english():
    # the site sometimes sends Welsh column names when the language is not given
    assert files.HPI_CSV.endswith("&lang=en")
