"""Fiscal drag job output (not run: the population step needs Modal)."""

import json

from country_diagnostic_data import modal_fiscal_drag as fd
from country_diagnostic_data.paths import PUBLIC_DATA, SCHEMAS_DIR
from jsonschema import Draft202012Validator

SCHEMA = Draft202012Validator(
    json.loads((SCHEMAS_DIR / "fiscal_drag.schema.json").read_text())
)


def test_cpi_indexation_rounds_up_to_ten_pounds():
    # £12,570 raised by September 2021 CPI (3.1%) = £12,959.67 -> £12,960
    assert fd.cpi_uprated(12570, [3.1]) == 12960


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
