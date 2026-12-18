/**
 * The band's status line: the tracker checks every source each morning
 * and again shortly after each scheduled release (manifest.checked), and
 * names the newest release it holds (manifest.latest_release). Times are
 * told in the country's own clock (its `zone`), London's by default, so the
 * page reads the same wherever it is opened.
 */

/** A check older than this (hours) means the daily job may have stopped. */
export const STALE_HOURS = 48;

export const CHECK_EXPLAINER =
  "The tracker checks every source each morning and again shortly after each scheduled release.";

const LONDON = "Europe/London";

/** "14 Dec 2026, 13:59" in a zone's time, or null for a missing or bad date. */
export function formatCheck(iso, { year = true, time = true, zone = null } = {}) {
  const timeZone = zone?.id ?? LONDON;
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  const day = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    day: "numeric",
    month: "short",
    ...(year ? { year: "numeric" } : {}),
  }).format(date);
  if (!time || !/T\d/.test(String(iso))) return day;
  const clock = new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(date);
  return `${day}, ${clock}`;
}

/** Whether the last check is more than STALE_HOURS before `now`. */
export function isStale(checkedIso, now) {
  if (!checkedIso || !now) return false;
  const checked = new Date(checkedIso).getTime();
  if (Number.isNaN(checked)) return false;
  return now.getTime() - checked > STALE_HOURS * 3600 * 1000;
}

/** "CPI, 16 Dec 2026" from manifest.latest_release, or null. */
export function newestData(latest) {
  if (!latest?.label) return null;
  const date = formatCheck(latest.date, { time: false });
  return date ? `${latest.label}, ${date}` : latest.label;
}
