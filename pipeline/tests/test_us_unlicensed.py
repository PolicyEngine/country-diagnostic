"""The University of Michigan and Freddie Mac series are not shown: their
terms need a licence or written consent. Nothing may fetch them, and no
published file may still hold them."""

from country_diagnostic_data.us import registry as us_registry
from country_diagnostic_data.us.paths import US_DATA

NOT_LICENSED = {
    "umich_1y", "umich_5y", "umich_sentiment", "umich_current",
    "umich_expectations", "mort_30y", "mort_15y",
}  # fmt: skip


def test_registry_lists_them_as_excluded_with_a_reason():
    r = us_registry.load()
    assert not NOT_LICENSED & {s.id for s in r.series}
    reasons = {e["plan_id"]: e["reason"] for e in r.excluded}
    assert all(reasons[i].startswith("Licence:") for i in NOT_LICENSED)
    assert not [
        s.id
        for s in r.series
        if "umich" in str(s.source.get("url")) or "freddiemac" in str(s.source)
    ]


def test_every_published_series_file_is_in_the_registry():
    """A series taken out of the registry must take its file with it: the
    build never deletes one."""
    ids = {s.id for s in us_registry.load().series}
    assert not {p.stem for p in (US_DATA / "series").glob("*.json")} - ids


def test_no_heat_map_or_manifest_source_holds_them():
    for path in [*(US_DATA / "heatmap").glob("*.json"), US_DATA / "manifest.json"]:
        text = path.read_text()
        for i in NOT_LICENSED:
            assert f'"series": "{i}"' not in text, (path.name, i)
            assert f'"id": "{i}"' not in text, (path.name, i)
