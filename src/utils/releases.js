import { createContext, createElement, useContext, useEffect, useMemo, useState } from "react";
import useDataFile from "../hooks/useDataFile";
import { useCountry } from "./country";
import { FILES, PARSE } from "./dataContract";
import { useRegistry } from "./registryContext";

/**
 * Release dates, inside each part of the page (no strip of their own):
 * - a tab's first card: the tab's next releases and any that is out but
 *   missing (tabReleases, missingReleases);
 * - a card's foot and More info: its own series' next release
 *   (nextReleaseFor).
 *
 * The calendar (calendar.json releases[]) is read once for the page. A
 * release names its series (`series`) once the data job adds them; until
 * then a series is matched to its release stream through its own file's
 * last and next release dates (series release{}) and its tab.
 *
 * "Today" starts as the calendar's own date, so the static page and the
 * first render in the browser agree, then moves to the reader's date.
 */

const EMPTY = { releases: [], byHand: [], notes: [], from: null, to: null, status: "off", today: null };
export const ReleasesContext = createContext(EMPTY);
export const useReleases = () => useContext(ReleasesContext);

const isoDay = (date) => date.toISOString().slice(0, 10);

/** The page's calendar, for every part of it. `value` replaces the file (tests). */
export function ReleasesProvider({ children, value = null, dataThroughByTab = {} }) {
  // A country with no release calendar yet (the US) reads none
  const { hasCalendar = true } = useCountry();
  const file = useDataFile(value || !hasCalendar ? null : FILES.calendar, PARSE.calendar);
  const [today, setToday] = useState(null);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the reader's date, once the page is open
    setToday(isoDay(new Date()));
  }, []);
  const context = useMemo(() => {
    if (value) return { ...EMPTY, status: "ready", dataThroughByTab, ...value };
    const rows = file.rows ?? {};
    return {
      releases: rows.releases ?? [],
      byHand: rows.byHand ?? [],
      notes: rows.notes ?? [],
      from: rows.from ?? null,
      to: rows.to ?? null,
      status: file.status,
      today: today ?? rows.today ?? null,
      dataThroughByTab,
    };
  }, [value, file.rows, file.status, today, dataThroughByTab]);
  return createElement(ReleasesContext.Provider, { value: context }, children);
}

/** A release's tabs: its own list, else none. */
const releaseTabs = (release) => (Array.isArray(release.tabs) ? release.tabs : []);

/**
 * The calendar's release stream a series belongs to (its label, e.g.
 * "CPI"), from its file's release dates and its tab; null if none match.
 */
export function streamFor(entry, releases) {
  if (!entry) return null;
  const dates = [entry.release?.next_release, entry.release?.last_release].filter(Boolean);
  for (const date of dates) {
    const match = releases.find((r) => r.date === date && (!entry.tab || releaseTabs(r).includes(entry.tab)));
    if (match) return match.label;
  }
  return null;
}

/** Whether `release` feeds any of `seriesIds` (by its list, else by stream). */
function feeds(release, seriesIds, registry, releases) {
  if (Array.isArray(release.series) && release.series.length) {
    return seriesIds.some((id) => release.series.includes(id));
  }
  return seriesIds.some((id) => {
    const entry = registry.find((e) => e.id === id);
    return entry && streamFor(entry, releases) === release.label;
  });
}

/**
 * The next release of any of `seriesIds` from `today` on (null if not
 * known): { label, date, time, publisher }.
 */
export function nextReleaseFor({ seriesIds, releases, registry, today }) {
  if (!today || !seriesIds?.length) return null;
  return releases.find((r) => isUpcoming(r, today) && feeds(r, seriesIds, registry, releases)) ?? null;
}

/** Still to come: a later date, or today's and not yet in the tracker. */
export const isUpcoming = (release, today) =>
  release.date > today || (release.date === today && release.status !== "in_dashboard" && releaseState(release) !== "awaiting");

/** Hook form of nextReleaseFor, from the page's calendar and registry. */
export function useNextRelease(seriesIds) {
  const { releases, today } = useReleases();
  const { registry = [] } = useRegistry();
  const key = (seriesIds ?? []).join(",");
  return useMemo(
    () => nextReleaseFor({ seriesIds: key ? key.split(",") : [], releases, registry, today }),
    [key, releases, registry, today],
  );
}

/** A tab's releases, in date order, each with whether it is still to come on a day. */
export const tabReleases = (releases, tab) =>
  releases.filter((r) => r.tracked !== false && releaseTabs(r).includes(tab)).map((release) => ({ release, upcoming: (today) => Boolean(today) && isUpcoming(release, today) }));

/** Those of `releases` that are out but whose data is not in the tracker yet. */
export const missingReleases = (releases, today) =>
  today ? releases.filter((r) => r.tracked !== false && r.status === "awaiting" && r.date <= today && !isUpcoming(r, today)) : [];

/** The releases of any of `seriesIds` that are out but not in the tracker yet. */
export function useMissingReleases(seriesIds) {
  const { releases, today } = useReleases();
  const { registry = [] } = useRegistry();
  const key = (seriesIds ?? []).join(",");
  return useMemo(
    () => (key ? missingReleases(releases, today).filter((r) => feeds(r, key.split(","), registry, releases)) : []),
    [key, releases, registry, today],
  );
}

/**
 * A recent release's state in the tracker: "in_dashboard", "awaiting", or
 * null when the calendar does not say (then the line claims neither). A
 * Bank Rate decision waits for the month's series to cover it, so it reads
 * as upcoming data ("upcoming"), never as overdue.
 */
export function releaseState(release) {
  if (release?.status === "in_dashboard") return "in_dashboard";
  if (release?.status === "awaiting") return /bank rate/i.test(release.label ?? "") ? "upcoming" : "awaiting";
  return null;
}
