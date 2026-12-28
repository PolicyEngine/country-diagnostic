/**
 * The dashboard's tabs, in order (PLAN.md section 4): one list drives the
 * view tabs (ViewTabs), the two tabs' sub-tabs (SectionView), each tab's
 * content (TopicContent) and the tests.
 *
 * value: the tab's ?tab= (and a sub-tab's ?sub=); label: sentence case;
 * icon: a TitleIcon name. A topic tab, or a sub-tab, may carry:
 * - heatMap: the heat map's row groups, in order (PLAN.md section 5); the
 *   rows come from heatmap/<heatMapTab ?? value>.json;
 * - cards: the chart cards under it. Each card's `kind` picks its component
 *   (TopicContent CARD_KINDS); the rest of the card is that component's spec:
 *   - series: series [ids] (the first is the headline's), name (the
 *     headline's subject), transform (one name, or { id: name }), target
 *     { value, label }, extra [ids] (a second view, e.g. approvals), verb
 *     (the headline's, "is" for a level set in advance), caveats [more
 *     lines for "About this chart"];
 *   - groups: series (one id whose file has a `breakdown`, or a list of ids);
 *   - hci_groups: no series; reads hci_groups.json;
 *   - vintages: variable (vintages/<variable>.json), measure (in the headline);
 *   - fytd, fytd_forecast: series "psnb" (and variable for the forecast);
 *   - forecast_table, uprating_*, example_family, triple_lock_*,
 *     fiscal_drag_*: read dials.json, households.json or fiscal_drag.json.
 *   subtitle is the card's visible caveat; line says what it shows.
 * Only Public finances and Households have sub-tabs.
 */

/** @typedef {{title: string, line: string, kind?: string, subtitle?: string, series?: string|string[]}} Card */
/** @typedef {{value: string, label: string, icon: string, heatMap?: string[], heatMapTab?: string, cards?: Card[]}} Section */
/** @typedef {Section & {subTabs?: Section[]}} View */

/** The first tab: the dials, each tab's headline rows and the release dates (OverviewTab). */
export const OVERVIEW_VIEW = { value: "overview", label: "Overview", icon: "dashboard", cards: [] };

/** @type {View[]} */
export const VIEWS = [
  OVERVIEW_VIEW,
  {
    value: "prices",
    label: "Prices",
    icon: "tag",
    heatMap: ["Headline", "Underlying", "Essentials", "Pipeline", "Expectations", "Who it hits"],
    cards: [
      { title: "Inflation: CPI, CPIH and RPI", icon: "percent", line: "Each index's change on a year earlier, with the 2% target.", kind: "series", series: ["cpi", "cpih", "rpi"], name: "CPI inflation", target: { value: 2, label: "2% target" }, subtitle: "12-month rates. The Bank of England's 2% target applies to CPI only." },
      { title: "Inflation in food, energy, services and goods", icon: "cart", line: "Food, energy, services and goods.", kind: "series", series: ["cpi_food", "cpi_energy", "cpi_services", "cpi_goods"], name: "Food price inflation", subtitle: "Each component's own 12-month rate, not its contribution to the headline rate." },
      { title: "Inflation by household group (Household Costs Indices)", icon: "users", line: "By income decile, tenure, retirement and children, latest period.", kind: "hci_groups", subtitle: "12-month rates, latest period; the latest figures are provisional. The HCIs include mortgage interest, which CPI leaves out." },
      { title: "CPI inflation: past forecasts and what happened", icon: "telescope", line: "Each OBR forecast against the outturn.", kind: "vintages", variable: "cpi", measure: "CPI inflation" },
      {
        title: "Energy price cap for a typical home",
        icon: "bolt",
        line: "Ofgem's price cap in £ a year for a home in Great Britain that pays by Direct Debit, with today's typical use of gas and electricity, VAT included.",
        kind: "series",
        series: ["ofgem_cap"],
        name: "The energy price cap for typical use",
        verb: "is",
        subtitle: "The cap limits unit rates and standing charges, not the total bill: a home that uses more pays more.",
        caveats: [
          "Ofgem works out every period at the same typical use, so most earlier values are lower than the figures announced at the time, which assumed more use.",
          "The cap began in January 2019. It was set for 6 months at a time from April 2019 and for 3 months from October 2022; each level is shown in every quarter it covers.",
          "From October 2022 to June 2023 the government's Energy Price Guarantee held rates below the cap, so households paid less than the level shown.",
          "Values from April 2024 include the levelisation allowance, which evens out standing charges between Direct Debit and prepayment. From October 2026 the government has temporarily removed VAT from household electricity (gas still carries 5%), so values from then are not directly comparable with earlier ones.",
        ],
      },
    ],
  },
  {
    value: "jobs",
    label: "Jobs",
    icon: "briefcase",
    heatMap: ["Employment", "Unemployment", "Inactivity", "Tightness"],
    cards: [
      { title: "Unemployment and inactivity rates", icon: "user", line: "Labour Force Survey, 3-month averages.", kind: "series", series: ["unemp_rate", "inact_rate"], name: "The unemployment rate", subtitle: "Labour Force Survey, 3-month windows. ONS has flagged the survey's low response rates." },
      { title: "Vacancies per unemployed person", icon: "userPlus", line: "How tight the labour market is.", kind: "series", series: ["v_u"], name: "Vacancies per unemployed person", subtitle: "Vacancies over unemployed people for the same 3-month window." },
      { title: "Payrolled employees, change on a year earlier", icon: "users", line: "Change on a year earlier, from HMRC's PAYE records.", kind: "series", series: ["payrolled"], name: "Growth in payrolled employees", transform: "pct_change_12m", subtitle: "Change on a year earlier. The latest month is an early estimate and is often revised." },
      { title: "Unemployment: past forecasts and what happened", icon: "telescope", line: "Each OBR forecast against the outturn.", kind: "vintages", variable: "unemployment", measure: "the unemployment rate" },
    ],
  },
  {
    value: "pay",
    label: "Pay and incomes",
    icon: "wallet",
    heatMap: ["Earnings", "Real pay", "Minimum wage", "Household income"],
    cards: [
      { title: "Pay growth before and after inflation", icon: "banknote", line: "Average weekly earnings, before and after inflation.", kind: "series", series: ["awe_regular", "real_regular", "awe_total", "real_total"], name: "Regular pay growth", subtitle: "3-month averages on a year earlier. Real pay is deflated by CPIH." },
      { title: "Pay growth in the public and private sectors", icon: "building", line: "Regular pay growth in each sector.", kind: "series", series: ["awe_private", "awe_public"], name: "Private sector regular pay growth", subtitle: "3-month averages on a year earlier, before inflation." },
      { title: "Household income and saving", icon: "piggy", line: "Real household disposable income per head and the saving ratio.", kind: "series", series: ["rhdi_ph", "saving_ratio"], name: "Growth in real household disposable income per head", transform: { rhdi_ph: "pct_change_4q" }, subtitle: "Quarterly. Income per head on a year earlier; the saving ratio as a share of income." },
    ],
  },
  {
    value: "growth",
    label: "Growth and spending",
    icon: "trend",
    heatMap: ["Output", "Spending", "Business"],
    cards: [
      { title: "GDP growth by sector", icon: "trend", line: "3 months on the previous 3 months, with services, production and construction.", kind: "series", series: ["gdp_3m3m", "services", "production", "construction"], name: "GDP growth", transform: { services: "pct_change_3m_on_3m", production: "pct_change_3m_on_3m", construction: "pct_change_3m_on_3m" }, subtitle: "Gross value added, 3 months on the previous 3 months. Monthly estimates are revised." },
      { title: "Growth in retail sales and household spending", icon: "cart", line: "Volumes: retail sales over 3 months on the previous 3, household spending on a year earlier.", kind: "series", series: ["retail", "hh_consumption"], name: "Retail sales volume growth", transform: { retail: "pct_change_3m_on_3m", hh_consumption: "pct_change_4q" }, subtitle: "Retail sales: 3 months on the previous 3. Consumption: quarter on the same quarter a year earlier." },
      { title: "GDP: past forecasts and what happened", icon: "telescope", line: "Each OBR forecast against the outturn.", kind: "vintages", variable: "gdp", measure: "GDP growth", levelVariable: "gdp_level", levelMeasure: "real GDP" },
    ],
  },
  {
    value: "money_housing",
    label: "Money and housing",
    icon: "landmark",
    heatMap: ["Rates", "Mortgages", "Credit and saving", "Housing"],
    cards: [
      { title: "Gap between 10-year and 2-year gilt yields", icon: "percent", line: "10-year and 2-year government bond (gilt) yields and Bank Rate, and the gap between the two yields.", kind: "yield_gap", series: ["bank_rate", "gilt_2y", "gilt_10y"], how: "Bank Rate and both yields at month end.", caveat: "The 10-year yield is the Bank of England's nominal par yield and the 2-year its fitted nominal spot yield, so the two are measured on slightly different bases. The UK has no official recession dates to shade." },
      { title: "Mortgage rates and approvals", icon: "key", line: "Quoted mortgage rates and approvals for house purchase.", kind: "series", series: ["mort_2y", "mort_5y", "mort_eff"], name: "The quoted 2-year fixed mortgage rate", extra: ["mort_approvals"], subtitle: "Quoted rates at 75% loan to value; the effective rate is what borrowers pay on average." },
      { title: "House prices and private rents", icon: "house", line: "Change on a year earlier.", kind: "series", series: ["hpi", "pipr"], name: "House price inflation", transform: { hpi: "pct_change_12m" }, subtitle: "Change on a year earlier. House prices are revised for several months after first release." },
    ],
  },
  {
    value: "public_finances",
    label: "Public finances",
    icon: "scale",
    subTabs: [
      {
        value: "overview",
        label: "Overview",
        icon: "compass",
        heatMap: ["Borrowing", "Debt", "Receipts"],
        heatMapTab: "public_finances",
        cards: [
          { title: "Government borrowing so far this year", icon: "banknote", line: "Year to date against the same months last year.", kind: "fytd", series: "psnb", subtitle: "Public sector net borrowing excluding public sector banks, cumulative from April. Not seasonally adjusted." },
          { title: "Public sector net debt as a share of GDP", icon: "landmark", line: "Excluding the Bank of England, as a share of GDP.", kind: "series", series: ["psnd_ex_boe", "psnd_ex"], name: "Public sector net debt excluding the Bank of England", subtitle: "Share of GDP at the end of each month." },
        ],
      },
      {
        value: "against_forecast",
        label: "Against the forecast",
        icon: "calendar",
        cards: [
          { title: "Borrowing as a share of the OBR's full-year forecast", icon: "gauge", line: "Year to date against the OBR's full-year forecast.", kind: "fytd_forecast", series: "psnb", variable: "psnb", subtitle: "Borrowing usually builds unevenly through the year, so part of a year is not a share of the full-year total." },
          { title: "Borrowing: past forecasts and what happened", icon: "telescope", line: "Each OBR forecast against the outturn.", kind: "vintages", variable: "psnb", measure: "borrowing" },
          { title: "Latest data against the OBR forecast", icon: "list", line: "CPI, unemployment and GDP against the OBR's latest forecast.", kind: "forecast_table" },
        ],
      },
    ],
  },
  {
    value: "households",
    label: "Households",
    icon: "users",
    subTabs: [
      {
        value: "benefit_uprating",
        label: "Benefit uprating",
        icon: "refresh",
        cards: [
          { title: "April's benefit rise", icon: "handHeart", line: "The CPI rate that sets most benefits' April rise.", kind: "uprating_now" },
          { title: "Benefit rises each April and the CPI behind them", icon: "bars", line: "Each year from 2012.", kind: "uprating_history" },
          { title: "Example households: benefits and net income", icon: "usersRound", line: "What example households in Leeds receive and pay this year and next, from PolicyEngine UK.", kind: "example_family" },
        ],
      },
      {
        value: "triple_lock",
        label: "Triple lock",
        icon: "lifebuoy",
        cards: [
          { title: "April's State Pension rise", icon: "armchair", line: "The rise and the old and new weekly rates.", kind: "triple_lock_now" },
          { title: "What set each April's State Pension rise", icon: "list", line: "Earnings growth, September CPI and 2.5%, each year from 2012.", kind: "triple_lock_history" },
        ],
      },
      {
        value: "fiscal_drag",
        label: "Fiscal drag",
        icon: "calculator",
        cards: [
          { title: "Income tax thresholds against average earnings", icon: "calculator", line: "The personal allowance and higher-rate threshold against average earnings.", kind: "fiscal_drag_thresholds" },
          { title: "Extra taxpayers", icon: "userPlus", line: "Income taxpayers and higher-rate taxpayers under frozen thresholds, from PolicyEngine UK.", kind: "fiscal_drag_counts" },
        ],
      },
    ],
  },
  {
    value: "methods",
    label: "Sources and methods",
    icon: "book",
    cards: [
      { title: "What it shows", line: "What the tracker covers." },
      { title: "How to read the colours", line: "How each value is compared with its 2016-19 average." },
      { title: "Baselines", line: "How the shades change under 2015-19 and 2010-19." },
      { title: "Every series", line: "Publisher, ID, frequency, data through and next release." },
      { title: "Updates and releases", line: "How and when the tracker updates." },
      { title: "Revisions and models", line: "Revised figures and the model versions used." },
      { title: "What's not included", line: "Sources left out, and why." },
      { title: "Glossary", line: "The terms used in the tracker." },
    ],
  },
];

export const VIEW_BY_KEY = Object.fromEntries(VIEWS.map((view) => [view.value, view]));

/** The tab the bare address, or an unknown ?tab=, opens. */
export const DEFAULT_VIEW = "overview";

/** Whether a tab has sub-tabs. */
export const hasSubTabs = (value) => Boolean(VIEW_BY_KEY[value]?.subTabs?.length);

/**
 * The four dials on Overview (PLAN.md section 6), in order: the series
 * each shows and its visible subtitle, word for word from the plan.
 * "{month}" is the last month of the dial's 3-month window (Dial.jsx
 * dialSubtitle).
 */
export const DIALS = [
  { key: "prices", series: "cpi", title: "Prices", icon: "tag", subtitle: "Consumer prices index, change on a year earlier" },
  { key: "jobs", series: "unemp_rate", title: "Jobs", icon: "briefcase", subtitle: "Labour Force Survey, 3 months to {month}; no official target" },
  { key: "pay", series: "real_regular", title: "Pay", icon: "wallet", subtitle: "Average weekly earnings, regular pay, deflated by CPIH (ONS's headline measure)" },
  { key: "growth", series: "gdp_3m3m", title: "Growth", icon: "trend", subtitle: "Gross value added, 3 months on the previous 3 months" },
];
