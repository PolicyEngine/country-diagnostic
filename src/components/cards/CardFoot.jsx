import { createContext, useContext } from "react";
import { ArrowRight, CalendarDays, ClockAlert, DatabaseZap, Hourglass } from "lucide-react";
import Tip from "../Tip";
import { calendarAnchor } from "../overview/calendarLink";
import { useCountry } from "../../utils/country";
import { staleText } from "../../utils/headline";
import { TabLink } from "../../utils/methodLink";
import { useRegistry } from "../../utils/registryContext";
import { missingReleases, tabReleases, useMissingReleases, useNextRelease, useReleases } from "../../utils/releases";
import { formatDate, shortThrough } from "../../utils/periods";
import "./CardFoot.css";

/** "Tue 20 Jan" (with ", 07:00" when the calendar gives a time). */
export function releaseDay(release, { long = false } = {}) {
  if (!release?.date) return null;
  const date = new Date(`${release.date}T12:00:00Z`);
  const weekday = new Intl.DateTimeFormat("en-GB", { weekday: "short", timeZone: "UTC" }).format(date);
  const day = formatDate(release.date, { year: long });
  return `${weekday} ${day}${release.time ? `, ${release.time}` : ""}`;
}

/** "Aug to Oct 2026" -> "Aug-Oct 2026"; a window over two years keeps its "to". */
const tagPeriod = (text) => text?.replace(/^([A-Z][a-z]{2}) to ([A-Z][a-z]{2} \d{4})$/, "$1-$2") ?? null;

/**
 * The tab whose dates this card shows, where it is the tab's first card:
 * its foot then covers the whole tab ("Data to Aug-Oct 2026", the next
 * release by name, "and 2 more").
 */
export const TabDatesContext = createContext(null);

/**
 * A card's dates, worked out once (ChartCard, HeatMap, Dial): the full
 * lines for About this chart and the short ones for the foot's tags.
 *
 * @param {{text?: string|null, stale?: Array, series?: string[], updated?: string|null, own?: boolean}|null} dates
 *   `own`: the card's dates are its own (two projections' dates), never the tab's
 */
export function useCardDates(dates) {
  const { updated: fromRun } = useRegistry();
  const { releases, today, dataThroughByTab = {} } = useReleases();
  const next = useNextRelease(dates?.series ?? []);
  const missing = useMissingReleases(dates?.series ?? []);
  const tabDates = useContext(TabDatesContext);
  if (!dates) return null;
  const tab = dates.own ? null : tabDates;
  const updated = dates.updated === undefined ? fromRun : dates.updated;
  const staleLines = (dates.stale ?? [])
    .map(({ series, source }) => {
      const line = staleText(source);
      return line ? `${line}${series?.label ? `: ${series.label}` : ""}` : null;
    })
    .filter(Boolean);
  const own = {
    through: dates.text ?? null,
    short: tagPeriod(shortThrough(dates.text)),
    updated: updated ?? null,
    next,
    nextShort: next ? formatDate(next.date, { year: false }) : null,
    nextLong: next ? `${next.label}, ${releaseDay(next, { long: true })}` : null,
    staleLines,
    missing,
  };
  if (!tab) return own;
  const mine = tabReleases(releases, tab);
  return {
    ...own,
    tab: {
      short: tagPeriod(shortThrough(dataThroughByTab[tab])) ?? own.short,
      next: mine.filter((r) => r.upcoming(today)).map((r) => r.release),
    },
    missing: missingReleases(mine.map((r) => r.release), today),
  };
}

/** A release that is out but missing: "Bank Rate decision, 17 Dec: not in yet". */
const missingText = (r) => `${r.label}, ${formatDate(r.date, { year: false })}: not in yet`;

/** The words of a card's tags, for its image downloads. */
export function tagWords(dates) {
  if (!dates) return [];
  const first = dates.tab?.next[0];
  const through = dates.tab?.short ?? dates.short;
  return [
    through && { kind: "data", text: dates.tab ? `Data to ${through}` : through },
    dates.tab ? first && { kind: "next", text: `Next: ${first.label}, ${releaseDay(first)}` } : dates.nextShort && { kind: "next", text: `Next ${dates.nextShort}` },
    ...dates.missing.map((r) => ({ kind: "missing", text: missingText(r) })),
  ].filter(Boolean);
}

/** A next-release tag: opens its day in Overview's calendar; its tip names the release and time. */
function NextTag({ release, children }) {
  const { zone } = useCountry();
  const full = `${release.label}, ${releaseDay(release, { long: true })}${release.time ? ` ${zone.label}` : ""}`;
  return (
    <Tip content={full}>
      <TabLink tab="overview" anchor={calendarAnchor(release.date)} className="date-tag is-next" aria-label={`Next release: ${full}. See it in the calendar`}>
        <CalendarDays size={13} aria-hidden="true" />
        {children}
      </TabLink>
    </Tip>
  );
}

/**
 * A card's dates as small tags: the period its data reaches ("Nov 2026"),
 * the next release ("Next 13 Jan"), any release that is out but not in the
 * tracker, and a series not updated on time (grey, no amber or red:
 * plan.yaml validation.staleness). The full dates are in About this chart.
 * A tab's first card names the tab's next release in full.
 *
 * @param {{dates: ReturnType<typeof useCardDates>}} props
 */
export default function CardFoot({ dates = null }) {
  if (!dates) return null;
  const { tab, missing } = dates;
  const through = tab?.short ?? dates.short;
  const [first, ...rest] = tab?.next ?? [];
  if (!through && !dates.next && !first && !missing.length && !dates.staleLines.length) return null;
  return (
    <div className={`date-tags${tab ? " is-tab" : ""}`}>
      {through && (
        <span className="date-tag is-data" title={dates.through ?? undefined}>
          <DatabaseZap size={13} aria-hidden="true" />
          {tab ? "Data to " : <span className="policy-sr-only">Data through </span>}
          {through}
        </span>
      )}
      {tab
        ? first && (
            <NextTag release={first}>
              <span>
                <span className="date-tag-wide">Next: </span>
                {first.label}, <span className="date-tag-wide">{releaseDay({ date: first.date }).split(" ")[0]} </span>
                {formatDate(first.date, { year: false })}
                {first.time && <span className="date-tag-wide">, {first.time}</span>}
              </span>
            </NextTag>
          )
        : dates.next && <NextTag release={dates.next}>Next {dates.nextShort}</NextTag>}
      {rest.length > 0 && (
        <Tip
          content={
            <ul className="date-tags-more-list">
              {rest.map((r) => (
                <li key={r.id}>
                  {r.label}, {releaseDay(r, { long: true })}
                </li>
              ))}
            </ul>
          }
        >
          <button type="button" className="date-tags-more" aria-label={`and ${rest.length} more: ${rest.map((r) => `${r.label}, ${releaseDay(r, { long: true })}`).join("; ")}`}>
            <span className="date-tag-wide">and </span>
            <span className="date-tag-phone">+</span>
            {rest.length} more
          </button>
        </Tip>
      )}
      {missing.map((r) => (
        <span key={r.id} className="date-tag is-missing" title={`${r.label} came out on ${formatDate(r.date)}. Its data is not in the tracker yet.`}>
          <Hourglass size={13} aria-hidden="true" />
          {missingText(r)}
        </span>
      ))}
      {dates.staleLines.length > 0 && (
        <Tip content={dates.staleLines.join("; ")}>
          <span className="date-tag is-missing is-late" tabIndex={0}>
            <ClockAlert size={13} aria-hidden="true" />
            Late
          </span>
        </Tip>
      )}
      {tab && (
        <TabLink tab="overview" anchor={calendarAnchor()} className="date-tags-calendar">
          See calendar
          <ArrowRight size={13} aria-hidden="true" />
        </TabLink>
      )}
    </div>
  );
}
