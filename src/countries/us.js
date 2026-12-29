/**
 * The US page's settings (PLAN-US.md sections 2-8): the UK page's eight
 * tabs with US series (BLS, BEA, the Federal Reserve, Treasury, CBO), the
 * four dials, CBO as the forecaster with the Survey of Professional
 * Forecasters as an option, and the US Households tab.
 */

import { OVERVIEW_VIEW } from "../utils/views";

const SITE = "https://policyengine.org/us";

/** @type {import("../utils/views").View[]} */
export const US_VIEWS = [
  OVERVIEW_VIEW,
  {
    value: "prices",
    label: "Prices",
    icon: "tag",
    heatMap: ["Headline", "Underlying", "Essentials", "Who it hits"],
    cards: [
      { title: "Inflation: CPI-U and PCE", icon: "percent", line: "Each index's change on a year earlier, with the Federal Reserve's 2% goal.", kind: "series", series: ["cpi", "pce_price", "core_cpi", "core_pce"], transform: "as_file", name: "CPI-U inflation", target: { value: 2, label: "2% goal (applies to PCE)" }, subtitle: "12-month changes. The FOMC's 2% goal is defined on PCE inflation, not CPI-U." },
      { title: "Inflation by the price indexes tax and benefit rules use", icon: "scale", line: "CPI-U, CPI-W, chained CPI-U and medical care prices.", kind: "series", series: ["cpi", "cpi_w", "c_cpi_u", "cpi_medical"], transform: "as_file", name: "CPI-U inflation", subtitle: "12-month changes. CPI-W sets the Social Security COLA; chained CPI-U the IRS's tax amounts." },
      { title: "CPI-U inflation: past forecasts and what happened", icon: "telescope", line: "Each CBO projection against the outturn, with professional forecasters as an option.", kind: "vintages", variable: "cpi", measure: "CPI-U inflation", forecasters: ["cbo", "spf"] },
    ],
  },
  {
    value: "jobs",
    label: "Jobs",
    icon: "briefcase",
    heatMap: ["Employment", "Unemployment"],
    cards: [
      { title: "Unemployment rate", icon: "user", line: "Current Population Survey, monthly.", kind: "series", series: ["unemp_rate"], name: "The unemployment rate", subtitle: "Seasonally adjusted." },
      { title: "Payroll jobs, change on a year earlier", icon: "users", line: "Nonfarm payrolls, change on a year earlier.", kind: "series", series: ["payrolls"], transform: "as_file", name: "Payroll employment growth", subtitle: "Establishment survey, seasonally adjusted. The latest two months are revised." },
    ],
  },
  {
    value: "growth",
    label: "Growth",
    icon: "trend",
    heatMap: ["Output"],
    cards: [
      { title: "Economic growth: real GDP", icon: "trend", line: "Quarter on quarter at an annual rate, and on a year earlier.", kind: "series", series: ["gdp_saar", "gdp_level"], transform: "as_file", name: "Real GDP growth", subtitle: "GDP at an annual rate is the US headline." },
    ],
  },
  {
    value: "money_housing",
    label: "Interest rates",
    icon: "landmark",
    heatMap: ["Rates"],
    cards: [
      { title: "Federal funds rate and the 10-year Treasury yield", icon: "percent", line: "The Federal Reserve's policy rate and the yield on 10-year Treasuries.", kind: "series", series: ["fed_funds", "tsy_10y"], transform: { fed_funds: "level", tsy_10y: "level" }, name: "The federal funds rate", verb: "is", subtitle: "Monthly averages of daily values (Federal Reserve H.15)." },
    ],
  },
  {
    value: "public_finances",
    label: "CBO baseline",
    icon: "scale",
    cards: [
      { title: "What changed between the last two CBO baselines", icon: "refresh", line: "CBO's budget totals, programs, prices and income projections in its two latest baselines.", kind: "cbo_baseline_changes" },
    ],
  },
  {
    value: "households",
    label: "Households",
    icon: "users",
    subTabs: [
      {
        value: "social_security",
        label: "Social Security COLA",
        icon: "lifebuoy",
        cards: [
          { title: "Next January's Social Security increase (COLA)", icon: "armchair", line: "The CPI-W inputs, the COLA they set and the SSI rates after it.", kind: "cola_now" },
          { title: "The Social Security COLA each January", icon: "bars", line: "The CPI-W rise and the COLA it set, each year from 2012.", kind: "cola_history" },
        ],
      },
      {
        value: "benefit_indexing",
        label: "Benefits and tax indexing",
        icon: "refresh",
        cards: [
          { title: "Federal tax amounts this year and next", icon: "calculator", line: "Standard deduction, child tax credit and EITC, as indexed by the IRS.", kind: "irs_indexing" },
          { title: "SNAP maximums and poverty guidelines", icon: "handHeart", line: "SNAP maximum allotments and HHS poverty guidelines by household size.", kind: "snap_poverty" },
          { title: "The price index behind tax amounts against CPI-U", icon: "percent", line: "How much more slowly the IRS's amounts now rise.", kind: "chained_cpi" },
          { title: "An example family's taxes, benefits and net income", icon: "usersRound", line: "Taxes, credits, SNAP and net income this year and next, from PolicyEngine US.", kind: "us_example_family" },
        ],
      },
      {
        value: "frozen_thresholds",
        label: "Frozen thresholds",
        icon: "calculator",
        cards: [
          { title: "How much frozen dollar limits have lost to inflation", icon: "calculator", line: "Each threshold's value lost to price rises since it was set.", kind: "frozen_thresholds" },
          { title: "Extra taxpayers", icon: "userPlus", line: "Tax units paying tax on Social Security benefits and the net investment income tax because the thresholds are frozen, from PolicyEngine US.", kind: "frozen_counts" },
          { title: "The federal minimum wage in today's dollars", icon: "scale", line: "$7.25 an hour since July 2009, in today's dollars.", kind: "series", series: ["min_wage_real"], name: "The federal minimum wage in today's dollars", subtitle: "Deflated by CPI-U. Many states and cities set higher minimums." },
        ],
      },
    ],
  },
  {
    value: "methods",
    label: "Sources and methods",
    icon: "book",
    cards: [],
  },
];

/**
 * The three dials (PLAN-US.md section 6). Prices: the PCE needle, the
 * FOMC's measure, with CPI-U as a hollow marker (dials.json `secondary`).
 */
export const US_DIALS = [
  { key: "prices", series: "pce_price", title: "Prices", icon: "tag", measure: "PCE inflation", subtitle: "Personal consumption expenditures price index (needle) and CPI-U (marker), change on a year earlier" },
  { key: "jobs", series: "unemp_rate", title: "Jobs", icon: "briefcase", measure: "Unemployment rate", subtitle: "Current Population Survey, seasonally adjusted; no official target" },
  { key: "growth", series: "gdp_saar", title: "Growth", icon: "trend", measure: "Real GDP, annual rate", subtitle: "Gross domestic product, quarter on previous quarter at an annual rate" },
];

export const US_SITE_NAV = [
  { label: "Research", href: `${SITE}/research` },
  { label: "Tools", href: "https://app.policyengine.org/us" },
  { label: "Model", href: `${SITE}/model` },
  { label: "API", href: `${SITE}/api` },
  { label: "Python", href: `${SITE}/python` },
  { label: "About", href: `${SITE}/team` },
  { label: "Donate", href: `${SITE}/donate` },
];

export const US = {
  code: "us",
  name: "United States",
  base: "/economy-tracker/us",
  lang: "en-US",
  title: "US economy tracker",
  description: "Official statistics on US prices, jobs, growth and interest rates, CBO's baseline and the amounts tax and benefit rules index, each against its recent history.",
  intro:
    "Official statistics on US prices, jobs, growth and interest rates, CBO's baseline and the amounts tax and benefit rules index, each compared with its 2016-19 average.",
  canonical: "https://policyengine.org/economy-tracker/us",
  home: SITE,
  homeLabel: "PolicyEngine US home",
  views: US_VIEWS,
  dials: US_DIALS,
  defaultView: "overview",
  // The clock its release dates and checks are told in
  // The release calendar's weeks start on Sunday
  weekStart: 0,
  zone: { id: "America/New_York", label: "ET" },
  // When the data job runs, in the zone's clock (.github/workflows/refresh-data.yml)
  checks: { daily: "06:40", afterRelease: ["08:45", "10:20", "14:20"] },
  // Overview's heat map: each tab's headline rows (heatmap/<tab>.json series)
  overviewRows: {
    prices: ["cpi", "pce_price", "core_pce"],
    jobs: ["unemp_rate", "payrolls"],
    growth: ["gdp_saar"],
    money_housing: ["fed_funds", "tsy_10y"],
  },
  siteNav: US_SITE_NAV,
  footerLinks: [
    { label: "About us", href: `${SITE}/team` },
    { label: "Donate", href: `${SITE}/donate` },
    { label: "Developer tools", href: `${SITE}/dev-tools` },
    { label: "Privacy policy", href: `${SITE}/privacy` },
    { label: "Terms and conditions", href: `${SITE}/terms` },
  ],
  licenceLine: "Federal statistics are works of the US Government, in the public domain within the United States (17 U.S.C. 105). The Philadelphia Fed's Survey of Professional Forecasters is shown on the page but left out of the downloads.",
  hasDials: true,
  // The heat map: a sort by latest release, and long maps open with their first groups
  heatMapSorts: [
    { value: "importance", label: "By importance" },
    { value: "release", label: "By latest release" },
  ],
  heatMapFoldAfter: { rows: 30, groups: 3 },
  // Known breaks in the data (utils/gaps.js): the charts join each with a
  // dotted line and one label, and say why in the tooltip and caveats
  gaps: [
    {
      periods: ["2025-10", "2025-Q4"],
      label: "No Oct 2025 data: government shutdown",
      short: "No Oct 2025 data: shutdown",
      both: "No Oct 2025 data (shutdown), so no Oct 2026 change",
      note: "No data: BLS did not collect October 2025 during the government shutdown",
      caveat: "BLS did not collect October 2025 data for CPI or the household survey during the October-November 2025 federal shutdown, so October 2025 (and the fourth quarter of 2025 for weekly earnings) has no value. The chart joins the two sides with a dotted line; no value is drawn in between.",
    },
    {
      periods: ["2026-10", "2026-Q4"],
      label: "No Oct 2026 change: Oct 2025 not collected",
      short: "No Oct 2026 change: shutdown",
      both: "No Oct 2025 data (shutdown), so no Oct 2026 change",
      note: "No change on a year earlier: October 2025 was not collected (government shutdown)",
      caveat: "Changes on a year earlier for October 2026 have no value: their base, October 2025, was not collected during the federal shutdown.",
    },
  ],
  // Sources and methods: the US words where the UK's name UK bodies
  methods: {
    households:
      "The latest price data becomes next year's Social Security COLA, IRS and SNAP amounts, with PolicyEngine US calculations for an example family.",
    shows: [
      {
        key: "pce",
        lead: "Two price measures",
        text: "PCE inflation, the measure the Federal Reserve's 2% goal is defined on, and CPI-U, which comes first, is not revised and sets the inflation adjustment on TIPS. CPI-W sets the Social Security COLA and chained CPI-U the tax brackets. In 2016-19 CPI-U ran about 0.35 points above PCE.",
      },
      {
        key: "floor",
        lead: "A floor for price shading",
        text: "12-month price changes are scored with a floor of 0.25 percentage points on their 2016-19 standard deviation, as the UK page does for Bank Rate: US inflation barely moved in 2016-19, so without it small moves would read as extreme.",
      },
      {
        key: "shutdown",
        lead: "The 2025 shutdown",
        text: "The October-November 2025 federal shutdown means BLS never collected October 2025 data for CPI or the household survey; affected cells are marked and the 12-month change for October 2026 is left blank.",
      },
    ],
    calendar:
      "The tracker checks every source each morning and again shortly after each scheduled release (BLS, BEA, the Census Bureau, the Federal Reserve and Treasury, in US Eastern time); new data goes live once all checks pass.",
    // What the tracker leaves out whatever its manifest says
    leftOut: ["pmi", "nowcasts"],
    revisions:
      "The Social Security COLA uses BLS's CPI-W, which BLS does not revise, and the IRS's amounts use chained CPI-U as it stands when BLS first publishes the August figure, in September.",
    model: "The Households tab's example family and benefit amounts come from PolicyEngine US.",
  },
  forecaster: {
    short: "CBO",
    noun: "projections",
    start: "2010-01",
    otherPublisher: null,
    rangeAllDescription: "Every CBO baseline since February 1984",
    allRangeNote: "CBO's file of past baselines starts in February 1984 and has one for every year since, usually in January or February, often with a summer update.",
    sourceLabel: "Congressional Budget Office, eval-projections repository (baselines.csv, actuals.csv), public domain",
    sourceHref: "https://github.com/US-CBO/eval-projections",
    csvSource: "Congressional Budget Office, US-CBO/eval-projections (baselines and actuals)",
    outturnPublisher: "CBO",
    licence: "Public domain (17 U.S.C. 105)",
  },
  // The forecast vintages option (PLAN-US.md section 7): CBO's economic
  // projections by default, the Survey of Professional Forecasters as the
  // other choice (?forecaster=spf); the deficit cards keep CBO alone
  forecasters: {
    cbo: {
      label: "CBO",
      short: "CBO",
      noun: "projections",
      start: "2010-01",
      otherPublisher: null,
      rangeAllDescription: "Every CBO projection in its machine-readable files",
      allRangeNote: "CBO's economic projections are machine-readable from February 2024 (US-CBO/cbo-data); earlier ones are only in a cbo.gov file that blocks scripts. The professional forecasters option has the longer history.",
      sourceLabel: "Congressional Budget Office, cbo-data repository (economic projections), public domain",
      sourceHref: "https://github.com/US-CBO/cbo-data",
      csvSource: "Congressional Budget Office, US-CBO/cbo-data (economic projections); BLS and BEA (outturn)",
      outturnPublisher: "BLS and BEA",
      licence: "Public domain (17 U.S.C. 105)",
    },
    spf: {
      label: "Professional forecasters",
      short: "SPF",
      noun: "forecasts",
      start: "2010-01",
      otherPublisher: null,
      rangeAllDescription: "Every survey since the series began (1981 for CPI)",
      allRangeNote: "The Philadelphia Fed's Survey of Professional Forecasters asks about 40 forecasters each quarter; the lines are the median forecasts.",
      sourceLabel: "Federal Reserve Bank of Philadelphia, Survey of Professional Forecasters (median forecasts)",
      sourceHref: "https://www.philadelphiafed.org/surveys-and-data/real-time-data-research/survey-of-professional-forecasters",
      csvSource: "Federal Reserve Bank of Philadelphia, Survey of Professional Forecasters (median); BLS and BEA (outturn)",
      outturnPublisher: "BLS and BEA",
      licence: "Federal Reserve Bank of Philadelphia; shown on the page, not in the all-data downloads",
    },
  },
  // Money in the vintages charts' level switch
  currencyBillion: "$ billion",
  // Not launched: kept out of search results until it is
  noindex: true,
};
