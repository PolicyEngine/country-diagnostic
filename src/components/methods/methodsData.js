/**
 * Pure helpers for the Sources and methods tab: the series table's rows,
 * filters and sort, the releases' states, what the
 * tracker leaves out, and each card's CSV.
 */
import { buildChartCsv } from "../../utils/chartCsv";
import { formatDate, periodOrdinal, windowName, windowOffset } from "../../utils/periods";
import { nextReleaseFor, releaseState } from "../../utils/releases";
import { changeUnit, unitWords, usSpelling } from "../../utils/values";
import { displayLabel } from "../../utils/displayLabels";
import { publisherInitials } from "../InfoSections";
import { VIEWS } from "../../utils/views";

export const FREQUENCY = { M: "Monthly", Q: "Quarterly", A: "Annual", Y: "Annual", W: "Weekly", D: "Daily", FY: "Fiscal year" };

const TRANSFORM = {
  level: "As published",
  pct_change_12m: "Change on a year earlier",
  pct_change_4q: "Change on a year earlier",
  pct_change_3m_on_3m: "3 months on the previous 3",
  ratio: "Ratio",
};

const LICENCE = { "OGL-UK-3.0": "Open Government Licence v3.0" };

/** A licence code in words ("Open Government Licence v3.0"), else the code. */
export const licenceWords = (code) => (code ? LICENCE[code] ?? String(code) : null);

/** "Change on a year earlier", "As published, per cent" or, for a rate's change, "…, percentage points". */
export function shownAs(entry) {
  const base = entry?.transform_label ?? TRANSFORM[entry?.transform] ?? entry?.transform ?? null;
  const unit = ["level", "change_12m"].includes(entry?.transform ?? "level") && entry?.unit ? unitWords(changeUnit(entry.transform, entry.unit)) : null;
  return [base, unit].filter(Boolean).join(", ") || null;
}

// The tabs in page order, for the table's groups and the topic chips
const TAB_LABELS = Object.fromEntries(VIEWS.map((v) => [v.value, v.label]));
const TAB_ORDER = VIEWS.map((v) => v.value);
export const OTHER_TAB = "other";
export const tabLabel = (tab) => TAB_LABELS[tab] ?? "Other";

// A publisher string's parts: "ONS / HMRC" -> ["ONS", "HMRC"]; "PolicyEngine
// from ONS" -> ["PolicyEngine"]; the bracket after a name is dropped
function publisherParts(publisher) {
  const text = String(publisher ?? "").replace(/\s*\(.*\)\s*$/, "").trim();
  if (!text) return [];
  if (/^PolicyEngine\b/.test(text)) return ["PolicyEngine"];
  return text.split(/\s*\/\s*/).filter(Boolean);
}

/** A publisher's short mark: "ONS", "BoE", "ONS/HMRC", "PE". */
export function publisherShort(publisher) {
  const parts = publisherParts(publisher);
  if (!parts.length) return null;
  return parts.map((p) => (p === "PolicyEngine" ? "PE" : publisherInitials(p))).join("/");
}

/** The publisher a series is filed under for the filter: its first part. */
export const publisherGroup = (publisher) => publisherParts(publisher)[0] ?? "Other";

// The build's own names in a source: a config file's path, the tracker's ids
const ownNames = (text) =>
  String(text)
    .replace(/;?\s*categories in pipeline\/\S+/g, "")
    .replace(/\bbreakeven_(\d+)y\b/g, "the $1-year breakeven");

/** A series' source code: "MM23 D7G7", or null. */
export function sourceCode(source) {
  const id = source?.series_id ?? source?.id ?? null;
  return [source?.dataset, id].filter(Boolean).map(ownNames).join(" ") || null;
}

/** A series' source link (url or endpoint), or null. */
export const sourceLink = (source) => source?.url ?? source?.endpoint ?? null;

/**
 * A series' lag: the file's own typical_lag when it gives one, else the
 * time from the end of its latest period to the release that published it
 * ("about 3 weeks"). A 3-month window keyed by its middle month ends a
 * month later.
 */
export function releaseLag(entry) {
  if (entry?.typical_lag) return entry.typical_lag;
  const released = entry?.release?.last_release;
  const ordinal = periodOrdinal(entry?.data_through);
  if (!released || !Number.isFinite(ordinal)) return null;
  const end = ordinal + (entry.period_convention === "middle_month_of_rolling_quarter" ? 1 : 0);
  const lastDay = Date.UTC(Math.floor(end / 12), (end % 12) + 1, 0);
  const days = Math.round((Date.parse(`${String(released).slice(0, 10)}T00:00:00Z`) - lastDay) / 86400000);
  if (!Number.isFinite(days) || days < 0) return null;
  if (days < 14) return `${days} ${days === 1 ? "day" : "days"}`;
  if (days < 70) return `About ${Math.round(days / 7)} weeks`;
  return `About ${Math.round(days / 30.44)} months`;
}

/**
 * One row per series: what the table, the phone cards and the CSV show.
 * The next release is the calendar's when it names one, else the series
 * file's own.
 */
export function seriesRows(registry, { releases = [], today = null, country = "uk" } = {}) {
  return registry.map((entry) => {
    const source = entry.source ?? {};
    const fromCalendar = nextReleaseFor({ seriesIds: [entry.id], releases, registry, today });
    const fileNext = entry.release?.next_release ? String(entry.release.next_release).slice(0, 10) : null;
    const next = fromCalendar?.date ?? (fileNext && (!today || fileNext >= today) ? fileNext : null);
    const tab = TAB_LABELS[entry.tab] && entry.tab !== "methods" ? entry.tab : OTHER_TAB;
    return {
      id: entry.id,
      name: displayLabel(entry, entry.id),
      label: entry.label ?? entry.id,
      tab,
      publisher: source.publisher ?? null,
      publisherShort: publisherShort(source.publisher),
      publisherGroup: publisherGroup(source.publisher),
      code: sourceCode(source),
      frequency: FREQUENCY[entry.frequency] ?? entry.frequency ?? null,
      through: entry.data_through ?? null,
      // The month the data runs to, for the sort: a window dated by its middle month ends one later
      throughEnd: entry.data_through ? periodOrdinal(entry.data_through) + (windowOffset(entry.period_convention) ?? 0) : null,
      throughText: entry.data_through ? windowName(entry.data_through, windowOffset(entry.period_convention), { short: true }) : null,
      next,
      nextText: next ? formatDate(next) : null,
      lag: releaseLag(entry),
      shownAs: usSpelling(shownAs(entry), country),
      unit: entry.unit ? usSpelling(unitWords(entry.unit), country) || entry.unit : null,
      licence: source.licence ?? null,
      licenceText: licenceWords(source.licence),
      link: sourceLink(source),
    };
  });
}

/** Whether a row matches the search text (name, label, id, code, publisher). */
export function matchesSearch(row, query) {
  const q = String(query ?? "").trim().toLowerCase();
  if (!q) return true;
  return [row.name, row.label, row.id, row.code, row.publisher, row.publisherShort]
    .filter(Boolean)
    .some((text) => String(text).toLowerCase().includes(q));
}

export const SORTS = {
  name: { label: "Name", key: (r) => r.name?.toLowerCase() ?? null },
  publisher: { label: "Publisher", key: (r) => r.publisherShort?.toLowerCase() ?? null },
  through: { label: "Data through", key: (r) => (r.through ? r.throughEnd : null) },
  next: { label: "Next release", key: (r) => r.next },
};

/** Rows sorted by `by` ("name", …) in `dir` (1 or -1), missing values last. */
export function sortRows(rows, by = "name", dir = 1) {
  const key = SORTS[by]?.key ?? SORTS.name.key;
  return [...rows].sort((a, b) => {
    const x = key(a);
    const y = key(b);
    const xMissing = x == null || (typeof x === "number" && !Number.isFinite(x));
    const yMissing = y == null || (typeof y === "number" && !Number.isFinite(y));
    if (xMissing || yMissing) return xMissing === yMissing ? 0 : xMissing ? 1 : -1;
    if (x < y) return -dir;
    if (x > y) return dir;
    return (a.name ?? "").localeCompare(b.name ?? "");
  });
}

/** Rows grouped by tab in page order: [{ tab, label, rows }]. */
export function groupByTab(rows) {
  const groups = new Map();
  for (const row of rows) {
    if (!groups.has(row.tab)) groups.set(row.tab, []);
    groups.get(row.tab).push(row);
  }
  const rank = (tab) => (tab === OTHER_TAB ? Infinity : TAB_ORDER.indexOf(tab));
  return [...groups.entries()]
    .sort(([a], [b]) => rank(a) - rank(b))
    .map(([tab, list]) => ({ tab, label: tabLabel(tab), rows: list }));
}

/**
 * Chip options with counts, most series first ("All" first), folding
 * values with fewer than `min` series into "Other".
 */
export function chipOptions(rows, field, { labelOf = (v) => v, min = 1, order = null } = {}) {
  const counts = new Map();
  for (const row of rows) counts.set(row[field], (counts.get(row[field]) ?? 0) + 1);
  const options = [];
  let other = 0;
  for (const [value, count] of counts) {
    if (count < min || value === OTHER_TAB || value === "Other") other += count;
    else options.push({ value, label: labelOf(value), count });
  }
  if (order) options.sort((a, b) => order.indexOf(a.value) - order.indexOf(b.value));
  else options.sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
  if (other) options.push({ value: "Other", label: "Other", count: other });
  return [{ value: "all", label: "All", count: rows.length }, ...options];
}

/** Whether a row passes a chip filter (`value` "all", "Other" or a value). */
export function passesChip(row, field, value, options) {
  if (value === "all") return true;
  if (value === "Other") return !options.some((o) => o.value !== "all" && o.value !== "Other" && o.value === row[field]);
  return row[field] === value;
}


/** The series table as CSV: every column, the expand's fields too, in the rows' order. */
export function seriesCsv(rows, title = "Every series") {
  const licences = [...new Set(rows.map((r) => r.licence).filter(Boolean))];
  return buildChartCsv({
    title,
    units: "None",
    source: "Each series' publisher, as listed",
    licence: licences.length === 1 ? licences[0] : null,
    columns: [
      { key: "name", label: "Series" },
      { key: "label", label: "Full name" },
      { key: "id", label: "Tracker ID" },
      { key: "tabLabel", label: "Tab" },
      { key: "publisher", label: "Publisher" },
      { key: "code", label: "Source ID" },
      { key: "frequency", label: "Frequency" },
      { key: "throughText", label: "Data through" },
      { key: "next", label: "Next release" },
      { key: "lag", label: "Typical lag" },
      { key: "shownAs", label: "Shown as" },
      { key: "licence", label: "Licence" },
      { key: "link", label: "Source link" },
    ],
    rows: rows.map((r) => ({ ...r, tabLabel: tabLabel(r.tab) })),
  });
}

/* ---- Releases ---- */

/**
 * A release's state in the CSV: "in_dashboard" and "awaiting" from the
 * calendar; "upcoming" only from `today` on; a past release with no state
 * "released" (neutral: no claim that it is in the tracker).
 */
export function releaseStatus(release, today) {
  const state = releaseState(release);
  if (state) return state;
  if (today) return release.date >= today ? "upcoming" : "released";
  return release.status === "upcoming" ? "upcoming" : "released";
}

export const STATUS_TEXT = {
  in_dashboard: "In the tracker",
  awaiting: "Awaiting data",
  upcoming: "Upcoming",
  released: "Released",
};

/** The release list as CSV, in the order shown. */
export function releasesCsv(releases, today, title = "Updates and releases") {
  return buildChartCsv({
    title,
    units: "None",
    source: "Publishers' release calendars",
    columns: [
      { key: "date", label: "Date" },
      { key: "time", label: "Time" },
      { key: "label", label: "Release" },
      { key: "title", label: "Title" },
      { key: "publisher", label: "Publisher" },
      { key: "tabsText", label: "Tabs" },
      { key: "statusText", label: "Status" },
    ],
    rows: releases.map((r) => ({
      ...r,
      tabsText: (Array.isArray(r.tabs) ? r.tabs : []).map(tabLabel).join("; "),
      statusText: STATUS_TEXT[releaseStatus(r, today)],
    })),
  });
}

/** The newest release the tracker holds: the latest one marked in it. */
export function newestInTracker(releases) {
  const held = releases.filter((r) => releaseState(r) === "in_dashboard");
  return held.length ? held.reduce((a, b) => (b.date > a.date ? b : a)) : null;
}

/* ---- What's not included ---- */

// The series a reader could miss, by the manifest's plan_id, in reader
// words. Anything else the manifest lists (calendar sources, files read for
// other charts) never reaches the page: an id or a build note is not shown.
const LEFT_OUT = {
  ofgem_cap: { name: "Ofgem energy price cap", tag: "Planned", reason: "No machine-readable source yet." },
  nlw_bite: { name: "National Living Wage bite", tag: "Planned", reason: "Its share of median pay has no machine-readable source yet." },
  obr_monthly_profile: { name: "OBR monthly borrowing profile", tag: "Planned", reason: "No published source was found." },
  incorporations: {
    name: "Company incorporations",
    tag: "No history",
    reason: "Each Companies House file holds only the latest 6 months, so there is no year-earlier change or 2016-19 average.",
  },
  r_cpi_e: { name: "Consumer prices for older Americans (R-CPI-E)", tag: "Planned", reason: "A research index from BLS, not added yet." },
  gdpnow: { name: "Atlanta Fed GDPNow", tag: "Planned", reason: "An estimate of GDP before it is published, not an official figure." },
  umich_1y: {
    name: "University of Michigan expected inflation (1 year; 5 to 10 years)",
    tag: "Needs permission",
    reason: "The University of Michigan asks for a licence before its data is redistributed on a platform or dashboard.",
  },
  umich_sentiment: {
    name: "University of Michigan consumer sentiment, current conditions and expectations",
    tag: "Needs permission",
    reason: "The University of Michigan asks for a licence before its data is redistributed on a platform or dashboard.",
  },
  mort_30y: {
    name: "Freddie Mac 30-year and 15-year mortgage rates",
    tag: "Needs permission",
    reason: "Freddie Mac's survey page allows use with attribution, but its site terms do not allow data to be collected automatically, or republished without its written consent unless otherwise noted.",
  },
  cbo_econ_history: {
    name: "CBO economic projections before February 2024",
    tag: "Planned",
    reason: "CBO's website does not allow automated downloads of them. The charts start with the projections of February 2024.",
  },
  cfnai_ma3: {
    name: "Chicago Fed National Activity Index",
    tag: "Needs permission",
    reason: "The Chicago Fed's own data file stops at April 2026. The St. Louis Fed's FRED site has later months, but its terms do not allow a copy to be stored without its consent.",
  },
};

// Left out as outside the main inputs to PolicyEngine's models
export const NOT_IN_MODELS = {
  name: "Series outside our main model inputs",
  tag: "Left out",
  reason: "The tracker keeps the main national figures behind PolicyEngine's models, uprating rules and Budget analysis. Industry and demographic detail, retail sales, credit, housing activity, business surveys and customs duties are left out.",
};

// Left out whatever the manifest says; a country lists its own (countries/*.js, methods.leftOut)
const ALWAYS_LEFT_OUT = {
  gfk: { name: "GfK consumer confidence", tag: "Needs paid licence", reason: "The survey's figures need a paid licence." },
  pmi: { name: "S&P Global PMIs", tag: "Needs paid licence", reason: "The purchasing managers' indices need a paid licence." },
  nowcasts: {
    name: "Nowcasts",
    tag: "Planned",
    reason: "No estimates of figures not yet published, such as this year's real household income or poverty by income tenth.",
  },
};

/**
 * What the tracker leaves out: the manifest's excluded series a reader
 * could miss, in reader words, then the paid and planned sources.
 */
export function leftOut(excluded, always = Object.keys(ALWAYS_LEFT_OUT)) {
  const ids = (Array.isArray(excluded) ? excluded : []).map((e) => e?.plan_id).filter((id) => Object.hasOwn(LEFT_OUT, id));
  return [{ id: "not_in_models", ...NOT_IN_MODELS }, ...ids.map((id) => ({ id, ...LEFT_OUT[id] })), ...always.map((id) => ({ id, ...ALWAYS_LEFT_OUT[id] }))];
}

export function leftOutCsv(rows, title = "What's not included") {
  return buildChartCsv({
    title,
    units: "None",
    columns: [
      { key: "name", label: "Series" },
      { key: "tag", label: "Status" },
      { key: "reason", label: "Reason" },
    ],
    rows,
  });
}

/* ---- Baselines and glossary ---- */

export function baselinesCsv(lines, title = "Baselines") {
  return buildChartCsv({
    title,
    units: "Number of heat-map rows",
    columns: [
      { key: "win", label: "Baseline window" },
      { key: "shaded", label: "Shaded latest readings", decimals: 0 },
      { key: "paler", label: "Paler", decimals: 0 },
      { key: "darker", label: "Darker", decimals: 0 },
      { key: "flipped", label: "Other side of the average", decimals: 0 },
    ],
    rows: lines,
    notes: ["Compared with the 2016-19 baseline, for the latest reading on each heat map"],
  });
}

export function glossaryCsv(terms, title = "Glossary") {
  return buildChartCsv({
    title,
    units: "None",
    columns: [
      { key: "term", label: "Term" },
      { key: "meaning", label: "Meaning" },
    ],
    rows: terms,
  });
}

/* ---- The series table's view ---- */

export const DEFAULT_VIEW = { query: "", tab: "all", publisher: "all", sort: { by: "name", dir: 1 } };

/**
 * A view of the series rows (search, topic and publisher chips, sort):
 * the chip options and the rows shown, grouped by tab, in order.
 */
export function seriesView(rows, { query = "", tab = "all", publisher = "all", sort = DEFAULT_VIEW.sort } = {}) {
  const tabOptions = chipOptions(rows, "tab", { labelOf: tabLabel, order: TAB_ORDER });
  const publisherOptions = chipOptions(rows, "publisherGroup", { min: 2 });
  const shown = rows.filter(
    (r) => matchesSearch(r, query) && passesChip(r, "tab", tab, tabOptions) && passesChip(r, "publisherGroup", publisher, publisherOptions),
  );
  const groups = groupByTab(sortRows(shown, sort.by, sort.dir));
  return { tabOptions, publisherOptions, groups, rows: groups.flatMap((g) => g.rows) };
}
