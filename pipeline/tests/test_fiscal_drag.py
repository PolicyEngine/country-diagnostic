"""Fiscal drag job output (not run: the population step needs Modal)."""

import json

from country_diagnostic_data import modal_fiscal_drag as fd
from country_diagnostic_data.paths import PUBLIC_DATA, SCHEMAS_DIR
from jsonschema import Draft202012Validator

SCHEMA = Draft202012Validator(
    json.loads((SCHEMAS_DIR / "fiscal_drag.schema.json").read_text())
)


def test_cpi_indexation_rounds_up_as_each_section_says():
    # s.57: £12,570 raised by September 2021 CPI (3.1%) = £12,959.67 -> £12,960
    assert fd.cpi_uprated(12570, [3.1], fd.PA_STEP) == 12960
    # s.21: £37,700 raised by 3.1% = £38,868.70 -> £38,900
    assert fd.cpi_uprated(37700, [3.1], fd.BAND_STEP) == 38900
    # an exact multiple stays: £10,000 raised by 10% is £11,000
    assert fd.cpi_uprated(10000, [10.0], fd.BAND_STEP) == 11000


def test_threshold_rows_are_indexed_to_2021_22():
    kab9 = json.loads((PUBLIC_DATA / "series" / "awe_total_level.json").read_text())[
        "observations"
    ]
    earnings = fd.earnings_by_year(kab9, [2021, 2022])
    assert earnings[2021][1] == 12
    rows = fd.threshold_rows(
        {2021: 12570, 2022: 12570}, {2021: 50270, 2022: 50270}, earnings
    )
    assert (
        rows[0]["year"] == "2021-22"
        and rows[0]["personal_allowance"] == 100
        and rows[0]["earnings_index"] == 100
    )
    assert rows[1]["personal_allowance"] == 100 and rows[1]["earnings_index"] > 100


def test_pending_and_ready_payloads_match_the_schema_and_the_page():
    """src/utils/dataContract.js readFiscalDrag: pending unless status 'ready';
    the cards read tax_year, thresholds[{year, personal_allowance, higher_rate,
    earnings_index}] and extra{taxpayers, higher_rate_taxpayers}."""
    assert list(SCHEMA.iter_errors(fd.pending_payload())) == []
    rows = fd.threshold_rows({2021: 12570}, {2021: 50270}, {2021: (600.0, 12)})
    ready = dict(
        fd.pending_payload(),
        status="ready",
        tax_year="2026-27",
        thresholds=rows,
        extra={"taxpayers": 1.0, "higher_rate_taxpayers": 2.0},
        counts={
            "frozen": {"taxpayers": 3.0, "higher_rate_taxpayers": 4.0},
            "cpi_uprated": {"taxpayers": 2.0, "higher_rate_taxpayers": 2.0},
        },
        dataset="certified default",
        policyengine={"version": "6.28.0", "policyengine_uk": "3.0.1"},
        generated_at="2026-12-14T00:00:00Z",
    )
    ready.pop("note")
    assert list(SCHEMA.iter_errors(ready)) == []
    assert {"year", "personal_allowance", "higher_rate", "earnings_index"} <= set(
        rows[0]
    )
    broken = dict(ready, thresholds=[])
    assert list(SCHEMA.iter_errors(broken))


def _partial():
    years = range(2021, 2031)
    kab9 = json.loads((PUBLIC_DATA / "series" / "awe_total_level.json").read_text())[
        "observations"
    ]
    sept = {"2021": 3.1, "2022": 10.1, "2023": 6.7, "2024": 1.7, "2025": 3.8}
    return fd.partial_payload(
        {y: 12570.0 for y in years}, {y: 37700.0 for y in years}, sept, kab9, 2026
    )


def test_partial_payload_without_modal():
    """Thresholds frozen at £12,570 and £50,270 (gov.uk income tax rates,
    2021-22 to 2026-27); the counterfactual uses September CPI only."""
    p = _partial()
    assert list(SCHEMA.iter_errors(p)) == []
    assert p["status"] == "partial" and p["extra"] is None
    assert [r["year"] for r in p["thresholds"]][::9] == ["2021-22", "2030-31"]
    assert {r["higher_rate_gbp"] for r in p["thresholds"]} == {50270.0}
    assert [r["in_force"] for r in p["thresholds"]].count(True) == 6
    cf = p["counterfactual_thresholds"]
    # 12570 -> 12960 (3.1%) -> 14270 (10.1%) -> 15230 -> 15490 -> 16080
    assert cf["personal_allowance_gbp"] == 16080
    # basic rate limit 37700 -> 38900 -> 42900 -> 45800 -> 46600 -> 48400
    assert [r["higher_rate_gbp"] for r in cf["by_year"]] == [
        50270,
        51860,
        57170,
        61030,
        62090,
        64480,
    ]
    assert cf["higher_rate_gbp"] == 64480
    assert cf["by_year"][-1]["year"] == "2026-27"  # no September 2026 CPI given
    assert list(
        SCHEMA.iter_errors(
            dict(p, extra={"taxpayers": 1.0, "higher_rate_taxpayers": 1.0})
        )
    )


def test_merge_keeps_modal_result_and_partial_fields():
    partial = _partial()
    ready = {
        "status": "ready",
        "tax_year": "2026-27",
        "thresholds": partial["thresholds"][:6],
        "extra": {"taxpayers": 1.0, "higher_rate_taxpayers": 2.0},
        "counts": {},
        "counterfactual_thresholds": {
            "personal_allowance_gbp": 16080,
            "higher_rate_gbp": 64480,
        },
        "dataset": "certified default",
    }
    after_modal = fd.merge(partial, ready)
    assert after_modal["extra"] == ready["extra"] and "note" not in after_modal
    assert len(after_modal["thresholds"]) == 10
    assert after_modal["counterfactual_thresholds"]["by_year"]
    again = fd.merge(after_modal, _partial())  # next daily UK build
    assert again["status"] == "ready" and again["extra"] == ready["extra"]
    assert again["counts"] == {} and again["dataset"] == "certified default"


def test_committed_file_is_consistent():
    from country_diagnostic_data.validate import fiscal_drag_errors

    committed = json.loads((PUBLIC_DATA / "fiscal_drag.json").read_text())
    assert list(SCHEMA.iter_errors(committed)) == []
    assert fiscal_drag_errors() == []
