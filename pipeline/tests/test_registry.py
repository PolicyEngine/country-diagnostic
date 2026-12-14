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


def test_ids_unique_and_tabs_known():
    r = registry.load()
    assert len(r.ids) == len(set(r.ids))
    assert {s.tab for s in r.series if s.heatmap} <= set(registry.TABS)
