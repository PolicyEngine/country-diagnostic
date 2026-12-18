/**
 * Transforms a card can ask of a series (plan.yaml baseline.transforms_allowed)
 * when the file holds the level: 12-month change, 4-quarter change, 3
 * months on 3 months, and financial-year-to-date sums. A series whose
 * `transform` already names the one asked for is used as it is.
 */
import { periodKind, periodOrdinal } from "./periods";
import { changeUnit } from "./values";

const pct = (now, then) => (then == null || then === 0 || now == null ? null : ((now - then) / Math.abs(then)) * 100);

/** Observations keyed by their running month count. */
const byOrdinal = (observations) => new Map(observations.map((o) => [periodOrdinal(o.period), o]));

/** Percentage change on the same period `months` earlier. */
function changeOver(observations, months) {
  const index = byOrdinal(observations);
  return observations.map((o) => ({ ...o, value: pct(o.value, index.get(periodOrdinal(o.period) - months)?.value) }));
}

/** The sum of a monthly series' last 3 months against the 3 before, as a percentage change. */
function threeOnThree(observations) {
  const index = byOrdinal(observations);
  const sum = (end) => {
    const values = [0, 1, 2].map((k) => index.get(end - k)?.value);
    return values.every((v) => v != null) ? values.reduce((a, b) => a + b, 0) : null;
  };
  return observations.map((o) => {
    const at = periodOrdinal(o.period);
    return { ...o, value: pct(sum(at), sum(at - 3)) };
  });
}

/**
 * A series' observations under `wanted`. With nothing asked, or when the
 * file already holds `wanted`, the observations are returned as they are.
 *
 * @returns {{observations: Array, unit: string, transformed: boolean}}
 */
export function applyTransform(series, wanted) {
  if (!wanted || !series) {
    return { observations: series?.observations ?? [], unit: series?.unit ?? "", transformed: false };
  }
  // The pipeline's own transformed values (`transformed`, in
  // `transformed_unit`), when it applied the transform asked for
  if (series.transform === wanted && series.transformed?.length) {
    return { observations: series.transformed, unit: changeUnit(wanted, series.transformed_unit || "percent"), transformed: true };
  }
  // "as_file": the pipeline's own percentage change where it wrote one
  // (US files hold the index level in `observations`), else the level
  if (wanted === "as_file") {
    return /^pct_change/.test(series.transform ?? "") && series.transformed?.length
      ? { observations: series.transformed, unit: series.transformed_unit || "percent", transformed: true }
      : { observations: series.observations ?? [], unit: series.unit, transformed: false };
  }
  const obs = series.observations ?? [];
  const quarterly = obs.length > 0 && periodKind(obs[0].period) === "quarter";
  let out;
  switch (wanted) {
    case "pct_change_12m":
      out = changeOver(obs, 12);
      break;
    case "pct_change_4q":
      out = changeOver(obs, 12);
      break;
    case "pct_change_3m_on_3m":
      out = quarterly ? changeOver(obs, 3) : threeOnThree(obs);
      break;
    default:
      return { observations: obs, unit: series.unit, transformed: false };
  }
  return { observations: out.filter((o) => o.value != null), unit: "percent", transformed: true };
}

/** The financial year (April to March) a month falls in, by its first calendar year. */
export const fiscalYearOf = (period) => {
  const [y, m] = String(period).split("-").map(Number);
  return m >= 4 ? y : y - 1;
};

/**
 * Financial-year-to-date sums of a monthly series, one row per month of the
 * year (April first) with a column per financial year: { month: "Apr",
 * index: 0, "2025": 12.1, "2026": 13.4 }. Values in the file's unit.
 *
 * @returns {{rows: Array<Object>, years: number[]}}
 */
export function financialYearToDate(observations = []) {
  const totals = {};
  const rows = Array.from({ length: 12 }, (_, i) => ({
    index: i,
    month: ["Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec", "Jan", "Feb", "Mar"][i],
  }));
  const years = new Set();
  const sorted = [...observations].filter((o) => o.value != null && periodKind(o.period) === "month");
  sorted.sort((a, b) => periodOrdinal(a.period) - periodOrdinal(b.period));
  for (const o of sorted) {
    const year = fiscalYearOf(o.period);
    const month = Number(String(o.period).slice(5, 7));
    const index = (month + 8) % 12;
    totals[year] = (totals[year] ?? 0) + o.value;
    rows[index][year] = totals[year];
    years.add(year);
  }
  return { rows, years: [...years].sort((a, b) => a - b) };
}
