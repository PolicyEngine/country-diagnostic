"""The US files built from CBO's repos (us_build.py, sources/cbo.py)."""

import json
import re

import pytest
from country_diagnostic_data import us_build
from country_diagnostic_data.paths import US_PUBLIC_DATA
from country_diagnostic_data.sources import cbo
from country_diagnostic_data.sources.cbo import CboDataError, CboSource


def read(rel):
    return json.loads((US_PUBLIC_DATA / rel).read_text())


class FakeFetcher:
    """Serves CSV text by URL; any other URL fails as a missing file does."""

    def __init__(self, files):
        self.files = files

    def get_bytes(self, url, max_age=None):
        if url not in self.files:
            raise cbo.FetchError(f"HTTP 404: {url}")
        return self.files[url].encode()


def ten_year(rows):
    return "date,variable,value\n" + "".join(f"FY{y},{v},{x}\n" for y, v, x in rows)


def test_commits_are_pinned():
    assert re.fullmatch(r"[0-9a-f]{40}", cbo.CBO_DATA_COMMIT)
    assert re.fullmatch(r"[0-9a-f]{40}", cbo.EVAL_PROJECTIONS_COMMIT)
    assert cbo.CBO_DATA_COMMIT in cbo.cbo_data_url("budget/x")
    assert cbo.EVAL_PROJECTIONS_COMMIT in cbo.eval_projections_url("baselines.csv")


def test_missing_variable_or_file_stops_the_build():
    url = cbo.cbo_data_url("budget/ten_year_budget/annual_fy_2026-02")
    src = CboSource(FakeFetcher({url: ten_year([(2026, "proj_rev_total", 5595.916)])}))
    assert src.series("budget/ten_year_budget/annual_fy_2026-02", "proj_rev_total") == {
        "2026": {"value": 5595.916, "estimate_type": None}
    }
    with pytest.raises(CboDataError, match="no values for proj_deficit_total"):
        src.series("budget/ten_year_budget/annual_fy_2026-02", "proj_deficit_total")
    with pytest.raises(CboDataError):
        src.series("budget/ten_year_budget/annual_fy_2025-01", "proj_rev_total")


def _convention_fixture(cbo_deficit_2026):
    """eval-projections and cbo-data for both baselines, FY2026 only."""
    head = "component,category,subcategory,baseline_date,Spring_flag,Winter_flag,projected_fiscal_year,projected_year_number,value\n"
    ep = head
    files = {}
    for b, deficit, outlays, revenue, ff in (
        ("2025-01", -1709.089, 7289.429, 5580.34, 4.169),
        ("2026-02", -1859.16, 7455.076, 5595.916, -6.457),
    ):
        ep += f"deficit,Total,Total,{b}-01,F,F,2026,1,{deficit}\n"
        ep += f"outlay,Total,Total,{b}-01,F,F,2026,1,{outlays}\n"
        ep += f"revenue,Total,Total,{b}-01,F,F,2026,1,{revenue}\n"
        ep += f"outlay,Mandatory,Fannie Freddie,{b}-01,F,F,2026,1,{ff}\n"
        cd = deficit - ff if b == "2025-01" else cbo_deficit_2026
        files[cbo.cbo_data_url(f"budget/ten_year_budget/annual_fy_{b}")] = ten_year(
            [
                (2026, "proj_deficit_total", cd),
                (2026, "proj_outlays_total", outlays + ff),
                (2026, "proj_rev_total", revenue),
            ]
        )
    files[cbo.eval_projections_url("baselines.csv")] = ep
    return files


def test_convention_check_adds_fannie_freddie_back():
    src = CboSource(FakeFetcher(_convention_fixture(-1852.703)))
    check = us_build.convention_check(src)
    assert check["max_abs_gap"] == 0
    assert {r["baseline"] for r in check["rows"]} == {"2025-01", "2026-02"}


def test_convention_check_stops_on_a_real_gap():
    src = CboSource(FakeFetcher(_convention_fixture(-1859.16)))
    with pytest.raises(CboDataError, match="differ"):
        us_build.convention_check(src)


# --- the committed files -------------------------------------------------------


def test_committed_totals_agree_once_fannie_freddie_is_added_back():
    """cbo-data counts Fannie Mae and Freddie Mac in outlays; eval-projections
    leaves them out of its totals. Added back, the two agree to rounding in
    every year of both baselines."""
    check = read("cbo_baseline_changes.json")["convention_check"]
    rows = check["rows"]
    assert {r["baseline"] for r in rows} == {"2025-01", "2026-02"}
    for r in rows:
        for k in ("deficit_gap", "outlays_gap", "revenue_gap"):
            assert abs(r[k]) <= 0.0015, r
    by = {(r["baseline"], r["period"]): r for r in rows}
    feb26 = by[("2026-02", "2026")]
    assert feb26["eval_projections_deficit"] == -1859.16
    assert feb26["eval_projections_fannie_freddie"] == -6.457
    assert feb26["cbo_data_deficit"] == -1852.703
    # In the January 2025 baseline the FY2026 line is +4.169 (an outlay)
    assert by[("2025-01", "2026")]["eval_projections_fannie_freddie"] == 4.169


def test_deficit_revision_matches_cbo():
    data = read("cbo_baseline_changes.json")
    deficit = next(s for s in data["series"] if s["id"] == "deficit_total")
    fy2026 = next(c for c in deficit["change"] if c["period"] == "2026")
    assert fy2026["abs"] == pytest.approx(139.445, abs=0.001)
    assert all(abs(r["gap"]) <= 0.001 for r in data["revision_check"]["rows"])


def test_baseline_changes_cover_the_tracker_series():
    data = read("cbo_baseline_changes.json")
    assert (data["old"]["id"], data["new"]["id"]) == ("2025-01", "2026-02")
    ids = {s["id"] for s in data["series"]}
    # Budget totals, CPI-U, the programs and the income projections that the
    # CBO baseline tracker shows
    assert {
        "revenue_total",
        "outlays_total",
        "deficit_total",
        "cpi_u",
        "chained_cpi_u",
    } <= ids
    assert {"social_security", "snap", "ssi", "unemployment"} <= ids
    assert {"wages", "capital_gains", "pensions", "business_income", "agi"} <= ids
    for s in data["series"]:
        assert s["datasets"]["old"].endswith(us_build.OLD_BASELINE)
        assert s["datasets"]["new"].endswith(us_build.NEW_BASELINE)
    cpi = next(s for s in data["series"] if s["id"] == "cpi_u")
    new = {p["period"]: p["value"] for p in cpi["new"]}
    # Calendar-year averages: 2026 over 2025 is CBO's 2.9%
    assert new["2026"] / new["2025"] - 1 == pytest.approx(0.029, abs=0.0006)
    assert data["credit"]["url"] == "https://cbo-baseline-tracker.vercel.app"


@pytest.mark.parametrize("variable", ["deficit", "debt"])
def test_vintages_files(variable):
    data = read(us_build.VINTAGES_FILES[variable])
    assert data["variable"] == variable
    assert data["period_type"] == "fiscal_year_us" and data["unit"] == "usd_bn"
    ids = [v["id"] for v in data["vintages"]]
    assert ids == sorted(ids) and len(set(ids)) == len(ids)
    assert data["latest_vintage"] == "2026-02"
    latest = data["vintages"][-1]["values"]
    if variable == "deficit":
        # A positive deficit: eval-projections' -1,859.16 for FY2026
        assert latest[0] == {"period": "2026", "value": 1859.16}
        assert len(ids) >= 100
    assert data["summary"]["n_forecasts"] > 10


def test_following_year_rule():
    assert us_build.following_year("2026-02-01") == 2027
    assert us_build.following_year("2025-10-01") == 2027
    assert us_build.following_year("2024-06-01") == 2025


def test_public_finances_files_carry_the_shared_prefixes():
    # The other US modules' validator leaves cbo*, forecast_comparison*,
    # public_finances* and vintages/deficit* to this build
    for rel in [*us_build.VINTAGES_FILES.values(), "cbo_baseline_changes.json"]:
        name = rel.split("/")[-1]
        assert name.startswith(("cbo", "forecast_comparison", "public_finances")) or (
            rel.startswith("vintages/") and name.startswith("deficit")
        ), rel


def test_merge_manifest_keeps_other_keys(tmp_path):
    from country_diagnostic_data.build import Report

    path = tmp_path / "manifest.json"
    other = {
        "product": "US economy tracker",
        "country": "us",
        "vintages": {"cpi": 1},
        "checked": "2026-12-18T08:00:00Z",
    }
    path.write_text(json.dumps(other))
    block = {"sources": [], "baselines": {"old": "a", "new": "b"}, "files": ["x.json"]}
    assert us_build.merge_manifest(path, block, Report(), "2026-12-18T09:00:00Z")
    written = json.loads(path.read_text())
    assert {k: written[k] for k in other} == other
    assert written["public_finances"]["files"] == ["x.json"]
    assert written["public_finances"]["checked"] == "2026-12-18T09:00:00Z"
    # A rerun with nothing changed leaves the file alone
    assert not us_build.merge_manifest(path, block, Report(), "2026-12-19T09:00:00Z")
