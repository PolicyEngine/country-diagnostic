import { CalendarDays } from "lucide-react";
import useDataFile from "../hooks/useDataFile";
import { FILES, PARSE } from "../utils/dataContract";
import { formatDate } from "../utils/periods";
import "./ReleaseStrip.css";

/** The releases from today on, soonest first, at most `limit` of them. */
export function upcomingReleases(releases, today = new Date().toISOString().slice(0, 10), limit = 8) {
  return (releases ?? []).filter((r) => String(r.date) >= today).slice(0, limit);
}

/** A publisher's mark on its chips: "ONS", "BoE", "OBR". */
export function publisherInitials(publisher) {
  const known = { "Bank of England": "BoE", "Office for National Statistics": "ONS", "Office for Budget Responsibility": "OBR", "HM Treasury": "HMT" };
  if (known[publisher]) return known[publisher];
  return /^[A-Z]{2,5}$/.test(publisher) ? publisher : String(publisher).split(/\s+/).map((w) => w[0]).join("").slice(0, 3);
}

/** The line the strip shows when it has no chips, by the calendar file's state. */
export const STRIP_LINES = {
  loading: "Loading release dates…",
  error: "Release dates could not be loaded. Try reloading the page.",
  missing: "Release dates appear here once the calendar file is published.",
  empty: "No releases are scheduled in the next few weeks.",
};

/**
 * The next releases strip under the dials (PLAN.md section 4): one chip
 * per upcoming release ("CPI: 16 Dec"), from the ONS release calendar and
 * hand-entered Bank of England and OBR dates. A source with no date yet
 * (the OBR's next forecast) is a plain note after the chips, not a chip.
 * Loading, failed, not yet published and empty each have their own line.
 *
 * @param {Object} props
 * @param {Array<{key: string, label: string, date: string}>} [props.releases] - In place of the calendar file
 */
export default function ReleaseStrip({ releases: given = null }) {
  const file = useDataFile(given ? null : FILES.calendar, PARSE.calendar);
  const releases =
    given ??
    upcomingReleases(file.rows?.releases).map((r) => ({ key: r.id, label: r.label, date: formatDate(r.date, { year: false }), title: r.title, publisher: r.publisher }));
  const notes = given ? [] : file.rows?.notes ?? [];
  const state = given || file.status === "ready" ? "empty" : file.status === "off" ? "missing" : file.status;
  return (
    <section className="release-strip" aria-label="Next releases" data-state={releases.length ? "ready" : state}>
      <span className="release-strip-lead">
        <CalendarDays size={16} aria-hidden="true" />
        Next releases
      </span>
      {releases.length > 0 ? (
        <ul className="release-strip-list">
          {releases.map((release) => (
            <li key={release.key} className="release-chip" title={release.title ?? undefined}>
              <CalendarDays className="release-chip-icon" size={14} aria-hidden="true" />
              {release.publisher && (
                <abbr className="release-chip-publisher" title={release.publisher}>
                  {publisherInitials(release.publisher)}
                </abbr>
              )}
              <span>
                {release.label}: {release.date}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <span className="release-strip-empty" role={state === "error" ? "alert" : undefined}>
          {STRIP_LINES[state] ?? STRIP_LINES.missing}
        </span>
      )}
      {notes.map((n) => (
        <span key={`${n.publisher}-${n.label}`} className="release-strip-note">
          {n.note}
        </span>
      ))}
    </section>
  );
}
