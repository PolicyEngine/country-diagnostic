/**
 * The US page's settings (PLAN-US.md sections 2-4). This first slice has
 * the Public finances tab only (CBO's forecast history and what changed
 * between its last two baselines) and Sources and methods; the other tabs
 * follow in phase 2 and 3.
 */

const SITE = "https://policyengine.org/us";

/** @type {import("../utils/views").View[]} */
export const US_VIEWS = [
  {
    value: "public_finances",
    label: "Public finances",
    icon: "scale",
    subTabs: [
      {
        value: "against_forecast",
        label: "Against the forecast",
        icon: "calendar",
        cards: [
          { title: "Forecast vintages: the deficit", icon: "telescope", line: "Each CBO baseline projection of the federal deficit against the outturn.", kind: "vintages", variable: "deficit", measure: "the deficit" },
          { title: "Forecast vintages: debt held by the public", icon: "telescope", line: "Each CBO baseline projection of federal debt held by the public against the outturn.", kind: "vintages", variable: "deficit_debt", measure: "debt held by the public" },
        ],
      },
      {
        value: "baseline_changes",
        label: "CBO baseline changes",
        icon: "refresh",
        cards: [
          { title: "What changed between the last two CBO baselines", icon: "refresh", line: "CBO's budget totals, programs, prices and income projections in its two latest baselines.", kind: "cbo_baseline_changes" },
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
  base: "/us/economy",
  lang: "en-US",
  title: "US economy tracker",
  description: "Official statistics on the US public finances against CBO's projections, with more topics to follow.",
  intro:
    "Official statistics on the US economy. This first version covers the public finances: CBO's budget projections against the outturn, and what changed between its two latest baselines.",
  canonical: "https://policyengine.org/us/economy",
  home: SITE,
  homeLabel: "PolicyEngine US home",
  views: US_VIEWS,
  dials: [],
  defaultView: "public_finances",
  siteNav: US_SITE_NAV,
  footerLinks: [
    { label: "About us", href: `${SITE}/team` },
    { label: "Donate", href: `${SITE}/donate` },
    { label: "Developer tools", href: `${SITE}/dev-tools` },
    { label: "Privacy policy", href: `${SITE}/privacy` },
    { label: "Terms and conditions", href: `${SITE}/terms` },
  ],
  tabLines: {
    public_finances: "CBO's forecast history and its latest baseline changes",
    methods: "The sources, how they are read and the credits",
  },
  licenceLine: "CBO's data are works of the US Government, in the public domain within the United States (17 U.S.C. 105).",
  hasDials: false,
  // No release calendar or daily check yet: the data moves with each CBO baseline
  hasCalendar: false,
  updateLine: "Updated with each CBO baseline",
  forecaster: {
    short: "CBO",
    noun: "projections",
    start: "2010-01",
    otherPublisher: null,
    rangeAllDescription: "Every CBO baseline since 1982",
    allRangeNote: "CBO has published a baseline every year since 1982, usually in January or February, often with a summer update.",
    sourceLabel: "Congressional Budget Office, eval-projections repository (baselines.csv, actuals.csv), public domain",
    sourceHref: "https://github.com/US-CBO/eval-projections",
    csvSource: "Congressional Budget Office, US-CBO/eval-projections (baselines and actuals)",
    outturnPublisher: "CBO",
    licence: "Public domain (17 U.S.C. 105)",
  },
  // Not launched: the switch shows on the US page only, so the UK page is unchanged
  showCountrySwitch: true,
  // Not launched: kept out of search results until it is
  noindex: true,
};
