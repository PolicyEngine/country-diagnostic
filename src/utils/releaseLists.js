import { formatValue, usSpelling } from "./values";
import { displayLabel } from "./displayLabels";
import { formatPeriod, observationLabel, shortThrough } from "./periods";

/**
 * Overview's release calendar and lists: what comes next and what is new, worked
 * out from the release calendar and the reader's clock, told in the
 * country's own time (`zone`: { id: "Europe/London", label: "UK time" }).
 */

/** How many releases each list shows before "Show all". */
export const SHOWN = 6;

/** A moment in a zone's clock: { day: "2026-12-18", time: "09:12" }. */
export function zonedNow(now, zone) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", { timeZone: zone.id, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
      .formatToParts(now)
      .map((p) => [p.type, p.value]),
  );
  return { day: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}` };
}

/** Whether a release's hour has passed (one with no hour: once its day has). */
export const isOut = (release, at) => release.date < at.day || (release.date === at.day && Boolean(release.time) && release.time <= at.time);

const order = (a, b) => a.date.localeCompare(b.date) || (a.time ?? "99").localeCompare(b.time ?? "99");

/** The calendar's own rows, less those for series the tracker does not hold. */
const tracked = (releases) => releases.filter((r) => r.tracked !== false);

/**
 * The releases still to come, soonest first: nothing already out, nor in
 * the tracker. A source dated by hand (`byHand`) joins them, marked, with the tabs its earlier releases fed.
 */
export function comingNext({ releases, byHand = [], at }) {
  const rows = tracked(releases);
  const extra = byHand
    .filter((h) => !rows.some((r) => r.label === h.label && r.date === h.date))
    .map((h) => ({ ...h, id: `by-hand-${h.label}-${h.date}`, tabs: rows.find((r) => r.label === h.label)?.tabs ?? [], byHand: true }));
  return [...rows, ...extra].filter((r) => r.status !== "in_dashboard" && !isOut(r, at)).sort(order);
}

/**
 * The releases already out, newest first, each with whether the tracker
 * holds it yet (`held`).
 */
export function latestUpdates({ releases, at }) {
  return tracked(releases)
    .filter((r) => r.status === "in_dashboard" || isOut(r, at))
    .map((r) => ({ ...r, held: r.status === "in_dashboard" }))
    .sort((a, b) => order(b, a));
}

/**
 * The newest releases whose data is in the tracker, one per release name,
 * newest first, each with the period its first series now reaches
 * ("Aug to Oct 2026"), from the manifest; null where it does not say.
 */
export function latestHeld({ releases, manifest, count = 6 }) {
  const held = tracked(releases)
    .filter((r) => r.status === "in_dashboard")
    .sort((a, b) => order(b, a));
  const firsts = held.filter((r, i) => held.findIndex((x) => x.label === r.label && x.publisher === r.publisher) === i);
  return firsts.slice(0, count).map((r) => ({ ...r, period: heldPeriod(r, manifest) }));
}

function heldPeriod(release, manifest) {
  const source = (release.series ?? []).map((id) => manifest?.sources?.[id]).find((s) => s?.data_through);
  if (!source) return null;
  // A rolling quarter is dated by its middle month: the tab's own words say which three it covers
  const tab = (release.tabs ?? []).find((t) => manifest.periodByTab?.[t] === source.data_through && manifest.dataThroughByTab?.[t]);
  return shortThrough(tab ? manifest.dataThroughByTab[tab] : formatPeriod(source.data_through));
}

/** Rows grouped by day, in their order: [{ date, rows }]. */
export function byDay(rows) {
  const days = [];
  for (const row of rows) {
    if (days.at(-1)?.date === row.date) days.at(-1).rows.push(row);
    else days.push({ date: row.date, rows: [row] });
  }
  return days;
}

/** Whole days from `today` to `date`. */
export const daysUntil = (date, today) => Math.round((Date.parse(`${date}T12:00:00Z`) - Date.parse(`${today}T12:00:00Z`)) / 86400000);

/** "today", "tomorrow", "in 4 days", "yesterday", "3 days ago". */
export function countdown(date, today) {
  const days = daysUntil(date, today);
  if (days === 0) return "today";
  if (days === 1) return "tomorrow";
  if (days === -1) return "yesterday";
  return days > 0 ? `in ${days} days` : `${-days} days ago`;
}

/** An ISO day moved by a number of days. */
export function addDays(iso, days) {
  const date = new Date(`${iso}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** An ISO month ("2026-12") moved by a number of months. */
export function addMonths(month, n) {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
}

/** A month's weeks: rows of seven ISO days, null outside the month, from `weekStart` (0 Sunday, 1 Monday). */
export function monthWeeks(month, weekStart = 1) {
  const first = `${month}-01`;
  const lead = (new Date(`${first}T12:00:00Z`).getUTCDay() - weekStart + 7) % 7;
  const cells = Array(lead).fill(null);
  for (let day = first; day.startsWith(month); day = addDays(day, 1)) cells.push(day);
  while (cells.length % 7) cells.push(null);
  return Array.from({ length: cells.length / 7 }, (_, i) => cells.slice(i * 7, i * 7 + 7));
}

/** "Today", "Tomorrow", "Yesterday", or null. */
export function dayName(date, today) {
  return { 0: "Today", 1: "Tomorrow", [-1]: "Yesterday" }[daysUntil(date, today)] ?? null;
}

// What a growth rate is measured against; a rate's own change is no headline
const SINCE = [
  [/^level$/, ""],
  [/^pct_change_(12m|4q)/, " on a year earlier"],
  [/^pct_change_3m_on_3m$/, " on the previous 3 months"],
];
const since = (row) => SINCE.find(([re]) => re.test(row.transform ?? "level"))?.[1] ?? null;

/**
 * A release's headline reading from the heat maps' rows, "CPI 3.6%,
 * November 2026": of the series it feeds, one Overview shows, then one
 * shown as published. Null unless that row's latest value came with this
 * release.
 */
export function headlineReading(release, rowsById, featured = [], code = "uk") {
  if (!release.held) return null;
  const rows = (release.series ?? [])
    .map((id) => rowsById[id])
    .filter((row) => row?.latest?.value != null && row.release?.last_release === release.date && since(row) != null);
  const rank = (row) => (featured.includes(row.series) ? 0 : 2) + (since(row) === "" ? 0 : 1);
  const row = rows.reduce((best, next) => (best && rank(best) <= rank(next) ? best : next), null);
  if (!row) return null;
  const name = usSpelling(displayLabel(row), code);
  const value = formatValue(row.latest.value, row.unit, { decimals: row.decimals });
  return { name, value: `${value}${/% of GDP/.test(row.label ?? "") && !/GDP/.test(value) ? " of GDP" : ""}`, since: since(row), period: row.latest.window_offset != null ? observationLabel(row.latest) : row.latest.name ?? null, label: row.label };
}
