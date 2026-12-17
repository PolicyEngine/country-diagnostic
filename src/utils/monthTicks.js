const SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/**
 * Two-level month labels: the month on every tick, the year only where it
 * changes (and on the first), so labels stop repeating "26".
 * "2025-12", "2026-01", "2026-02" -> Dec/2025, Jan/2026, Feb/—.
 *
 * @param {string[]} periods - "YYYY-MM" (a quarter "YYYY-Qn" reads as its last month)
 * @returns {Array<{period: string, month: string, year: string|null}>}
 */
export function twoLevelMonths(periods) {
  let lastYear = null;
  return periods.map((period) => {
    const m = /^(\d{4})-(?:(\d{2})|Q([1-4]))$/.exec(String(period));
    if (!m) return { period, month: String(period), year: null };
    const year = m[1];
    const month = m[2] ? SHORT[Number(m[2]) - 1] : SHORT[Number(m[3]) * 3 - 1];
    const shown = year !== lastYear ? year : null;
    lastYear = year;
    return { period, month, year: shown };
  });
}

/** One period's two-level label against the one before it (null: the first tick). */
export function monthYearLabel(period, previous) {
  const [here] = twoLevelMonths([period]);
  const before = previous ? twoLevelMonths([previous])[0] : null;
  const prevYear = before ? String(previous).slice(0, 4) : null;
  return { month: here.month, year: !before || String(period).slice(0, 4) !== prevYear ? String(period).slice(0, 4) : null };
}
