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

/** Whole minutes between two times. */
const minutesBetween = (from, to) => Math.floor((to.getTime() - from.getTime()) / 60000);

/** An ISO day in a zone, "2026-12-18". */
const zoneDay = (date, timeZone) =>
  new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(date);

/**
 * How long ago a check was, in words: "just now" (under 5 minutes),
 * "12 minutes ago", "3 hours ago" (under a day), "yesterday" (the day
 * before in the country's clock), else null (the date says it).
 */
export function timeAgo(iso, now, zone = null) {
  if (!iso || !now) return null;
  const then = new Date(iso);
  if (Number.isNaN(then.getTime())) return null;
  const minutes = minutesBetween(then, now);
  if (minutes < 5) return "just now";
  if (minutes < 60) return `${minutes} minutes ago`;
  if (minutes < 24 * 60) {
    const hours = Math.floor(minutes / 60);
    return hours === 1 ? "1 hour ago" : `${hours} hours ago`;
  }
  const timeZone = zone?.id ?? LONDON;
  const yesterday = zoneDay(new Date(now.getTime() - 24 * 3600 * 1000), timeZone);
  return zoneDay(then, timeZone) === yesterday ? "yesterday" : null;
}

/**
 * The status line's words: "Checked 2 hours ago · 18 Dec, 07:24 UK time";
 * before the reader's clock is known, or for an older check, the time only
 * ("Checked 14 Dec, 07:24 UK time"). The year shows only when it is not
 * the reader's.
 */
export function checkLine(iso, now, zone = null) {
  const sameYear = !now || !iso || new Date(iso).getUTCFullYear() === now.getUTCFullYear();
  const when = formatCheck(iso, { year: !sameYear, zone });
  if (!when) return null;
  const stamp = /T\d/.test(String(iso)) ? `${when} ${zone?.label ?? "UK time"}` : when;
  const ago = timeAgo(iso, now, zone);
  return ago ? { ago, stamp } : { ago: null, stamp };
}

const dayStart = (day) => new Date(`${day}T00:00:00Z`);

/**
 * When the data job next runs, as { day, time } in the country's clock:
 * the daily check, or a weekday follow-up slot (the first at or after a
 * release due that day that the tracker does not hold yet), whichever
 * comes first after `now`.
 *
 * @param {{daily: string, afterRelease?: string[]}} checks - The country's slots
 * @param {Array<{date: string, time?: string, held?: boolean}>} releases - The calendar's releases
 * @param {{day: string, time: string}} at - Now, in the country's clock
 */
export function nextCheck(checks, releases, at) {
  if (!checks?.daily || !at) return null;
  const slots = [];
  for (let i = 0; i < 8; i++) {
    const day = new Date(dayStart(at.day).getTime() + i * 86400000).toISOString().slice(0, 10);
    slots.push({ day, time: checks.daily });
  }
  const weekday = (day) => ![0, 6].includes(dayStart(day).getUTCDay());
  for (const r of releases ?? []) {
    if (r.held === true || !r.date || !weekday(r.date)) continue;
    const time = (checks.afterRelease ?? []).filter((t) => !r.time || t >= r.time).sort()[0];
    if (time) slots.push({ day: r.date, time });
  }
  const after = slots.filter((s) => s.day > at.day || (s.day === at.day && s.time > at.time));
  after.sort((a, b) => a.day.localeCompare(b.day) || a.time.localeCompare(b.time));
  return after[0] ?? null;
}

/** "today, 13:00", "tomorrow, 07:20" or "22 Dec, 07:05" for a slot. */
export function slotText(slot, today) {
  if (!slot) return null;
  const next = new Date(dayStart(today).getTime() + 86400000).toISOString().slice(0, 10);
  const day =
    slot.day === today
      ? "today"
      : slot.day === next
        ? "tomorrow"
        : new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", day: "numeric", month: "short" }).format(dayStart(slot.day));
  return `${day}, ${slot.time}`;
}

/**
 * The newest data's words: "Company insolvencies, 18 Dec, 12:42 UK time".
 * The time is the data's last change (manifest.updated) when that fell on
 * the release's day; otherwise the release's day only.
 */
export function newestLine(latest, updatedIso, zone = null) {
  if (!latest?.label) return null;
  const timeZone = zone?.id ?? LONDON;
  const updated = updatedIso ? new Date(updatedIso) : null;
  if (updated && !Number.isNaN(updated.getTime()) && latest.date && zoneDay(updated, timeZone) === latest.date && /T\d/.test(updatedIso)) {
    return `${latest.label}, ${formatCheck(updatedIso, { year: false, zone })} ${zone?.label ?? "UK time"}`;
  }
  const date = formatCheck(latest.date, { time: false, year: false });
  return date ? `${latest.label}, ${date}` : latest.label;
}

/** How often an open page re-reads manifest.json for new data (ms). */
export const POLL_MS = 10 * 60 * 1000;
