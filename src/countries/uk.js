/**
 * The UK page's settings (PLAN-US.md section 3): its address, words, tabs,
 * dials, site links and forecaster. Read through useCountry(); the UK is
 * also the default when no provider is set (tests, the UK components).
 */
import { DEFAULT_VIEW, DIALS, VIEWS } from "../utils/views";
import { SITE_NAV_ITEMS } from "../utils/siteNav";

export const UK = {
  code: "uk",
  base: "/uk/economy",
  lang: "en-GB",
  title: "UK economy tracker",
  description:
    "Official statistics on UK prices, jobs, pay, growth, money, housing and the public finances, each against its recent history.",
  // The band's description and the overview drawer's intro
  intro:
    "Official statistics on UK prices, jobs, pay, growth, money, housing and the public finances, each compared with its 2016-19 average.",
  canonical: "https://policyengine.org/uk/economy",
  home: "https://policyengine.org/uk",
  homeLabel: "PolicyEngine UK home",
  views: VIEWS,
  dials: DIALS,
  defaultView: DEFAULT_VIEW,
  siteNav: SITE_NAV_ITEMS,
  footerLinks: [
    { label: "About us", href: "https://policyengine.org/uk/team" },
    { label: "Donate", href: "https://policyengine.org/uk/donate" },
    { label: "Developer tools", href: "https://policyengine.org/uk/dev-tools" },
    { label: "Privacy policy", href: "https://policyengine.org/uk/privacy" },
    { label: "Terms and conditions", href: "https://policyengine.org/uk/terms" },
  ],
  tabLines: {
    prices: "Inflation, its parts, expectations and who it hits",
    jobs: "Employment, unemployment, inactivity and vacancies",
    pay: "Pay growth before and after inflation, and household income",
    growth: "GDP, output, retail sales and investment",
    money_housing: "Bank Rate, gilts, mortgages, savings and house prices",
    public_finances: "Borrowing, debt, receipts and the OBR forecasts",
    households: "Benefit uprating, the triple lock and fiscal drag",
    methods: "Every series, its source, the baseline and the glossary",
  },
  licenceLine: "Contains public sector information licensed under the Open Government Licence v3.0.",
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
  // The UK | US switch in the title band: off until the US launch (PLAN-US.md section 2)
  showCountrySwitch: false,
};
