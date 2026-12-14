/**
 * The forecast vintages chart's data (PLAN.md section 8; plan.yaml
 * schemas.vintages): which vintages a range shows, the rows the chart and
 * table draw, and the factual headline on how far forecasts for the
 * following year differed from the latest estimate.
 */
import { formatChange } from "./values";
import { periodOrdinal } from "./periods";

/** The vintage ranges a reader can choose; "since2010" is the default. */
export const VINTAGE_RANGES = [
  { value: "since2010", label: "Since 2010" },
  { value: "last10", label: "Last 10" },
  { value: "all", label: "All", description: "Includes Treasury forecasts before 2010" },
];

// The OBR's first forecast (June 2010 Budget)
const OBR_START = "2010-06";

/** A vintage's publication as a running month count, from its id ("2010-06"). */
const publishedOrdinal = (vintage) => periodOrdinal(String(vintage.id).slice(0, 7));

/** The vintages a range shows, oldest first. */
export function vintagesInRange(vintages = [], range = "since2010") {
  const sorted = [...vintages].sort((a, b) => publishedOrdinal(a) - publishedOrdinal(b));
  if (range === "all") return sorted;
  const obr = sorted.filter((v) => String(v.id) >= OBR_START && v.publisher !== "HM Treasury");
  return range === "last10" ? obr.slice(-10) : obr;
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
  return y + 1;
}

/**
 * How far each vintage's forecast for the following year was from the
 * latest outturn. Vintages whose target year is in `exclude` (2020 and 2021,
 * the pandemic years) or has no outturn yet are left out.
 *
 * @returns {{count: number, meanAbs: number|null, rows: Array<{vintage, period, forecast, outturn, difference}>}}
 */
export function forecastDifferences(file, { range = "since2010", exclude = [2020, 2021] } = {}) {
  if (!file) return { count: 0, meanAbs: null, rows: [] };
  const outturn = new Map((file.outturn ?? []).filter((o) => o.value != null).map((o) => [startYear(o.period), o]));
  const rows = [];
  for (const vintage of vintagesInRange(file.vintages, range)) {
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

/**
 * The chart's factual headline (PLAN.md section 8): "Across the 32 OBR
 * forecasts since June 2010, the forecast for GDP growth in the following
 * calendar year differed from the latest estimate by 1.2 percentage points
 * on average, excluding 2020 and 2021." Never "got it wrong".
 *
 * @param {Object} file - A vintages file
 * @param {{measure: string, range?: string}} options - The measure in words ("GDP growth")
 */
export function vintagesHeadline(file, { measure, range = "since2010" } = {}) {
  const { count, meanAbs, rows } = forecastDifferences(file, { range });
  if (!count) return null;
  const who = range === "all" ? "forecasts" : "OBR forecasts";
  const since = range === "last10" ? `the last ${count}` : `the ${count}`;
  const from = range === "last10" ? "" : ` since ${rows[0].vintage.label}`;
  const year = file.period_type === "fiscal_year" ? "financial year" : "calendar year";
  const size = formatChange(meanAbs, file.unit);
  const excluded = file.period_type === "fiscal_year" ? "2020-21 and 2021-22" : "2020 and 2021";
  return `Across ${since} ${who}${from}, the forecast for ${measure} in the following ${year} differed from the latest estimate by ${size} on average, excluding ${excluded}.`;
}

/**
 * The rows the chart plots: one per period, with the outturn and each
 * shown vintage as its own key (the vintage's id). A vintage's line starts
 * at the year it was published in.
 */
export function vintageRows(file, shown) {
  if (!file) return [];
  const periods = new Set((file.outturn ?? []).map((o) => o.period));
  for (const v of shown) for (const p of v.values ?? []) periods.add(p.period);
  const fiscal = file.period_type === "fiscal_year";
  const order = (p) => periodOrdinal(p, { fiscal });
  // The outturn from the year before the first vintage shown
  const firstShown = Math.min(...shown.map((v) => Number(String(v.id).slice(0, 4))));
  const from = Number.isFinite(firstShown) ? firstShown - 1 : -Infinity;
  return [...periods]
    .filter((p) => startYear(p) >= from)
    .sort((a, b) => order(a) - order(b))
    .map((period) => {
      const row = { period };
      const o = (file.outturn ?? []).find((x) => x.period === period);
      row.outturn = o?.value ?? null;
      for (const v of shown) {
        const published = followingPeriodStart(v, file.period_type) - 1;
        const point = (v.values ?? []).find((x) => x.period === period);
        row[v.id] = point && startYear(period) >= published ? point.value : null;
      }
      return row;
    });
}
