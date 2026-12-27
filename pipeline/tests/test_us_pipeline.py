"""US pipeline: registry against plan-us.yaml, source parsers on small
inline fixtures, key handling, merging and the dials' secondary marker."""

import io
import zipfile

import pytest
import yaml
from country_diagnostic_data.paths import REPO_ROOT
from country_diagnostic_data.us import (
    bea,
    bls,
    build,
    calendar,
    cbo_econ,
    fed,
    files,
    http,
    nyfed,
)
from country_diagnostic_data.us import fetch as us_fetch
from country_diagnostic_data.us import registry as us_registry


def _plan():
    return yaml.safe_load((REPO_ROOT / "plan-us.yaml").read_text())


def test_every_plan_source_is_a_series_excluded_or_public_finances():
    r = us_registry.load()
    plan_ids = {
        d["id"] for d in _plan()["data_sources"] if d.get("tab") not in ("households",)
    }
    covered = (
        {s.plan_id for s in r.series}
        | {e["plan_id"] for e in r.excluded}
        | set(r.public_finances_ids)
        | set(r.dial_mark_ids)
    )
    missing = plan_ids - covered
    assert not missing, sorted(missing)
    assert all(e.get("reason") for e in r.excluded)


def test_series_ids_unique_and_tabs_known():
    r = us_registry.load()
    ids = [s.id for s in r.series]
    assert len(ids) == len(set(ids))
    for s in r.series:
        if s.tab is None:  # support series (inputs to derived series)
            assert not s.heatmap, s.id
            continue
        assert s.tab in r.tabs, s.id
        if s.heatmap:
            assert s.group in r.groups[s.tab], s.id


def test_keyed_series_are_declared():
    r = us_registry.load()
    keyed = {s.id for s in r.series if us_registry.required_key(s)}
    assert keyed == {"retail_sales"}


def test_missing_key_skips_without_a_request(monkeypatch):
    monkeypatch.delenv("CENSUS_API_KEY", raising=False)
    r = us_registry.load()

    class NoNetwork:
        def __getattr__(self, name):
            raise AssertionError(f"network call {name}")

    notes = []
    from datetime import date

    out = us_fetch.fetch_all(
        r, NoNetwork(), date(2026, 12, 18), {"retail_sales"}, notes
    )
    assert out["retail_sales"].status == "skipped_no_key"
    assert "CENSUS_API_KEY" in out["retail_sales"].error


def test_user_agent_uses_env_and_never_a_literal(monkeypatch):
    monkeypatch.delenv("CONTACT_EMAIL", raising=False)
    assert "@" not in http.user_agent()
    monkeypatch.setenv("CONTACT_EMAIL", "someone@example.org")
    assert "someone@example.org" in http.user_agent()
    src = (REPO_ROOT / "pipeline/country_diagnostic_data/us").rglob("*.py")
    for path in src:
        text = path.read_text()
        assert "@policyengine.org" not in text, path


def test_redact_strips_keys():
    url = "https://api.census.gov/data/x?get=a&key=SECRET123&for=us"
    assert "SECRET123" not in http.redact(url)
    assert "SECRET" not in http.redact("registrationkey=SECRET&x=1")


def test_bls_api_shutdown_gap_and_annual():
    series = {
        "seriesID": "CUUR0000SA0",
        "data": [
            {"year": "2025", "period": "M13", "value": "321.943", "footnotes": [{}]},
            {"year": "2025", "period": "M11", "value": "324.122", "footnotes": [{}]},
            {
                "year": "2025",
                "period": "M10",
                "value": "-",
                "footnotes": [
                    {
                        "code": "X",
                        "text": "Data unavailable due to the 2025 lapse in appropriations.",
                    }
                ],
            },
            {"year": "2025", "period": "M09", "value": "324.800", "footnotes": [{}]},
        ],
    }
    obs, annual = bls.parse_api_series(series)
    assert [o["period"] for o in obs] == ["2025-09", "2025-10", "2025-11"]
    assert obs[1]["value"] is None and "lapse" in obs[1]["note"]
    assert annual == {"2025": 321.943}


def test_bls_flat_file():
    text = "series_id\tyear\tperiod\tvalue\tfootnote_codes\nCWUR0000SA0  \t2026\tM09\t 329.0\t\nCWUR0000SA0\t2025\tM13\t315.285\t\nCUUR0000SA0\t2026\tM09\t330.1\t\n"
    out = bls.parse_flat(text, {"CWUR0000SA0"})
    obs, annual = out["CWUR0000SA0"]
    assert (
        obs == [{"period": "2026-09", "value": 329.0, "label": None}]
        or obs[0]["value"] == 329.0
    )
    assert annual["2025"] == 315.285


def test_bls_windows():
    assert bls.windows(2007, 2026, 10) == [(2007, 2016), (2017, 2026)]
    assert bls.windows(2025, 2026, 10) == [(2025, 2026)]


def test_bea_parse():
    text = '%SeriesCode,Period,Value\nA191RL,2026Q3,"4.3"\nDPCERG,2026M10,"132.703"\nX,2026M10,"1"\nA191RX,2026Q3,"24,123.4"\n'
    out = bea.parse(text, {"A191RL", "DPCERG", "A191RX"})
    assert out["A191RL"][0] == {"period": "2026-Q3", "value": 4.3, "label": None}
    assert out["DPCERG"][0]["period"] == "2026-10"
    assert out["A191RX"][0]["value"] == 24123.4


def test_fed_sdmx_zip_drops_missing():
    xml = """<?xml version="1.0"?>
<message:MessageGroup xmlns:message="http://www.SDMX.org/resources/SDMXML/schemas/v1_0/message" xmlns:kf="http://www.federalreserve.gov/structure/compact/H15_H15" xmlns:frb="http://www.federalreserve.gov/structure/compact/common">
<frb:DataSet><kf:Series SERIES_NAME="RIFSPFF_N.M" FREQ="129">
<frb:Obs TIME_PERIOD="2026-10-01" OBS_VALUE="4.09"/>
<frb:Obs TIME_PERIOD="2026-11-01" OBS_VALUE="3.88"/>
<frb:Obs TIME_PERIOD="2026-12-01" OBS_VALUE="ND"/>
</kf:Series></frb:DataSet></message:MessageGroup>"""
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        z.writestr("H15_data.xml", xml)
    out = fed.parse_zip(buf.getvalue(), "H15", {"RIFSPFF_N.M": "M"})
    assert [(o["period"], o["value"]) for o in out["RIFSPFF_N.M"]] == [
        ("2026-10", 4.09),
        ("2026-11", 3.88),
    ]


def test_fed_files_come_from_the_release_pages():
    """The Data Download Program's packages go on 31 March 2027."""
    sources = [s.source for s in us_registry.load().series]
    fed_sources = [s for s in sources if s["kind"] == "fed"]
    assert fed_sources
    for s in fed_sources:
        assert s["url"] == fed.url(s["rel"])
    assert not [s for s in sources if "datadownload" in (s.get("url") or "")]


def test_nyfed_effr_target_range():
    data = {
        "refRates": [
            {
                "effectiveDate": "2026-11-28",
                "type": "EFFR",
                "percentRate": 3.88,
                "targetRateFrom": 3.75,
                "targetRateTo": 4.0,
            },
            {
                "effectiveDate": "2026-12-16",
                "type": "EFFR",
                "percentRate": 3.64,
                "targetRateFrom": 3.5,
                "targetRateTo": 3.75,
            },
        ]
    }
    out = nyfed.parse_effr(data)
    assert [(o["period"], o["value"]) for o in out["lower"]] == [
        ("2026-11", 3.75),
        ("2026-12", 3.5),
    ]
    assert out["upper"][-1]["label"] is None
    assert out["steps"] == [{"date": "2026-12-16", "lower": 3.5, "upper": 3.75}]


def test_observation_labels_are_period_names():
    """The page prints ``label`` as the period ("The mortgage rate was 7.20%
    in <label>"), so it is a period's name or None, never a note."""
    from country_diagnostic_data import display
    from country_diagnostic_data.build import read_json
    from country_diagnostic_data.us.paths import US_DATA

    bad = []
    for path in sorted((US_DATA / "series").glob("*.json")):
        p = read_json(path)
        for o in p["observations"]:
            name = display.period_name(
                o["period"], p["period_convention"], p["frequency"]
            )
            if o["label"] not in (None, name):
                bad.append(f"{path.stem} {o['period']}: {o['label']!r}")
                break
    assert not bad, bad


def test_umich_and_fhfa():
    um = "Month,YYYY,PX_MD,PX5_MD\nOctober,2026,4.7,3.4\nNovember,2026,3.7,3.3\n"
    obs = files.parse_umich(um, "PX_MD")
    assert [(o["period"], o["value"]) for o in obs] == [
        ("2026-10", 4.7),
        ("2026-11", 3.7),
    ]
    fh = (
        "hpi_type,hpi_flavor,frequency,level,place_name,place_id,yr,period,index_nsa,index_sa\n"
        "traditional,purchase-only,monthly,USA or Census Division,United States,USA,2026,9,440.0,444.44\n"
        "traditional,all-transactions,quarterly,USA or Census Division,United States,USA,2026,3,1.0,\n"
    )
    out = files.parse_fhfa(fh)
    assert out[-1]["period"] == "2026-09" and out[-1]["value"] == 444.44


def test_cbo_econ_parse_and_first_projected_year():
    text = "date,variable,value,estimate_type\n2025,cpiu_pct_change,2.7,historical\n2026,cpiu_pct_change,2.924,projected\n2027,cpiu_pct_change,2.4,projected\n"
    parsed = cbo_econ.parse(text)
    assert parsed["values"]["cpiu_pct_change"]["2026"] == pytest.approx(2.924)
    assert cbo_econ.first_projected_year(parsed, "cpiu_pct_change") == "2026"


def test_merge_history_keeps_old_and_takes_new():
    old = [
        {"period": "2007-01", "value": 1.0, "label": None},
        {"period": "2026-10", "value": 2.0, "label": None},
    ]
    new = [
        {"period": "2026-10", "value": 2.1, "label": None},
        {"period": "2026-11", "value": 2.2, "label": None},
    ]
    merged = build.merge_history(old, new)
    assert [(o["period"], o["value"]) for o in merged] == [
        ("2007-01", 1.0),
        ("2026-10", 2.1),
        ("2026-11", 2.2),
    ]


def test_fomc_page_parse():
    html = (
        '<h4>2027 FOMC Meetings</h4><div class="fomc-meeting__month"><strong>January</strong></div>'
        '<div class="fomc-meeting__date">26-27</div><div class="fomc-meeting__month"><strong>March</strong></div>'
        '<div class="fomc-meeting__date">16-17*</div>'
    )
    out = calendar.parse_fomc(html)
    assert [(r["date"], r["label"]) for r in out] == [
        ("2027-01-27", "FOMC statement"),
        ("2027-03-17", "FOMC statement and projections"),
    ]


def test_bls_schedule_page_parse():
    html = "<tr><td>December 2026</td><td>Jan. 13, 2027</td><td>08:30 AM</td></tr>"
    spec = next(s for s in calendar.BLS_RELEASES if s["code"] == "cpi")
    out = calendar.parse_bls_page(html, spec)
    assert out[0]["date"] == "2027-01-13" and out[0]["time"] == "08:30"


def test_transform_and_series_id_match_the_plan():
    plan = {d["id"]: d for d in _plan()["data_sources"]}
    problems = []
    for s in us_registry.load().series:
        d = plan.get(s.plan_id)
        if d is None or s.plan_id != s.id:
            continue
        level_ok = s.transform == "level" and (
            s.source["kind"] == "derived" or s.tab is None
        )
        if s.transform not in str(d.get("transform", "")) and not level_ok:
            problems.append(
                f"{s.id}: transform {s.transform} vs plan {d.get('transform')}"
            )
        sid = s.source.get("series_id")
        if (
            sid
            and s.source["kind"] in ("bls", "bea")
            and sid not in str(d.get("series_id", ""))
        ):
            problems.append(f"{s.id}: series_id {sid} vs plan {d.get('series_id')}")
    assert not problems, problems


def test_us_build_manifest_keeps_the_public_finances_block(tmp_path, monkeypatch):
    """us-build rewrites the manifest; the public-finances build's block
    (build --country us) must survive it, and stay out of us-build's hash."""
    import json
    from types import SimpleNamespace

    from country_diagnostic_data.build import Report
    from country_diagnostic_data.us import build as us_build

    monkeypatch.setattr(us_build, "REPO_ROOT", tmp_path)
    block = {"files": ["cbo_baseline_changes.json"], "content_hash": "sha256:x"}
    (tmp_path / "manifest.json").write_text(
        json.dumps({"product": "US economy tracker", "public_finances": block})
    )
    registry = SimpleNamespace(series=[], excluded=[])

    def build():
        return us_build.build_manifest(
            registry,
            {},
            {},
            {},
            tmp_path,
            "2026-12-18T09:00:00Z",
            Report(),
            None,
            checked=True,
        )

    assert build()
    first = json.loads((tmp_path / "manifest.json").read_text())
    assert first["public_finances"] == block
    # The block changes (a new CBO baseline): us-build's hash does not
    first["public_finances"] = dict(block, files=["y.json"])
    (tmp_path / "manifest.json").write_text(json.dumps(first))
    assert us_build.manifest_hash(first) == first["content_hash"]
    us_build.refresh_manifest_status(tmp_path)
    after = json.loads((tmp_path / "manifest.json").read_text())
    assert after["public_finances"]["files"] == ["y.json"]
    assert after["content_hash"] == first["content_hash"]


# --- Treasury (public finances) ---------------------------------------------------------


def _mts1_row(date_, cid, desc, parent=None, rcpt="null", outly="null", dfct="null"):
    return {
        "record_date": date_,
        "parent_id": parent or "null",
        "classification_id": cid,
        "classification_desc": desc,
        "current_month_gross_rcpt_amt": rcpt,
        "current_month_gross_outly_amt": outly,
        "current_month_dfct_sur_amt": dfct,
    }


def test_mts_table1_maps_fiscal_years_and_latest_statement_wins():
    from country_diagnostic_data.us import treasury

    rows = [
        # the October 2026 statement: FY 2026 September, FY 2027 October
        _mts1_row("2026-10-31", "1", "FY 2026"),
        _mts1_row("2026-10-31", "2", "September", "1", "550e9", "570e9", "20e9"),
        _mts1_row("2026-10-31", "3", "Year-to-Date", "1", "5e12", "7e12", "2e12"),
        _mts1_row("2026-10-31", "4", "FY 2027"),
        _mts1_row("2026-10-31", "5", "October", "4", "360e9", "770e9", "410e9"),
        # the November statement revises October and adds November (rows unordered)
        _mts1_row("2026-11-30", "15", "November", "13", "357e9", "540e9", "183e9"),
        _mts1_row("2026-11-30", "14", "October", "13", "369e9", "773e9", "404e9"),
        _mts1_row("2026-11-30", "13", "FY 2027"),
        _mts1_row("2026-11-30", "16", "Year-to-Date", "13", "726e9", "1313e9", "587e9"),
    ]
    out = treasury.parse_mts1(rows)
    deficit = {o["period"]: o["value"] for o in out["deficit"]}
    assert deficit == {"2026-09": 20.0, "2026-10": 404.0, "2026-11": 183.0}
    assert {o["period"]: o["value"] for o in out["receipts"]}["2026-10"] == 369.0
    assert out["outlays"][-1] == {"period": "2026-11", "value": 540.0, "label": None}


def test_mts_table9_and_mspd():
    from country_diagnostic_data.us import treasury

    t9 = [
        {"record_date": "2026-11-30", "classification_desc": "Net Interest", "current_month_rcpt_outly_amt": "107122909496.87"},
        {"record_date": "2026-11-30", "classification_desc": "Customs Duties", "current_month_rcpt_outly_amt": "19903224272.34"},
        {"record_date": "2026-07-31", "classification_desc": "Customs Duties", "current_month_rcpt_outly_amt": "null"},
    ]  # fmt: skip
    out = treasury.parse_mts9(t9)
    assert out["net_interest"] == [
        {"period": "2026-11", "value": 107.122909, "label": None}
    ]
    assert [o["value"] for o in out["customs"]] == [None, 19.903224]
    debt = treasury.parse_mspd(
        [{"record_date": "2026-11-30", "debt_held_public_mil_amt": "33083222.5792766"}]
    )
    assert debt == [{"period": "2026-11", "value": 33083.222579, "label": None}]


def test_gdp_12m_is_the_mean_of_four_saar_quarters_not_the_sum():
    from country_diagnostic_data.us import treasury

    ngdp = [
        {"period": "2025-Q4", "value": 31_000_000.0},
        {"period": "2026-Q1", "value": 32_000_000.0},
        {"period": "2026-Q2", "value": 33_000_000.0},
        {"period": "2026-Q3", "value": 34_000_000.0},
    ]
    gdp, used = treasury.gdp_12m(ngdp, "2026-09")
    assert gdp == 32_500_000.0 and used == "2026-Q3"  # mean, $32.5tn a year
    # months after the latest quarter use the latest 12-month GDP
    assert treasury.gdp_12m(ngdp, "2026-11") == (32_500_000.0, "2026-Q3")
    # too few quarters: no ratio
    assert treasury.gdp_12m(ngdp, "2026-06") == (None, None)
    # $1,950bn over 12 months on a $32.5tn economy is 6%, not 1.5%
    flows = [{"period": "2026-09", "value": 1950.0, "label": None}]
    ratio, held = treasury.pct_of_gdp(flows, ngdp)
    assert ratio[0]["value"] == 6.0 and held is None
    ratio, held = treasury.pct_of_gdp(
        [{"period": "2026-11", "value": 32500.0, "label": None}], ngdp
    )
    assert ratio[0]["value"] == 100.0 and held == "2026-11"


def test_rolling_12m_sum_needs_every_month():
    from country_diagnostic_data.us import treasury

    obs = [
        {"period": f"2026-{m:02d}", "value": float(m), "label": None}
        for m in range(1, 13)
    ]
    obs.append({"period": "2027-01", "value": None, "label": None})
    out = treasury.rolling_sum(obs)
    assert out == [{"period": "2026-12", "value": 78.0, "label": None}]


def test_treasury_mts_release_is_the_8th_business_day():
    from datetime import date

    assert calendar.nth_business_day(2026, 11, 8) == date(2026, 11, 12)  # Veterans Day
    assert calendar.nth_business_day(2026, 12, 8) == date(2026, 12, 10)
    assert calendar.nth_business_day(2027, 1, 8) == date(2027, 1, 13)  # New Year
    out = calendar.treasury_mts(date(2026, 12, 1), date(2027, 1, 31))
    assert [(r["date"], r["time"]) for r in out] == [
        ("2026-12-10", "14:00"),
        ("2027-01-13", "14:00"),
    ]
    assert out[0]["title"] == "Monthly Treasury Statement: November 2026"
    assert "mts_deficit" in out[0]["series"] and out[0]["provisional"]
