/**
 * The forecast vintages chart's data (PLAN.md section 8; plan.yaml
 * schemas.vintages): which vintages a range shows, the rows the chart and
 * table draw, and the factual headline on how far forecasts for the
 * following year differed from the latest estimate.
 */
import { formatChange } from "./values";
import { periodOrdinal } from "./periods";
import { readVintages } from "./dataContract";

/** The vintage ranges a reader can choose; "since2010" is the default. */
export const VINTAGE_RANGES = [
  { value: "since2010", label: "Since 2010" },
  { value: "last10", label: "Last 10" },
  { value: "all", label: "All", description: "Includes Treasury forecasts before 2010" },
];

// The UK's forecaster, the default (countries/uk.js `forecaster`): the
// OBR's first forecast was the June 2010 Budget; the Treasury's before it
const UK_FORECASTER = { short: "OBR", start: "2010-06", otherPublisher: "HM Treasury" };

/**
 * What the outturn line shows, where a file holds both (UK GDP growth):
 * today's estimate of each year, or the figure ONS first published for it.
 */
export const OUTTURN_BASES = [
  { value: "latest", label: "Latest estimate" },
  { value: "first", label: "As first published" },
];

/** Where the first published figures come from. */
export const FIRST_RELEASE_SOURCE = {
  label: "ONS, real-time database for UK GDP (ABMI)",
  href: "https://www.ons.gov.uk/economy/grossdomesticproductgdp/datasets/realtimedatabaseforukgdpabmi",
};

/**
 * A vintages file's text, with the outturn as first published where the file
 * has one (outturn_first_release [{period, value, published}] and its note).
 */
export function parseVintages(text) {
  const json = JSON.parse(text);
  const file = readVintages(json);
  if (!file || !Array.isArray(json.outturn_first_release)) return file;
  const first = json.outturn_first_release.filter((o) => o?.period != null && Number.isFinite(o.value)).map((o) => ({ ...o, period: String(o.period) }));
  return { ...file, outturn_first_release: first, outturn_first_release_note: json.outturn_first_release_note ?? null };
}

/** Whether a vintages file can show its outturn as first published. */
export const hasFirstRelease = (file) => (file?.outturn_first_release?.length ?? 0) > 0;

/**
 * A vintages file with the first published figures as its outturn, so the
 * lines, headline, table and download all compare forecasts with them.
 * `outturn_basis` tells the words which figures they are about.
 */
export function asFirstRelease(file) {
  if (!hasFirstRelease(file)) return file;
  return { ...file, outturn: file.outturn_first_release, outturn_note: file.outturn_first_release_note, outturn_basis: "first" };
}

const isFirst = (file) => file?.outturn_basis === "first";

/** What a forecaster's outputs are called: the OBR's "forecasts", CBO's "projections". */
const nounOf = (forecaster) => forecaster.noun ?? "forecasts";

/** A vintage's publication as a running month count, from its id ("2010-06"). */
const publishedOrdinal = (vintage) => periodOrdinal(String(vintage.id).slice(0, 7));

/** The vintages a range shows, oldest first. */
export function vintagesInRange(vintages = [], range = "since2010", forecaster = UK_FORECASTER) {
  const sorted = [...vintages].sort((a, b) => publishedOrdinal(a) - publishedOrdinal(b));
  if (range === "all") return sorted;
  const own = sorted.filter((v) => String(v.id) >= forecaster.start && (!forecaster.otherPublisher || v.publisher !== forecaster.otherPublisher));
  return range === "last10" ? own.slice(-10) : own;
}

/** The year a vintage's forecast period starts in: "2027" → 2027, "2027-28" → 2027. */
const startYear = (period) => Number(String(period).slice(0, 4));

/**
 * The year a vintage counts as "the following year" for: the calendar year
 * after the one it was published in, or for fiscal years, the fiscal year
 * after the one under way when it was published (April starts a year).
 */
export function followingPeriodStart(vintage, periodType) {
  const [y, m] = String(vintage.id).split("-").map(Number);
  if (periodType === "fiscal_year") return (m >= 4 ? y : y - 1) + 1;
  // US federal fiscal years run October to September and are named by the
  // year they end in: a February 2026 baseline's following year is FY2027
  if (periodType === "fiscal_year_us") return (m >= 10 ? y + 1 : y) + 1;
  return y + 1;
}

/**
 * How far each vintage's forecast for the following year was from the
 * latest outturn. Vintages whose target year is in `exclude` (2020 and 2021,
 * the pandemic years) or has no outturn yet are left out.
 *
 * @returns {{count: number, meanAbs: number|null, rows: Array<{vintage, period, forecast, outturn, difference}>}}
 */
export function forecastDifferences(file, { range = "since2010", exclude = [2020, 2021], forecaster = UK_FORECASTER } = {}) {
  if (!file) return { count: 0, meanAbs: null, rows: [] };
  const outturn = new Map((file.outturn ?? []).filter((o) => o.value != null).map((o) => [startYear(o.period), o]));
  const rows = [];
  for (const vintage of vintagesInRange(file.vintages, range, forecaster)) {
    const target = followingPeriodStart(vintage, file.period_type);
    if (exclude.includes(target)) continue;
    const forecast = (vintage.values ?? []).find((v) => startYear(v.period) === target && v.value != null);
    const actual = outturn.get(target);
    if (!forecast || !actual) continue;
    rows.push({ vintage, period: forecast.period, forecast: forecast.value, outturn: actual.value, difference: forecast.value - actual.value });
  }
  const meanAbs = rows.length ? rows.reduce((sum, r) => sum + Math.abs(r.difference), 0) / rows.length : null;
  return { count: rows.length, meanAbs, rows };
}

/** "2025" -> "2025"; for fiscal years, 2025 -> "2025-26". */
const periodOf = (year, fiscal) => (fiscal ? `${year}-${String(year + 1).slice(-2)}` : String(year));

/** The headline's average gap in words: "0.6 points", "£16bn", "1.2". */
export function gapWords(mean, unit) {
  if (unit === "percent" || unit === "pp") return `${mean.toFixed(1)} points`;
  if (unit === "gbp_bn") return `£${Math.round(mean)}bn`;
  if (unit === "usd_bn") return `$${Math.round(mean).toLocaleString("en-US")}bn`;
  return mean.toFixed(1);
}

/** The headline's subject and period: who forecast, and since when. */
function headlineFrame(rows, count, range, forecaster = UK_FORECASTER) {
  const firstYear = String(rows[0].vintage.id).slice(0, 4);
  const own = `${forecaster.short} ${nounOf(forecaster)}`;
  if (range === "last10") return { lead: `The last ${count} ${own} of next year's`, verb: "were off by", tail: "on average" };
  const who = range === "all" && forecaster.otherPublisher ? "Official forecasts" : own;
  return { lead: `${who} of next year's`, verb: "have been off by", tail: `on average since ${firstYear}` };
}

/**
 * The chart's headline, one short sentence: "OBR forecasts of next
 * year's unemployment have been off by 0.6 points on average since 2010."
 * The definition (which forecasts, which years left out, against which
 * estimate) is in About this chart (vintagesMethod).
 *
 * @param {Object} file - A vintages file
 * @param {{measure: string, range?: string}} options - The measure in words ("unemployment")
 */
export function vintagesHeadline(file, { measure, range = "since2010", forecaster = UK_FORECASTER } = {}) {
  const { count, meanAbs, rows } = forecastDifferences(file, { range, forecaster });
  if (!count) return null;
  const { lead, verb, tail } = headlineFrame(rows, count, range, forecaster);
  const against = isFirst(file) ? ", against the figures first published" : "";
  return `${lead} ${measure} ${verb} ${gapWords(meanAbs, file.unit)} ${tail}${against}.`;
}

/**
 * A level chart's headline: how far each forecast's implied level for the
 * following year sat from today's estimate of it, as a share of that
 * estimate, on average. "OBR forecasts of next year's real GDP level have
 * been off by 1.0% on average since 2010."
 */
export function levelHeadline(file, { measure, range = "since2010", forecaster = UK_FORECASTER } = {}) {
  const { rows } = forecastDifferences(file, { range, forecaster });
  const kept = rows.filter((r) => r.outturn);
  if (!kept.length) return null;
  const mean = kept.reduce((sum, r) => sum + Math.abs(r.forecast / r.outturn - 1) * 100, 0) / kept.length;
  const { lead, verb, tail } = headlineFrame(kept, kept.length, range, forecaster);
  return `${lead} ${measure} level ${verb} ${mean.toFixed(1)}% ${tail}.`;
}

/**
 * How the headline is worked out, in words, for About this chart: "The
 * average size of the gap between each of the 27 OBR forecasts since June
 * 2010 for the next calendar year and the latest estimate for that year,
 * leaving out 2020 and 2021."
 */
export function vintagesMethod(file, { range = "since2010", level = false, forecaster = UK_FORECASTER } = {}) {
  const { count, rows } = forecastDifferences(file, { range, forecaster });
  if (!count) return null;
  const who = range === "all" && forecaster.otherPublisher ? nounOf(forecaster) : `${forecaster.short} ${nounOf(forecaster)}`;
  const which = range === "last10" ? `the last ${count} ${who}` : `the ${count} ${who} since ${rows[0].vintage.label}`;
  const usFiscal = file.period_type === "fiscal_year_us";
  const year = file.period_type === "fiscal_year" ? "financial year" : usFiscal ? "fiscal year" : "calendar year";
  const excluded = file.period_type === "fiscal_year" ? "2020-21 and 2021-22" : usFiscal ? "FY2020 and FY2021" : "2020 and 2021";
  const against = isFirst(file) ? "the figure first published" : "the latest estimate";
  const gap = level ? "the gap, as a share of the latest estimate," : "the gap";
  return `The headline is the average size of ${gap} between each of ${which} for the next ${year} and ${against} for that year, leaving out ${excluded}.`;
}

/**
 * Where each vintage's line starts: the year before its first forecast
 * year, so every line leaves the outturn line. A level path starts at its
 * anchor year (already today's estimate); a vintage with its own `base`
 * ({period, value}: the forecaster's estimate of that year) starts there;
 * any other starts from today's outturn for the year before its first
 * forecast year.
 *
 * @returns {Map<string, {period: string, value: number, from: "anchor"|"base"|"outturn"}>}
 */
export function vintageStarts(file, shown) {
  const starts = new Map();
  if (!file) return starts;
  const fiscal = file.period_type === "fiscal_year";
  const outturn = new Map((file.outturn ?? []).filter((o) => o.value != null).map((o) => [startYear(o.period), o]));
  for (const v of shown) {
    if (v.anchor_year != null && Number.isFinite(Number(v.anchor_year))) {
      const point = (v.values ?? []).find((p) => startYear(p.period) === Number(v.anchor_year) && p.value != null);
      if (point) starts.set(v.id, { period: point.period, value: point.value, from: "anchor" });
      continue;
    }
    if (v.base && v.base.period != null && v.base.value != null && Number.isFinite(Number(v.base.value))) {
      starts.set(v.id, { period: String(v.base.period), value: Number(v.base.value), from: "base" });
      continue;
    }
    const published = followingPeriodStart(v, file.period_type) - 1;
    const first = (v.values ?? []).filter((p) => p.value != null && startYear(p.period) >= published).map((p) => startYear(p.period));
    if (!first.length) continue;
    const before = outturn.get(Math.min(...first) - 1);
    if (before) starts.set(v.id, { period: periodOf(startYear(before.period), fiscal), value: before.value, from: "outturn" });
  }
  return starts;
}

/** The first year a vintage forecasts (drawn after its start point). */
function firstForecastYear(v, start, periodType) {
  if (start) return startYear(start.period) + (start.from === "anchor" ? 0 : 1);
  return followingPeriodStart(v, periodType) - 1;
}

/**
 * The rows the chart plots: one per period, with the outturn, the year so
 * far (`soFar`, when given) and each shown vintage as its own key (the
 * vintage's id). Each vintage's line starts from its start point
 * (vintageStarts) and runs over its forecast years. The rows run from the
 * earliest start to the last period with anything drawn.
 *
 * @param {Object} file - A vintages file
 * @param {Array<Object>} shown - The vintages shown
 * @param {{soFar?: {period: string, value: number}|null}} [options]
 */
export function vintageRows(file, shown, { soFar = null } = {}) {
  if (!file) return [];
  const fiscal = file.period_type === "fiscal_year";
  const order = (p) => periodOrdinal(p, { fiscal });
  const starts = vintageStarts(file, shown);
  const lastOutturn = (file.outturn ?? []).filter((o) => o.value != null).at(-1);
  const joinsSoFar = soFar && lastOutturn && startYear(soFar.period) === startYear(lastOutturn.period) + 1;
  const periods = new Set((file.outturn ?? []).map((o) => o.period));
  for (const v of shown) for (const p of v.values ?? []) periods.add(p.period);
  for (const s of starts.values()) periods.add(s.period);
  if (joinsSoFar) periods.add(soFar.period);
  // From the earliest start shown (the outturn before it is context enough)
  const firsts = shown.map((v) => {
    const start = starts.get(v.id);
    return start ? startYear(start.period) : firstForecastYear(v, null, file.period_type) - 1;
  });
  const from = firsts.length ? Math.min(...firsts) : -Infinity;
  const rows = [...periods]
    .filter((p) => startYear(p) >= from)
    .sort((a, b) => order(a) - order(b))
    .map((period) => {
      const row = { period };
      const o = (file.outturn ?? []).find((x) => x.period === period);
      row.outturn = o?.value ?? null;
      if (joinsSoFar) row.soFar = period === soFar.period ? soFar.value : period === lastOutturn.period ? lastOutturn.value : null;
      for (const v of shown) {
        const start = starts.get(v.id);
        const first = firstForecastYear(v, start, file.period_type);
        if (start && start.period === period) {
          row[v.id] = start.value;
          continue;
        }
        const point = (v.values ?? []).find((x) => x.period === period);
        row[v.id] = point && point.value != null && startYear(period) >= first ? point.value : null;
      }
      return row;
    });
  // Trimmed to the periods with something drawn: no axis past the data
  const keys = ["outturn", "soFar", ...shown.map((v) => v.id)];
  const drawn = (row) => keys.some((k) => row[k] != null);
  const head = rows.findIndex(drawn);
  if (head < 0) return [];
  let tail = rows.length - 1;
  while (tail > head && !drawn(rows[tail])) tail -= 1;
  return rows.slice(head, tail + 1);
}

/**
 * The monthly or quarterly series a vintages chart's year so far comes
 * from, by the file's variable, and how: the same definition as the
 * file's own annual outturn (its outturn_note).
 * - cpi: the change in the average CPI index (ONS D7BT) over the months
 *   so far, on the same months a year earlier;
 * - unemployment: the average of the calendar quarters so far (ONS dates
 *   each 3-month window by its middle month: February, May, August,
 *   November);
 * - gdp: real GDP (ONS ABMI) over the quarters so far, on the same
 *   quarters a year earlier;
 * - gdp_level: the quarters so far at an annual rate, in £ billion.
 * Borrowing has none: part of a year's borrowing is not comparable with
 * a full year's.
 */
export const SO_FAR_SERIES = { cpi: "cpi_index", unemployment: "unemp_rate", gdp: "gdp_level", gdp_level: "gdp_level" };

/** The series each vintages chart's outturn comes from, for its next release date. */
export const OUTTURN_SERIES = { ...SO_FAR_SERIES, psnb: "psnb" };

const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/**
 * The year so far, as a hollow point after the last annual outturn: the
 * year after it, from `series` (a series file, SO_FAR_SERIES), by the
 * file's own definition; null when that year already has an outturn or
 * the series has none of it, or when the outturn is as first published
 * (part of a year has no first annual figure, and the series is revised).
 *
 * @returns {{period: string, value: number, months: string, label: string}|null}
 */
export function yearSoFar(file, series) {
  if (!file || !series || file.period_type === "fiscal_year" || isFirst(file)) return null;
  const method = file.variable;
  if (!SO_FAR_SERIES[method]) return null;
  const last = (file.outturn ?? []).filter((o) => o.value != null).at(-1);
  if (!last) return null;
  const year = startYear(last.period) + 1;
  const values = new Map((series.observations ?? []).filter((o) => o.value != null).map((o) => [String(o.period), Number(o.value)]));
  const take = (keys) => keys.map((k) => values.get(k));
  // The leading run of periods of `year` with values (January onwards)
  const leading = (labels) => {
    const keys = [];
    for (const label of labels) {
      if (!values.has(`${year}-${label}`)) break;
      keys.push(label);
    }
    return keys;
  };
  const mean = (list) => list.reduce((a, b) => a + b, 0) / list.length;
  const sum = (list) => list.reduce((a, b) => a + b, 0);
  let value = null;
  let lastMonth = null;
  if (method === "cpi") {
    const months = leading(MONTH_NAMES.map((_, i) => String(i + 1).padStart(2, "0")));
    if (!months.length || months.length === 12) return null;
    const before = take(months.map((m) => `${year - 1}-${m}`));
    if (before.some((v) => v == null)) return null;
    value = (mean(take(months.map((m) => `${year}-${m}`))) / mean(before) - 1) * 100;
    lastMonth = months.length;
  } else if (method === "unemployment") {
    const middles = leading(["02", "05", "08", "11"]);
    if (!middles.length || middles.length === 4) return null;
    value = mean(take(middles.map((m) => `${year}-${m}`)));
    lastMonth = middles.length * 3;
  } else {
    const quarters = leading(["Q1", "Q2", "Q3", "Q4"]);
    if (!quarters.length || quarters.length === 4) return null;
    const now = take(quarters.map((q) => `${year}-${q}`));
    if (method === "gdp") {
      const before = take(quarters.map((q) => `${year - 1}-${q}`));
      if (before.some((v) => v == null)) return null;
      value = (sum(now) / sum(before) - 1) * 100;
    } else {
      // £ million a quarter, at an annual rate, in £ billion
      value = (mean(now) * 4) / 1000;
    }
    lastMonth = quarters.length * 3;
  }
  if (value == null || !Number.isFinite(value)) return null;
  const months = lastMonth === 1 ? "January" : `January to ${MONTH_NAMES[lastMonth - 1]}`;
  return { period: String(year), value, months, label: `${year} so far, ${months}` };
}

/** A level's year so far in £ billion as an index, at the outturn's own index scale. */
export function soFarAsIndex(soFar, rawFile) {
  if (!soFar || !rawFile) return null;
  const ref = (rawFile.outturn ?? []).filter((o) => o.value && o.index != null).at(-1);
  if (!ref) return null;
  return { ...soFar, value: (soFar.value * Number(ref.index)) / ref.value };
}
