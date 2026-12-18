"""US detail rows (December 2026 extension): the regional-Fed, Census, FRED
and BEA-breadth parsers on small inline fixtures, the derived series, the
BLS batch split and the heat-map importance and folding fields."""

from datetime import date

import pytest
from country_diagnostic_data.http import FetchError
from country_diagnostic_data.us import breadth, build, fred, regional
from country_diagnostic_data.us import fetch as us_fetch
from country_diagnostic_data.us import registry as us_registry


def test_dallas_trimmed_mean_takes_the_12_month_column():
    rows = [
        ["", "", "", "", "Trimmed mean PCE inflation rate"],
        ["", "1-month", "6-month", "12-month", ""],
        ["2026-09-01", "2.1", "2.2", "#NAN", ""],
        ["2026-10-01", "2.83", "2.39", "2.37", ""],
    ]
    assert regional.parse_dallas(rows) == [
        {"period": "2026-10", "value": 2.37, "label": None}
    ]


def test_cleveland_median_chains_monthly_changes():
    text = "date ,mcpi_monthly_chg,mcpi_ann_monthly_chg\n1/1/2025,0.01,12\n2/1/2025,0.02,24\n"
    obs = regional.parse_cleveland_median(text)
    assert [o["period"] for o in obs] == ["2025-01", "2025-02"]
    assert obs[1]["value"] == pytest.approx(100 * 1.01 * 1.02)


def test_cleveland_expectations_are_returned_in_percent():
    rows = [
        [
            "Model Output Date",
            " 1 year Expected Inflation",
            " 10 year Expected Inflation",
        ],
        ["2026-12-01", "0.0331", "0.0270"],
    ]
    assert regional.parse_cleveland_ie(rows, 10)[0]["value"] == pytest.approx(2.7)


def test_mbos_dates_and_columns():
    text = "DATE,GAC,GAF\nMay-68,32.2,20.0\nDec-26,2.3,26.4\n"
    obs = regional.parse_mbos(text, "GAF")
    assert obs == [
        {"period": "1968-05", "value": 20.0, "label": None},
        {"period": "2026-12", "value": 26.4, "label": None},
    ]


def test_gscpi_epu_and_construction_rows():
    assert regional.parse_gscpi(
        [["Date", "GSCPI"], ["", ""], ["30-Nov-2026", "1.07867"]]
    ) == [{"period": "2026-11", "value": 1.0787, "label": None}]
    assert regional.parse_epu(
        [["Year", "Month", "Index"], ["2026", "11.0", "236.4"], ["Source", "", ""]]
    ) == [{"period": "2026-11", "value": 236.4, "label": None}]
    rows = [
        ["Month", "United States"],
        ["", "Total"],
        ["2026-11-01", "1191.0"],
        ["Source: Census", ""],
    ]
    assert regional.parse_nrc(rows) == [
        {"period": "2026-11", "value": 1191.0, "label": None}
    ]


def test_spf_long_run_rows_are_quarterly():
    rows = [["YEAR", "QUARTER", "CPI10"], [2026.0, 4.0, 2.491], [2026.0, 3.0, "#N/A"]]
    assert regional.parse_spf_long(rows, "CPI10") == [
        {"period": "2026-Q4", "value": 2.491, "label": "survey of 2026-11"}
    ]


def test_fred_rejects_a_page_that_is_not_its_csv():
    with pytest.raises(FetchError):
        fred.parse("<html><body>checking your browser</body></html>", "ICSA")


def test_fred_weekly_claims_average_completed_months_only():
    text = "observation_date,ICSA\n2026-11-07,200000\n2026-11-14,210000\n2026-12-05,195000\n"
    obs = fred.to_monthly(fred.parse(text, "ICSA"), "mean", date(2026, 12, 18))
    assert obs == [
        {"period": "2026-11", "value": 205000.0, "label": "average of 2 weekly figures"}
    ]


def test_breadth_weights_by_nominal_spending():
    cats = [
        {"price": "P1", "nominal": "N1"},
        {"price": "P2", "nominal": "N2"},
    ]
    data = {
        "P1": [
            {"period": "2025-10", "value": 100.0},
            {"period": "2026-10", "value": 105.0},
        ],
        "P2": [
            {"period": "2025-10", "value": 100.0},
            {"period": "2026-10", "value": 99.0},
        ],
        "N1": [{"period": "2026-10", "value": 300.0}],
        "N2": [{"period": "2026-10", "value": 100.0}],
    }
    assert breadth.compute(data, cats, "above_3")[0]["value"] == 75.0
    assert breadth.compute(data, cats, "below_0")[0]["value"] == 25.0


def test_breadth_categories_are_pinned_and_unique():
    cats = breadth.categories()
    assert len(cats) == 216
    assert len({c["price"] for c in cats}) == len(cats)


def test_sahm_rule_and_a_missing_month():
    months = [f"{y}-{m:02d}" for y in (2024, 2025) for m in range(1, 13)]
    months += ["2026-01", "2026-02", "2026-03"]
    rates = [4.0] * 24 + [4.5, 4.8, 5.1]
    obs = [{"period": p, "value": v} for p, v in zip(months, rates, strict=True)]
    out = {o["period"]: o["value"] for o in build.sahm(obs)}
    assert out["2026-03"] == pytest.approx((4.5 + 4.8 + 5.1) / 3 - 4.0)
    obs[months.index("2025-10")]["value"] = None  # no survey
    out = {o["period"]: o for o in build.sahm(obs)}
    assert out["2025-11"]["label"] == "3-month average of the months available"
    assert out["2025-09"]["label"] is None


def test_bls_batches_split_by_committed_history(monkeypatch):
    calls = []

    def fake_fetch_api(fetcher, ids, start, end, notes):
        calls.append((tuple(ids), start))
        return {
            i: {
                "seriesID": i,
                "data": [{"year": "2026", "period": "M01", "value": "1"}],
            }
            for i in ids
        }

    monkeypatch.setattr(us_fetch.bls, "fetch_api", fake_fetch_api)
    monkeypatch.setattr(us_fetch, "_has_history", lambda sid: sid == "cpi")
    reg = us_registry.load()
    out = us_fetch.fetch_all(reg, None, date(2026, 12, 18), only={"cpi", "u1"})
    assert out["cpi"].status == "ok" and out["u1"].status == "ok"
    assert sorted(calls) == [(("CUUR0000SA0",), 2025), (("LNS13025670",), 2007)]


def test_detail_rows_carry_importance_and_folded_groups():
    reg = us_registry.load()
    for tab, folded in reg.folded_groups.items():
        order = reg.groups[tab]
        assert set(folded) <= set(order)
        # headline groups come before every folded group
        first_folded = min(order.index(g) for g in folded)
        assert all(g in folded for g in order[first_folded:]), tab
    for s in reg.series:
        if s.heatmap and s.group in reg.folded_groups.get(s.tab, []):
            assert s.extra.get("importance") in (1, 2, 3), s.id
