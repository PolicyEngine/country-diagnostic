import { CalendarDays, ClockAlert, DatabaseZap } from "lucide-react";
import { staleText } from "../../utils/headline";
import { useRegistry } from "../../utils/registryContext";
import { useNextRelease } from "../../utils/releases";
import { formatDate } from "../../utils/periods";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** "Data through July to September 2026" -> "Jul to Sep 2026"; other text kept, less its lead. */
export function shortThrough(text) {
  if (!text) return null;
  let out = String(text).replace(/^Data through\s+/i, "").replace(/\s*\(provisional\)/gi, "");
  // "2025-26; latest forecast October 2026": the first part only
  out = out.split(";")[0];
  for (const month of MONTHS) out = out.replace(new RegExp(`\\b${month}\\b`, "g"), month.slice(0, 3));
  return out.trim();
}

/** "Tue 20 Jan" (with ", 07:00" when the calendar gives a time). */
export function releaseDay(release, { long = false } = {}) {
  if (!release?.date) return null;
  const date = new Date(`${release.date}T12:00:00Z`);
  const weekday = new Intl.DateTimeFormat("en-GB", { weekday: "short", timeZone: "UTC" }).format(date);
  const day = formatDate(release.date, { year: long });
  return `${weekday} ${day}${release.time ? `, ${release.time}` : ""}`;
}

/**
 * A card's dates, worked out once (ChartCard, HeatMap, Dial): the full
 * lines for About this chart and the short ones for the foot.
 *
 * @param {{text?: string|null, stale?: Array, series?: string[], updated?: string|null}|null} dates
 */
export function useCardDates(dates) {
  const { updated: fromRun } = useRegistry();
  const next = useNextRelease(dates?.series ?? []);
  if (!dates) return null;
  const updated = dates.updated === undefined ? fromRun : dates.updated;
  const staleLines = (dates.stale ?? [])
    .map(({ series, source }) => {
      const line = staleText(source);
      return line ? `${line}${series?.label ? `: ${series.label}` : ""}` : null;
    })
    .filter(Boolean);
  return {
    through: dates.text ?? null,
    short: shortThrough(dates.text),
    updated: updated ?? null,
    next,
    nextShort: next ? formatDate(next.date, { year: false }) : null,
    nextLong: next ? `${next.label}, ${releaseDay(next, { long: true })}` : null,
    staleLines,
  };
}

/**
 * A card's foot: one short line, "Oct 2026 · next 20 Jan", with icons
 * (the full Data through, Updated and Next release are in About this
 * chart), and a grey clock for a series not updated on time (no amber or
 * red: plan.yaml validation.staleness).
 *
 * The older form, `text` (and `stale`), still renders the long line for a
 * card not yet moved to `dates`.
 */
export default function CardFoot({ dates = null, text = null, stale = [], updated: given, compact = false }) {
  const { updated: fromRun } = useRegistry();
  if (compact) {
    if (!dates || (!dates.short && !dates.nextShort && !dates.staleLines.length)) return null;
    return (
      <p className="card-through card-through-short" aria-label={[dates.through, dates.nextLong && `Next release: ${dates.nextLong}`].filter(Boolean).join(". ")}>
        {dates.short && (
          <span className="card-through-part">
            <DatabaseZap size={13} aria-hidden="true" />
            {dates.short}
          </span>
        )}
        {dates.nextShort && (
          <span className="card-through-part">
            <CalendarDays size={13} aria-hidden="true" />
            next {dates.nextShort}
          </span>
        )}
        {dates.staleLines.length > 0 && (
          <span className="card-through-part card-stale" title={dates.staleLines.join("\n")}>
            <ClockAlert size={13} aria-hidden="true" />
            late
          </span>
        )}
      </p>
    );
  }
  const updated = given === undefined ? fromRun : given;
  const line = [text, updated ? `Updated ${updated}` : null].filter(Boolean).join(" · ");
  if (!line && !stale.length) return null;
  return (
    <>
      {line && <p className="card-through">{line}</p>}
      {stale.map(({ series, source }) => (
        <p key={series.id ?? series.label} className="card-stale">
          <ClockAlert size={14} aria-hidden="true" />
          {staleText(source)}
          {series.label ? `: ${series.label}` : ""}
        </p>
      ))}
    </>
  );
}
