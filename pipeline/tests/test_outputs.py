"""The committed public/data passes the CI checks, and the build is reproducible."""

from country_diagnostic_data import export, registry, validate
from country_diagnostic_data.build import read_json
from country_diagnostic_data.paths import PUBLIC_DATA


def test_public_data_matches_schemas():
    assert validate.check_schema() == []


def test_manifest_keys_match_the_page():
    """src/app/page.tsx reads manifest.updated and manifest.data_through[view.value]."""
    m = read_json(PUBLIC_DATA / "manifest.json")
    assert m["updated"]
    for tab in ["prices", "jobs", "pay", "growth", "money_housing", "public_finances"]:
        assert m["data_through"][tab]


def _members(data: bytes) -> dict[str, bytes]:
    import io
    import zipfile

    with zipfile.ZipFile(io.BytesIO(data)) as z:
        return {i.filename: z.read(i.filename) for i in z.infolist()}


def test_downloads_are_reproducible():
    """Same data, same files. Compared member by member: deflate output can
    differ between zlib builds (macOS vs the Ubuntu runner)."""
    r = registry.load()
    payloads = {
        s.id: read_json(PUBLIC_DATA / "series" / f"{s.id}.json") for s in r.series
    }
    assert _members(export.xlsx_bytes(r, payloads)) == _members(
        export.xlsx_bytes(r, payloads)
    )
    assert _members(export.csv_zip_bytes(r, payloads)) == _members(
        (PUBLIC_DATA / "all-data.csv.zip").read_bytes()
    )
    assert _members(export.xlsx_bytes(r, payloads)) == _members(
        (PUBLIC_DATA / "all-data.xlsx").read_bytes()
    )


def test_downloads_say_which_direction_is_better():
    r = registry.load()
    payloads = {
        s.id: read_json(PUBLIC_DATA / "series" / f"{s.id}.json") for s in r.series
    }
    meta, _ = export._rows(r, payloads)
    column = export.META_HEADER.index("better_when")
    better = {row[0]: row[column] for row in meta}
    assert better["cpi"] == "Lower"
    assert better["gdp_qoq"] == "Higher"
    assert better["gilt_10y"] == ""  # neutral: neither is clearly better


def test_stale_today_fails_a_data_pr_and_warns_on_a_code_pr():
    """Six months on, sources are stale while their files still say ok: a
    data-refresh PR fails, a code PR only warns (a late source never blocks
    code changes)."""
    from datetime import date

    later = date(2027, 6, 1)
    errors, warnings = validate.check_stale(later, None, strict=True)
    assert errors and not warnings
    errors, warnings = validate.check_stale(later, None, strict=False)
    assert not errors and warnings
    assert all("warning only" in w for w in warnings)


def test_each_vintage_file_has_its_own_outturn_note():
    notes = {
        v: read_json(PUBLIC_DATA / "vintages" / f"{v}.json")["outturn_note"]
        for v in ("gdp", "cpi", "unemployment", "psnb")
    }
    assert len(set(notes.values())) == 4
    for v, code in {
        "gdp": "IHYP",
        "cpi": "D7BT",
        "unemployment": "MGSX",
        "psnb": "DZLS",
    }.items():
        assert code in notes[v]
    assert "does not revise CPI" in notes["cpi"]
    assert "GDP" not in notes["unemployment"] + notes["psnb"]
    assert "Royal Mail" in notes["psnb"] and "borrowing requirement" in notes["psnb"]


def test_calendar_has_every_tracked_ons_topic():
    assert validate.check_calendar() == []


def test_every_series_has_a_typical_lag_and_calendar_notes_are_split():
    for s in registry.load().series:
        assert read_json(PUBLIC_DATA / "series" / f"{s.id}.json")["typical_lag"]
    cal = read_json(PUBLIC_DATA / "calendar.json")
    obr = next(h for h in cal["hand_entered"] if h["label"] == "OBR forecast")
    assert obr["note"] and "Add the date" not in obr["note"]
    assert "Add the date" in obr["maintainer_note"]


def test_triple_lock_earnings_input_is_due_in_october():
    """DWP uses May-July earnings as published in ONS's October release."""
    due = read_json(PUBLIC_DATA / "households.json")["triple_lock"]["projection"][
        "inputs_due"
    ]
    assert due["earnings"].startswith("October") and due["cpi"].startswith("October")


def test_gdp_level_vintages_match_the_obrs_own_levels_as_an_index():
    d = read_json(PUBLIC_DATA / "vintages" / "gdp_level.json")
    assert (
        d["variable"] == "gdp_level"
        and d["unit"] == "gbp_bn"
        and d["index_base"] == "2019"
    )
    assert "today's estimate of GDP in the year before the forecast" in d["method_note"]
    latest = d["vintages"][-1]
    assert latest["id"] == d["latest_vintage"] and latest["anchor_year"] == "2025"
    outturn = {o["period"]: o["value"] for o in d["outturn"]}
    assert latest["values"][0]["value"] == outturn["2025"]
    checks = {c["vintage"]: c for c in d["obr_level_check"]}
    # October 2026 EFO: the growth rates come from the same table, so only the
    # level's price base and 2019-25 revisions can differ
    assert checks["2026-10"]["max_abs_index_gap"] < 0.05
    assert checks["2026-03"]["max_abs_index_gap"] < 0.5
