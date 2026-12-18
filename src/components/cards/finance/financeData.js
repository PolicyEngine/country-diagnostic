/**
 * The public finance cards' numbers and sentences, as pure functions.
 */
import { formatValue } from "../../../utils/values";
import { fyLabel } from "../../../utils/format";

export const bn = (v) => formatValue(v, "gbp_bn");

/** Months of the financial year to a month ("2026-10" is the 7th: April is the 1st). */
export const monthsInto = (period) => {
  const m = /^\d{4}-(\d{2})$/.exec(String(period ?? ""));
  return m ? ((Number(m[1]) + 8) % 12) + 1 : null;
};

/**
 * The share of a past year's borrowing done by the same month: the year
 * before the latest, if all its 12 months are published (financialYearToDate's
 * rows and years). Null when not derivable.
 *
 * @returns {{year: string, share: number, total: number}|null}
 */
export function sameMonthShare(rows, years, months) {
  if (!months || years.length < 2) return null;
  const year = years.at(-2);
  const total = rows[11]?.[year];
  const sofar = rows[months - 1]?.[year];
  if (total == null || sofar == null || total <= 0) return null;
  return { year: fyLabel(year), share: (sofar / total) * 100, total };
}

export const UK_FY_MONTHS = ["Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec", "Jan", "Feb", "Mar"];

/**
 * Each month's running total as a share of its year's: this year's of the
 * full-year forecast, last year's of its own final total (null where last
 * year is not complete). A month in surplus lowers the share.
 *
 * @param {object[]} rows - Running totals by month, a column per year
 * @returns {{month: string, now: number|null, past: number|null}[]}
 */
export function yearShares(rows, { year, full, pastTotal }) {
  return rows.map((r) => ({
    month: r.month,
    now: r[year] != null && full ? (r[year] / full) * 100 : null,
    past: r[year - 1] != null && pastTotal > 0 ? (r[year - 1] / pastTotal) * 100 : null,
  }));
}

/** "£111.3bn borrowed in the first 7 months of 2026-27, against an OBR forecast of £133.2bn for the year." */
export function forecastSentence({ ytd, full, months, year }) {
  const lead = `${bn(ytd)} borrowed in the first ${months ?? "few"} ${months === 1 ? "month" : "months"} of ${year}`;
  return full == null ? `${lead}.` : `${lead}, against an OBR forecast of ${bn(full)} for the year.`;
}

/**
 * The year-to-date comparison in words: "Borrowing from April to October
 * 2026 was £118.0bn, £9.2bn more than a year earlier." Within 1% reads
 * "about the same as a year earlier".
 */
export function fytdHeadline(rows, years, lastMonthLabel, isFlat) {
  if (years.length < 1) return null;
  const year = years.at(-1);
  const filled = rows.filter((r) => r[year] != null);
  if (!filled.length) return null;
  const now = filled.at(-1)[year];
  const before = filled.at(-1)[year - 1];
  const first = `Borrowing from April to ${lastMonthLabel} was ${bn(now)}`;
  if (before == null) return `${first}.`;
  if (isFlat(before, now)) return `${first}, about the same as a year earlier.`;
  return `${first}, ${bn(Math.abs(now - before))} ${now > before ? "more" : "less"} than a year earlier.`;
}

// Short names for the outturn table and the words its sentence uses
const MEASURES = {
  cpi: { short: "CPI inflation", word: "inflation" },
  unemp_rate: { short: "Unemployment", word: "unemployment" },
  gdp_qoq: { short: "GDP growth", word: "growth" },
  gdp: { short: "GDP growth", word: "growth" },
};

/** A measure's short name and sentence word, by its series id (else from its own name). */
export function measureNames(row) {
  const known = MEASURES[row.series] ?? MEASURES[row.key];
  if (known) return known;
  const short = String(row.title ?? row.measure ?? "").split(",")[0];
  return { short, word: short.toLowerCase() };
}

/** A difference in points, rounded to 1 decimal place. */
const round1 = (v) => Math.round(v * 10) / 10 || 0;

/** "+0.4 pts", "−0.4 pts", "0.0 pts". */
export function formatPts(v) {
  if (v == null || !Number.isFinite(v)) return "—";
  const r = round1(v);
  return `${r > 0 ? "+" : r < 0 ? "−" : ""}${Math.abs(r).toFixed(1)} pts`;
}

/**
 * The outturn table's sentence: each measure 0.2 points or more from the
 * forecast, higher or lower (neutral words), for the period: "Unemployment
 * is lower and growth higher than the OBR expected for July to September
 * 2026." None that far: "All three are close to the OBR's forecast…".
 */
export function outturnSentence(rows, threshold = 0.2) {
  if (!rows.length) return null;
  const periods = [...new Set(rows.map((r) => r.period))];
  const when = periods.length === 1 ? `for ${periods[0]}` : "for the latest period";
  const apart = rows.filter((r) => Math.abs(round1(r.outturn - r.forecast)) >= threshold);
  if (!apart.length) return `${rows.length === 1 ? "It is" : rows.length === 2 ? "Both are" : `All ${["", "one", "two", "three", "four", "five"][rows.length] ?? rows.length} are`} close to the OBR's forecast ${when}.`;
  const parts = apart.map((r, i) => `${measureNames(r).word}${i === 0 ? " is" : ""} ${r.outturn > r.forecast ? "higher" : "lower"}`);
  const text = parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}` : parts[0];
  return `${text.charAt(0).toUpperCase()}${text.slice(1)} than the OBR expected ${when}.`;
}
