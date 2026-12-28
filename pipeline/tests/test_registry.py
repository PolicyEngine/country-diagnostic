"""The series registry stays in step with plan.yaml (81 sources)."""

import yaml
from country_diagnostic_data import registry
from country_diagnostic_data.paths import REPO_ROOT


def _plan():
    return yaml.safe_load((REPO_ROOT / "plan.yaml").read_text())


def test_every_plan_source_is_a_series_or_listed_as_excluded():
    plan_ids = [d["id"] for d in _plan()["data_sources"]]
    assert len(plan_ids) == 81
    r = registry.load()
    covered = {s.plan_id for s in r.series} | {e["plan_id"] for e in r.excluded}
    assert set(plan_ids) == covered
    assert all(e.get("reason") for e in r.excluded)


def test_ons_series_match_plan_cdid_and_dataset():
    sources = {d["id"]: d for d in _plan()["data_sources"]}
    for s in registry.load().series:
        if s.source["kind"] != "ons" or s.plan_id != s.id:
            continue
        plan = sources[s.plan_id]
        text = yaml.safe_dump(plan)
        assert s.source["series_id"] in text, s.id
        assert (
            f"/{s.source['series_id'].lower()}/{s.source['dataset'].lower()}"
            in s.source["uri"]
        ), s.id


def test_receipts_colour_row_is_jw2o_and_hmrc_rows_have_short_history():
    r = registry.load()
    assert r.get("receipts_total").source["series_id"] == "JW2O"
    assert {
        s.source["kind"]
        for s in r.series
        if s.id.startswith("receipts_") and s.id != "receipts_total"
    } == {"hmrc"}


def test_consumer_credit_row_is_the_banks_own_growth_rate():
    """The heat map shows the Bank of England's published 12-month growth
    rate; a change worked out from the stock counts write-offs as repayment."""
    r = registry.load()
    row = r.get("cons_credit_growth")
    assert (row.source["codes"], row.transform, row.unit) == (
        ["LPMB4TC"],
        "level",
        "percent",
    )
    assert row.heatmap
    stock = r.get("cons_credit")
    assert not stock.heatmap and stock.transform == "level"


def test_ids_unique_and_tabs_known():
    r = registry.load()
    assert len(r.ids) == len(set(r.ids))
    assert {s.tab for s in r.series if s.heatmap} <= set(registry.TABS)


def test_every_heatmap_and_dial_series_says_which_way_is_better(tmp_path):
    """The colours read `good`: higher, lower or neutral, for every heat-map
    or dial series in both countries; a missing one stops the load."""
    import json

    from country_diagnostic_data.us import registry as us_registry

    for reg in (registry.load(), us_registry.load()):
        shown = [s for s in reg.series if s.heatmap or s.dial]
        assert shown and all(s.good in registry.GOOD for s in shown)
    # Inflation is better lower, output higher, Bank Rate neither
    uk = registry.load()
    assert uk.get("cpi").good == "lower"
    assert uk.get("gdp_3m3m").good == "higher"
    assert uk.get("bank_rate").good == "neutral"
    # The published files carry it on every row and dial
    for c in ("uk", "us"):
        data = REPO_ROOT / "public" / "data" / c
        for f in sorted((data / "heatmap").glob("*.json")):
            for g in json.loads(f.read_text())["groups"]:
                assert all(r["good"] in registry.GOOD for r in g["rows"]), f
        dials = json.loads((data / "dials.json").read_text())["dials"]
        assert all(d["good"] in registry.GOOD for d in dials)
    # A heat-map series without it is refused
    raw = yaml.safe_load(registry.REGISTRY_FILE.read_text())
    first = next(s for s in raw["series"] if s.get("heatmap"))
    first.pop("good")
    bad = tmp_path / "series.yaml"
    bad.write_text(yaml.safe_dump(raw))
    try:
        registry.load(bad)
    except ValueError as e:
        assert first["id"] in str(e)
    else:
        raise AssertionError("a heat-map series without good loaded")
