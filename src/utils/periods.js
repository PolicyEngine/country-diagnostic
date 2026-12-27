/**
 * Periods as the data files write them (plan.yaml schemas.series): a month
 * "2026-10", a quarter "2026-Q3", a calendar year "2026" or a fiscal year
 * "2026-27". Labels for the page, an order for sorting, and the month a
 * value sits under in the heat map's month columns.
 */

export const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];
const SHORT = MONTHS.map((month) => month.slice(0, 3));

const MONTH_RE = /^(\d{4})-(\d{2})$/;
const QUARTER_RE = /^(\d{4})-Q([1-4])$/;
const YEAR_RE = /^(\d{4})$/;

/**
 * What kind of period a string is: "month", "quarter", "year", "fiscal" or
 * null. "2011-12" could be December 2011 or the fiscal year 2011-12: pass
 * `fiscal: true` where the series is fiscal (frequency "FY", period_type
 * "fiscal_year"). Without it, a second part above 12 ("2026-27") is a
 * fiscal year and anything else a month.
 */
export function periodKind(period, { fiscal = false } = {}) {
  const text = String(period ?? "");
  if (QUARTER_RE.test(text)) return "quarter";
  if (YEAR_RE.test(text)) return "year";
  const match = text.match(MONTH_RE);
  if (!match) return null;
  const second = Number(match[2]);
  const next = (Number(match[1]) + 1) % 100;
  if (fiscal && second === next) return "fiscal";
  if (second >= 1 && second <= 12) return "month";
  return second === next ? "fiscal" : null;
}

/**
 * A period's last month as a running count (year × 12 + month − 1), for
 * sorting and for placing a value in a month column. A quarter ends in its
 * third month, a calendar year in December, a fiscal year in March.
 */
export function periodOrdinal(period, options) {
  const text = String(period ?? "");
  const kind = periodKind(text, options);
  if (kind === "month") {
    const [, y, m] = text.match(MONTH_RE);
    return Number(y) * 12 + Number(m) - 1;
  }
  if (kind === "quarter") {
    const [, y, q] = text.match(QUARTER_RE);
    return Number(y) * 12 + Number(q) * 3 - 1;
  }
  if (kind === "year") return Number(text) * 12 + 11;
  if (kind === "fiscal") return (Number(text.slice(0, 4)) + 1) * 12 + 2;
  return Number.NaN;
}

/** A running month count back as "YYYY-MM". */
export const monthFromOrdinal = (ordinal) =>
  `${Math.floor(ordinal / 12)}-${String((ordinal % 12) + 1).padStart(2, "0")}`;

/** The year a period ends in (a fiscal year's second calendar year). */
export const periodYear = (period) => Math.floor(periodOrdinal(period) / 12);

/**
 * A period for the page: "October 2026" ("Oct 2026" when `short`),
 * "July to September 2026" for a quarter, "2026", "2026-27".
 */
export function formatPeriod(period, { short = false, fiscal = false } = {}) {
  if (period == null || period === "") return "—";
  const text = String(period);
  const kind = periodKind(text, { fiscal });
  const names = short ? SHORT : MONTHS;
  if (kind === "month") {
    const [, y, m] = text.match(MONTH_RE);
    return `${names[Number(m) - 1]} ${y}`;
  }
  if (kind === "quarter") {
    const [, y, q] = text.match(QUARTER_RE);
    const first = (Number(q) - 1) * 3;
    return short ? `Q${q} ${y}` : `${names[first]} to ${names[first + 2]} ${y}`;
  }
  return text;
}

const MONTH_BY_ABBR = Object.fromEntries(SHORT.map((name, i) => [name.toUpperCase(), i]));

/**
 * A publisher's own period label (ONS writes "2026 JUL-SEP" for a rolling
 * quarter and "2026 OCT" for a month) in the page's words: "July to
 * September 2026", "October 2026". Anything else is returned as given.
 */
export function formatPublisherLabel(label, { short = false } = {}) {
  if (!label) return "";
  const text = String(label).trim();
  const names = short ? SHORT : MONTHS;
  const range = text.match(/^(\d{4})\s+([A-Z]{3})-([A-Z]{3})$/i);
  if (range) {
    const [, y, a, b] = range;
    const from = MONTH_BY_ABBR[a.toUpperCase()];
    const to = MONTH_BY_ABBR[b.toUpperCase()];
    if (from != null && to != null) {
      // ONS dates a window across the new year by its first year:
      // "2025 DEC-FEB" is December 2025 to February 2026 (period 2026-01)
      return from > to
        ? `${names[from]} ${y} to ${names[to]} ${Number(y) + 1}`
        : `${names[from]} to ${names[to]} ${y}`;
    }
  }
  const single = text.match(/^(\d{4})\s+([A-Z]{3})$/i);
  if (single && MONTH_BY_ABBR[single[2].toUpperCase()] != null) {
    return `${names[MONTH_BY_ABBR[single[2].toUpperCase()]]} ${single[1]}`;
  }
  // "Sep-2026", "Nov-26" or "Nov 2026", with ONS's "[p]" for provisional
  const monthFirst = text.match(/^([A-Z]{3})[a-z]*[-\s](\d{2}|\d{4})(\s*\[p\])?$/i);
  if (monthFirst && MONTH_BY_ABBR[monthFirst[1].toUpperCase()] != null) {
    const year = monthFirst[2].length === 2 ? `20${monthFirst[2]}` : monthFirst[2];
    return `${names[MONTH_BY_ABBR[monthFirst[1].toUpperCase()]]} ${year}${monthFirst[3] ? " (provisional)" : ""}`;
  }
  return text;
}

// Transforms whose monthly values each cover the 3 months to their month
const THREE_MONTH_TRANSFORMS = new Set(["pct_change_3m_on_3m", "pct_change_12m_3m_sum"]);
const WINDOW_OFFSET = { middle_month_of_rolling_quarter: 1, end_month_of_3m_average: 0 };

/**
 * For monthly values that each cover 3 months, how many months after its
 * dated month the window ends: 1 where ONS dates it by the middle month (the
 * Labour Force Survey), 0 where it is dated by its last (average weekly
 * earnings, GDP or retail sales on the previous 3 months). Null where a
 * value covers its own period.
 *
 * @param {string|null} [convention] - The series' period_convention
 * @param {string|null} [transform] - The transform of the values shown, if any
 */
export function windowOffset(convention, transform = null) {
  return WINDOW_OFFSET[convention] ?? (THREE_MONTH_TRANSFORMS.has(transform) ? 0 : null);
}

/**
 * The 3 months a dated value covers: "2026-09" with offset 1 is "August to
 * October 2026" ("Aug-Oct 2026" when `short`). Without an offset, or for a
 * quarter, the period itself.
 */
export function windowName(period, offset, { short = false } = {}) {
  if (offset == null || periodKind(period) !== "month") return formatPeriod(period, { short });
  const end = periodOrdinal(period) + offset;
  const [from, to] = [end - 2, end].map((at) => formatPeriod(monthFromOrdinal(at), { short }));
  return from.slice(-4) === to.slice(-4) ? `${from.slice(0, -5)}${short ? "-" : " to "}${to}` : `${from} to ${to}`;
}

/** Observations marked with their window, so observationLabel names all 3 months. */
export const withWindow = (observations, offset) =>
  offset == null ? observations : observations.map((o) => (periodKind(o.period) === "month" ? { ...o, window_offset: offset } : o));

/** A CSV's period heading: it keeps the files' dates, so it says which month of a window they are. */
export const periodHeading = (offset) => (offset == null ? "Period" : `Period (3-month windows by their ${offset ? "middle" : "last"} month)`);

/** An observation's period as the page shows it: its 3-month window, else the publisher's label when given. */
export const observationLabel = (obs, options) => {
  if (obs?.window_offset != null) return windowName(obs.period, obs.window_offset, options);
  return obs?.label ? formatPublisherLabel(obs.label, options) : formatPeriod(obs?.period, options);
};

/**
 * The month column a value sits under in the heat map (PLAN.md section 5):
 * quarterly values and rolling 3-month windows go under the window's last
 * month, so unemployment for July to September (ONS dates it August, the
 * window's middle month) sits under September. An explicit `column` wins.
 *
 * @param {{period: string, column?: string}} cell
 * @param {string} [convention] - The series' period_convention
 */
export function columnOf(cell, convention) {
  if (cell?.column) return cell.column;
  const ordinal = periodOrdinal(cell?.period);
  if (!Number.isFinite(ordinal)) return null;
  const shift = convention === "middle_month_of_rolling_quarter" ? 1 : 0;
  return monthFromOrdinal(ordinal + shift);
}

/** Sort observations by period, oldest first. */
export const byPeriod = (a, b) => periodOrdinal(a.period) - periodOrdinal(b.period);

/** A date "2026-12-16" as "16 Dec 2026" ("16 December 2026" when `long`). */
export function formatDate(iso, { long = false, year = true } = {}) {
  if (!iso) return "—";
  const match = String(iso).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return String(iso);
  const [, y, m, d] = match;
  const month = (long ? MONTHS : SHORT)[Number(m) - 1];
  return `${Number(d)} ${month}${year ? ` ${y}` : ""}`;
}

/** "Data through July to September 2026" -> "Jul to Sep 2026"; other text kept, less its lead. */
export function shortThrough(text) {
  if (!text) return null;
  let out = String(text).replace(/^Data through\s+/i, "").replace(/\s*\(provisional\)/gi, "");
  // "2025-26; latest forecast October 2026": the first part only
  out = out.split(";")[0];
  for (const month of MONTHS) out = out.replace(new RegExp(`\\b${month}\\b`, "g"), month.slice(0, 3));
  return out.trim();
}
