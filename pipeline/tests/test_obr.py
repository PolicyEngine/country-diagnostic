"""Vendored OBR files: hashes, the forecasts database reader and the EFO reader."""

import json

import pytest
from country_diagnostic_data.paths import OBR_INPUTS
from country_diagnostic_data.sources import obr

MANIFEST = json.loads((OBR_INPUTS / "MANIFEST.json").read_text())
FILES = {f["role"]: OBR_INPUTS / f["name"] for f in MANIFEST["files"]}


@pytest.mark.parametrize("entry", MANIFEST["files"], ids=lambda f: f["name"])
def test_obr_file_matches_its_recorded_hash(entry):
    assert obr.sha256(OBR_INPUTS / entry["name"]) == entry["sha256"]


def test_one_file_per_role():
    roles = [f["role"] for f in MANIFEST["files"]]
    assert len(roles) == len(set(roles))


def test_forecasts_database_reader():
    path = FILES["historical_forecasts_database"]
    with pytest.raises(obr.OBRFileError):
        obr.parse_hfd_sheet(path, "UKGDP (2)") if "UKGDP (2)" in obr.sheet_names(
            path
        ) else obr.parse_hfd_sheet(path, "X (2)")
    assert all(not s.endswith("(2)") for s in obr.hfd_sheets(path))
    gdp = obr.parse_hfd_sheet(path, "UKGDP")
    assert gdp["period_type"] == "calendar_year"
    since_2010 = [v for v in gdp["vintages"] if v["id"] >= "2010-06"]
    assert (
        since_2010[0]["label"] == "June 2010" and gdp["vintages"][-1]["id"] == "2026-03"
    )
    assert len(since_2010) == 33  # June 2010 to March 2026
    assert gdp["outturn_as_at_last_forecast"]
    psnb = obr.parse_hfd_sheet(path, "£PSNB")
    assert (
        psnb["period_type"] == "fiscal_year" and psnb["vintages"][0]["id"] == "1970-04"
    )


def test_efo_reader_reproduces_the_database_march_2026_row():
    hfd = {
        k: obr.parse_hfd_sheet(FILES["historical_forecasts_database"], s)
        for k, s in obr.HFD_SHEETS.items()
        if k != "psnb"
    }
    march = obr.efo_economy_forecast(FILES["efo_economy_check"])
    for var, parsed in hfd.items():
        row = {x["period"]: x["value"] for x in parsed["vintages"][-1]["values"]}
        for year, value in march[var]["years"].items():
            if year in row and year >= "2025":
                assert value == pytest.approx(row[year], abs=0.005), (var, year)


def test_october_2026_efo_values():
    oct_ = obr.efo_economy_forecast(FILES["efo_economy"])
    assert oct_["cpi"]["quarters"]["2026-Q4"] == pytest.approx(3.52, abs=0.01)
    assert oct_["unemployment"]["quarters"]["2026-Q3"] == pytest.approx(4.99, abs=0.01)
    assert obr.efo_psnb(FILES["efo_aggregates"])["fiscal"]["2026-27"] == pytest.approx(
        133.196, abs=0.001
    )


def test_implied_gdp_level_path():
    """Each vintage's growth compounded on today's level for the year before
    its first forecast year (March onwards: the vintage's own year)."""
    from country_diagnostic_data.build import first_forecast_year, implied_level_path

    assert first_forecast_year("2026-03") == 2026
    assert first_forecast_year("2026-10") == 2026
    assert first_forecast_year("1984-02") == 1983
    levels = {"2019": 2000.0, "2025": 2100.0}
    path = implied_level_path(
        {"2025": 9.0, "2026": 1.0, "2027": 2.0}, levels, "2026-03"
    )
    assert [p["period"] for p in path] == ["2025", "2026", "2027"]
    assert path[0]["value"] == 2100.0 and path[0]["index"] == 105.0
    assert path[2]["value"] == pytest.approx(2100 * 1.01 * 1.02, abs=1e-3)
    # a gap in the forecast years, or no level for the anchor year: no path
    assert implied_level_path({"2026": 1.0, "2028": 2.0}, levels, "2026-03") is None
    assert implied_level_path({"2024": 1.0}, levels, "2024-03") is None
