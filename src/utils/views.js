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
 *     { value, label }, extra [ids] (a second view, e.g. approvals);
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

/** @type {View[]} */
export const VIEWS = [
  {
    value: "prices",
    label: "Prices",
    icon: "tag",
    heatMap: ["Headline", "Underlying", "Essentials", "Pipeline", "Expectations", "Who it hits"],
    cards: [
      { title: "CPI, CPIH and RPI", line: "Each index's change on a year earlier, with the 2% target.", kind: "series", series: ["cpi", "cpih", "rpi"], name: "CPI inflation", target: { value: 2, label: "2% target" }, subtitle: "12-month rates. The Bank of England's 2% target applies to CPI only." },
      { title: "CPI by component", line: "Food, energy, services and goods.", kind: "series", series: ["cpi_food", "cpi_energy", "cpi_services", "cpi_goods"], name: "Food price inflation", subtitle: "Each component's own 12-month rate, not its contribution to the headline rate." },
      { title: "Household Costs Indices", line: "By income decile, tenure, retirement and children, latest period.", kind: "hci_groups", subtitle: "12-month rates, latest period; the latest figures are provisional. The HCIs include mortgage interest, which CPI leaves out." },
      { title: "Forecast vintages: CPI inflation", line: "Each OBR forecast against the outturn.", kind: "vintages", variable: "cpi", measure: "CPI inflation" },
    ],
  },
  {
    value: "jobs",
    label: "Jobs",
    icon: "briefcase",
    heatMap: ["Employment", "Unemployment", "Inactivity", "Tightness"],
    cards: [
      { title: "Unemployment and inactivity rates", line: "Labour Force Survey, 3-month averages.", kind: "series", series: ["unemp_rate", "inact_rate"], name: "The unemployment rate", subtitle: "Labour Force Survey, 3-month windows. ONS has flagged the survey's low response rates." },
      { title: "Vacancies per unemployed person", line: "How tight the labour market is.", kind: "series", series: ["v_u"], name: "Vacancies per unemployed person", subtitle: "Vacancies over unemployed people for the same 3-month window." },
      { title: "Payrolled employees", line: "Change on a year earlier, from HMRC's PAYE records.", kind: "series", series: ["payrolled"], name: "The number of payrolled employees", transform: "pct_change_12m", subtitle: "Change on a year earlier. The latest month is an early estimate and is often revised." },
      { title: "Forecast vintages: unemployment rate", line: "Each OBR forecast against the outturn.", kind: "vintages", variable: "unemployment", measure: "the unemployment rate" },
    ],
  },
  {
    value: "pay",
    label: "Pay and incomes",
    icon: "wallet",
    heatMap: ["Earnings", "Real pay", "Minimum wage", "Household income"],
    cards: [
      { title: "Nominal and real pay growth", line: "Average weekly earnings, before and after inflation.", kind: "series", series: ["awe_regular", "real_regular", "awe_total", "real_total"], name: "Regular pay growth", subtitle: "3-month averages on a year earlier. Real pay is deflated by CPIH." },
      { title: "Public and private regular pay", line: "Regular pay growth in each sector.", kind: "series", series: ["awe_private", "awe_public"], name: "Private sector regular pay growth", subtitle: "3-month averages on a year earlier, before inflation." },
      { title: "Household income and saving", line: "Real household disposable income per head and the saving ratio.", kind: "series", series: ["rhdi_ph", "saving_ratio"], name: "Real household disposable income per head", transform: { rhdi_ph: "pct_change_4q" }, subtitle: "Quarterly. Income per head on a year earlier; the saving ratio as a share of income." },
    ],
  },
  {
    value: "growth",
    label: "Growth and spending",
    icon: "trend",
    heatMap: ["Output", "Spending", "Business"],
    cards: [
      { title: "Monthly GDP", line: "3 months on the previous 3 months, with services, production and construction.", kind: "series", series: ["gdp_3m3m", "services", "production", "construction"], name: "GDP", transform: { services: "pct_change_3m_on_3m", production: "pct_change_3m_on_3m", construction: "pct_change_3m_on_3m" }, subtitle: "Gross value added, 3 months on the previous 3 months. Monthly estimates are revised." },
      { title: "Retail sales and household consumption", line: "Volumes, change on a year earlier.", kind: "series", series: ["retail", "hh_consumption"], name: "Retail sales volume growth", transform: { retail: "pct_change_3m_on_3m", hh_consumption: "pct_change_4q" }, subtitle: "Retail sales: 3 months on the previous 3. Consumption: quarter on the same quarter a year earlier." },
      { title: "Forecast vintages: real GDP growth", line: "Each OBR forecast against the outturn.", kind: "vintages", variable: "gdp", measure: "GDP growth" },
    ],
  },
  {
    value: "money_housing",
    label: "Money and housing",
    icon: "piggy",
    heatMap: ["Rates", "Mortgages", "Credit and saving", "Housing"],
    cards: [
      { title: "Bank Rate and gilt yields", line: "Bank Rate with 2-year and 10-year gilt yields.", kind: "series", series: ["bank_rate", "gilt_2y", "gilt_10y"], name: "Bank Rate", subtitle: "Bank Rate at month end; gilt yields at month end." },
      { title: "Mortgage rates and approvals", line: "Quoted mortgage rates and approvals for house purchase.", kind: "series", series: ["mort_2y", "mort_5y", "mort_eff"], name: "The quoted 2-year fixed mortgage rate", extra: ["mort_approvals"], subtitle: "Quoted rates at 75% loan to value; the effective rate is what borrowers pay on average." },
      { title: "House prices and private rents", line: "Change on a year earlier.", kind: "series", series: ["hpi", "pipr"], name: "House price inflation", transform: { hpi: "pct_change_12m" }, subtitle: "Change on a year earlier. House prices are revised for several months after first release." },
    ],
  },
  {
    value: "public_finances",
    label: "Public finances",
    icon: "landmark",
    subTabs: [
      {
        value: "overview",
        label: "Overview",
        icon: "compass",
        heatMap: ["Borrowing", "Debt", "Receipts"],
        heatMapTab: "public_finances",
        cards: [
          { title: "Borrowing so far this year", line: "Year to date against the same months last year.", kind: "fytd", series: "psnb", subtitle: "Public sector net borrowing excluding public sector banks, cumulative from April. Not seasonally adjusted." },
          { title: "Public sector net debt", line: "Excluding the Bank of England, as a share of GDP.", kind: "series", series: ["psnd_ex_boe", "psnd_ex"], name: "Public sector net debt excluding the Bank of England", subtitle: "Share of GDP at the end of each month." },
        ],
      },
      {
        value: "against_forecast",
        label: "Against the forecast",
        icon: "calendar",
        cards: [
          { title: "Borrowing against the OBR forecast", line: "Year to date against the OBR's full-year forecast.", kind: "fytd_forecast", series: "psnb", variable: "psnb", subtitle: "Borrowing usually builds unevenly through the year, so part of a year is not a share of the full-year total." },
          { title: "Forecast vintages: borrowing", line: "Each OBR forecast against the outturn.", kind: "vintages", variable: "psnb", measure: "borrowing" },
          { title: "Outturn against the OBR forecast", line: "CPI, unemployment and GDP against the OBR's latest forecast.", kind: "forecast_table" },
        ],
      },
    ],
  },
  {
    value: "households",
    label: "Households",
    icon: "usersRound",
    subTabs: [
      {
        value: "benefit_uprating",
        label: "Benefit uprating",
        icon: "refresh",
        cards: [
          { title: "September CPI and the uprating it sets", line: "The CPI rate that sets most benefits' April rise.", kind: "uprating_now" },
          { title: "September CPI and the April uprating", line: "Each year from 2012.", kind: "uprating_history" },
          { title: "An example family", line: "Universal Credit, Child Benefit and net income this year and next, from PolicyEngine UK.", kind: "example_family" },
        ],
      },
      {
        value: "triple_lock",
        label: "Triple lock",
        icon: "lifebuoy",
        cards: [
          { title: "This April's State Pension rise", line: "The rise and the old and new weekly rates.", kind: "triple_lock_now" },
          { title: "The three inputs each April", line: "Earnings growth, September CPI and 2.5%, each year from 2012.", kind: "triple_lock_history" },
        ],
      },
      {
        value: "fiscal_drag",
        label: "Fiscal drag",
        icon: "calculator",
        cards: [
          { title: "Thresholds against earnings", line: "The personal allowance and higher-rate threshold against average earnings.", kind: "fiscal_drag_thresholds" },
          { title: "Extra taxpayers", line: "Income taxpayers and higher-rate taxpayers under frozen thresholds, from PolicyEngine UK.", kind: "fiscal_drag_counts" },
        ],
      },
    ],
  },
  {
    value: "methods",
    label: "Sources and methods",
    icon: "book",
    cards: [
      { title: "What the dashboard shows", line: "What it covers." },
      { title: "What the dashboard does not show", line: "Sources left out, and why." },
      { title: "The baseline and colour rule", line: "How the heat map and dials compare each value with its 2016-19 average." },
      { title: "Other baseline windows", line: "How the heat map's shades change under 2015-19 and 2010-19." },
      { title: "Every series", line: "Publisher, dataset, ID, frequency, typical lag, transform, licence and endpoint." },
      { title: "Updated and Data through", line: "How the dates on each page are set." },
      { title: "Model versions and revisions", line: "The PolicyEngine versions used, and how revised figures are handled." },
      { title: "Glossary", line: "The terms used on this dashboard." },
    ],
  },
];

export const VIEW_BY_KEY = Object.fromEntries(VIEWS.map((view) => [view.value, view]));

/** The tab the bare address, or an unknown ?tab=, opens. */
export const DEFAULT_VIEW = "prices";

/** Whether a tab has sub-tabs. */
export const hasSubTabs = (value) => Boolean(VIEW_BY_KEY[value]?.subTabs?.length);

/**
 * The four dials above the tabs (PLAN.md section 6), in order: the series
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
