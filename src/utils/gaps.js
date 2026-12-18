/**
 * Breaks in a time series: periods with no value between two that have
 * one. The charts keep them honest (no value is drawn) but deliberate: a
 * thin dotted connector joins the two sides and one short label says why,
 * from the country's own list of known gaps (countries/us.js `gaps`). A
 * gap the list does not explain is still joined, with a plain label.
 */
import { formatPeriod, periodKind, periodOrdinal } from "./periods";

const MONTH = /^(\d{4})-(\d{2})$/;
const QUARTER = /^(\d{4})-Q([1-4])$/;

/** The period after `period` of the same kind ("2025-12" -> "2026-01", "2025-Q4" -> "2026-Q1"); null for other kinds. */
export function nextPeriod(period) {
  const text = String(period);
  let m = MONTH.exec(text);
  if (m) {
    const y = Number(m[1]);
    const mo = Number(m[2]);
    return mo === 12
      ? `${y + 1}-01`
      : `${y}-${String(mo + 1).padStart(2, "0")}`;
  }
  m = QUARTER.exec(text);
  if (m) {
    const y = Number(m[1]);
    const q = Number(m[2]);
    return q === 4 ? `${y + 1}-Q1` : `${y}-Q${q + 1}`;
  }
  return null;
}

/**
 * Rows with every month (or quarter) between the first and the last, a
 * missing one added with no values, so a chart, its table and its CSV all
 * show the break. Rows of mixed or other periods are returned as they are.
 *
 * @param {Array<Object>} rows - Oldest first, keyed by `xKey`
 */
export function fillPeriods(rows, xKey = "period") {
  if (rows.length < 2) return rows;
  const kinds = new Set(rows.map((r) => periodKind(r[xKey])));
  if (kinds.size !== 1 || !(kinds.has("month") || kinds.has("quarter")))
    return rows;
  const out = [];
  for (let i = 0; i < rows.length; i += 1) {
    out.push(rows[i]);
    if (i === rows.length - 1) continue;
    const end = periodOrdinal(rows[i + 1][xKey]);
    let p = nextPeriod(rows[i][xKey]);
    for (let n = 0; p && periodOrdinal(p) < end && n < 600; n += 1) {
      out.push({ [xKey]: p });
      p = nextPeriod(p);
    }
  }
  return out;
}

const has = (v) => v != null && Number.isFinite(Number(v));

/**
 * A line's breaks: each run of rows with no value between two rows that
 * have one, as { before, after, periods } (row indexes and the missing periods).
 */
export function gapRuns(rows, key, xKey = "period") {
  const runs = [];
  let last = -1;
  for (let i = 0; i < rows.length; i += 1) {
    if (!has(rows[i][key])) continue;
    if (last >= 0 && i - last > 1)
      runs.push({
        before: last,
        after: i,
        periods: rows.slice(last + 1, i).map((r) => r[xKey]),
      });
    last = i;
  }
  return runs;
}

/** The country's reason for a missing period ({ label, note, caveat }), or null. */
export function gapReason(period, country) {
  return (
    (country?.gaps ?? []).find((g) => g.periods.includes(String(period))) ??
    null
  );
}

/** A missing period's words for a tooltip: the reason, or "No data for Oct 2025". */
export function gapNote(period, country) {
  return (
    gapReason(period, country)?.note ??
    `No data for ${formatPeriod(period, { short: true })}`
  );
}

/**
 * Connectors over a chart's breaks: each line's rows gain one key per
 * break (`${key}__gap0`...) holding its value on the two rows either side,
 * so a dotted line can join them and nothing else. Returns the rows, the
 * connector lines and the missing periods, oldest first.
 *
 * @param {Array<Object>} rows
 * @param {Array<{key: string, connect?: boolean}>} series - Lines that join over gaps on their own (`connect`) are left alone
 */
export function withBridges(rows, series, xKey = "period") {
  const bridges = [];
  const out = rows.map((r) => ({ ...r }));
  for (const s of series) {
    if (s.connect) continue;
    gapRuns(rows, s.key, xKey).forEach((run, i) => {
      const key = `${s.key}__gap${i}`;
      out[run.before][key] = rows[run.before][s.key];
      out[run.after][key] = rows[run.after][s.key];
      bridges.push({ key, of: s.key, run });
    });
  }
  const periods = [...new Set(bridges.flatMap((b) => b.run.periods))].sort(
    (a, b) => periodOrdinal(a) - periodOrdinal(b),
  );
  return { rows: out, bridges, periods };
}

/**
 * The one label a chart shows for its breaks: the country's words
 * ("No Oct 2025 data: government shutdown"; for a month and the change a
 * year later, the pair's words), or "No data for Oct 2025" for a break it
 * does not explain. Null with none. `short`: the words for a narrow plot.
 */
export function gapLabel(periods, country, { short = false } = {}) {
  if (!periods.length) return null;
  const reasons = periods.map((p) => gapReason(p, country));
  if (reasons.every(Boolean)) {
    const labels = [...new Set(reasons.map((r) => r.label))];
    if (short)
      return labels.length === 1
        ? (reasons[0].short ?? labels[0])
        : (reasons[0].short ?? labels[0]);
    return labels.length === 1
      ? labels[0]
      : (reasons.find((r) => r.both)?.both ?? labels[0]);
  }
  return `No data for ${formatPeriod(periods[reasons.findIndex((r) => !r)], { short: true })}`;
}

/** The caveat lines for the breaks a card's rows hold, each once. */
export function gapCaveats(periods, country) {
  return [
    ...new Set(
      periods.map((p) => gapReason(p, country)?.caveat).filter(Boolean),
    ),
  ];
}
