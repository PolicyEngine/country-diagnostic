/**
 * The UK page's settings (PLAN-US.md section 3): its address, words, tabs,
 * dials, site links and forecaster. Read through useCountry(); the UK is
 * also the default when no provider is set (tests, the UK components).
 */
import { DEFAULT_VIEW, DIALS, VIEWS } from "../utils/views";
import { SITE_NAV_ITEMS } from "../utils/siteNav";

export const UK = {
  code: "uk",
  name: "United Kingdom",
  base: "/economy-tracker/uk",
  lang: "en-GB",
  title: "UK economy tracker",
  description:
    "Official statistics on UK prices, jobs, pay, growth, money, housing and the public finances, each against its recent history.",
  // The band's description and the overview drawer's intro
  intro:
    "Official statistics on UK prices, jobs, pay, growth, money, housing and the public finances, each compared with its 2016-19 average.",
  canonical: "https://policyengine.org/economy-tracker/uk",
  home: "https://policyengine.org/uk",
  homeLabel: "PolicyEngine UK home",
  views: VIEWS,
  dials: DIALS,
  defaultView: DEFAULT_VIEW,
  // The clock its release dates and checks are told in
  // The release calendar's weeks start on Monday
  weekStart: 1,
  zone: { id: "Europe/London", label: "UK time" },
  // When the data job runs, in the zone's clock (.github/workflows/refresh-data.yml):
  // every day at `daily`, and on weekdays at the first of `afterRelease` at
  // or after a release due that day
  checks: { daily: "07:20", afterRelease: ["07:05", "07:30", "09:00", "09:35", "10:00", "12:00", "13:00"] },
  // Overview's heat map: each tab's headline rows (heatmap/<tab>.json series)
  overviewRows: {
    prices: ["cpi", "core_cpi", "cpi_services"],
    jobs: ["unemp_rate", "emp_rate", "vacancies"],
    pay: ["awe_regular", "real_regular"],
    growth: ["gdp_3m3m", "retail"],
    money_housing: ["gilt_10y", "mort_2y", "hpi"],
  },
  siteNav: SITE_NAV_ITEMS,
  footerLinks: [
    { label: "About us", href: "https://policyengine.org/uk/team" },
    { label: "Donate", href: "https://policyengine.org/uk/donate" },
    { label: "Developer tools", href: "https://policyengine.org/uk/dev-tools" },
    { label: "Privacy policy", href: "https://policyengine.org/uk/privacy" },
    { label: "Terms and conditions", href: "https://policyengine.org/uk/terms" },
  ],
  licenceLine: "Contains public sector information licensed under the Open Government Licence v3.0.",
  // Sources and methods: the UK page's own points
  methods: {
    shows: [
      {
        key: "floor",
        lead: "A floor for interest rates",
        text: "Bank Rate, gilt yields, and mortgage and savings rates are scored with a floor of 0.25 percentage points on their 2016-19 standard deviation: most barely moved in those years, so without it small moves would read as extreme.",
      },
    ],
  },
  // Whether the page has dials and a heat map colour key in the overview
  hasDials: true,
  // The forecaster in the forecast vintages charts (utils/vintages.js)
  forecaster: {
    short: "OBR",
    // Its first forecast: the "Since 2010" range starts here
    start: "2010-06",
    // Vintages from other publishers, left out of "Since 2010"
    otherPublisher: "HM Treasury",
    rangeAllDescription: "Includes Treasury forecasts before 2010",
    allRangeNote: "Forecasts before June 2010 are HM Treasury's; the OBR has forecast since June 2010.",
    sourceLabel:
      "Office for Budget Responsibility, historical official forecasts database and Economic and fiscal outlook tables (Open Government Licence v3)",
    sourceHref: "https://obr.uk/data/",
    csvSource: "Office for Budget Responsibility (forecasts); ONS (outturn)",
    outturnPublisher: "ONS",
    licence: "OGL-UK-3.0",
  },
};
