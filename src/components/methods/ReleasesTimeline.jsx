import { CalendarDays, Check, Circle, Hourglass } from "lucide-react";
import InfoTip from "../InfoTip";
import { FilterChips, PublisherChip } from "./MethodsParts";
import { STATUS_TEXT, dayLabel, publisherShort, releaseStatus, releaseWeeks, tabLabel } from "./methodsData";

const STATUS_ICONS = {
  in_dashboard: Check,
  awaiting: Hourglass,
  upcoming: CalendarDays,
  released: Circle,
};

/** A release's state as an icon and words: in the tracker, awaiting data, upcoming, released. */
export function ReleaseStatus({ status }) {
  const Icon = STATUS_ICONS[status] ?? Circle;
  return (
    <span className={`methods-release-status is-${status}`} data-status={status}>
      <Icon size={14} aria-hidden="true" />
      <span>{STATUS_TEXT[status]}</span>
    </span>
  );
}

/**
 * The release calendar as a compact timeline, grouped by week, each
 * release with its state, filtered by publisher.
 *
 * @param {Object} props
 * @param {Array<Object>} props.releases - The releases shown (already filtered)
 * @param {Array<Object>} props.publisherOptions - FilterChips options
 * @param {string} props.publisher - The pressed chip
 * @param {(value: string) => void} props.onPublisher
 * @param {string|null} props.today
 * @param {string} props.status - The calendar's load state
 */
export default function ReleasesTimeline({ releases, total, publisherOptions, publisher, onPublisher, today, status }) {
  if (!total) {
    return (
      <p className="methods-empty">
        {status === "loading"
          ? "Loading release dates…"
          : status === "error"
            ? "Release dates could not be loaded. Try reloading the page."
            : status === "ready"
              ? "No releases are scheduled in the next few weeks."
              : "Release dates appear here once the calendar file is published."}
      </p>
    );
  }
  const weeks = releaseWeeks(releases, today);
  return (
    <div className="methods-releases">
      {publisherOptions.length > 2 && <FilterChips label="Publisher" options={publisherOptions} value={publisher} onChange={onPublisher} />}
      <ol className="methods-timeline" aria-label="Releases by week">
        {weeks.map((week) => (
          <li key={week.week} className={`methods-week${week.current ? " is-current" : ""}`}>
            <h4 className="methods-week-label">
              {week.label}
              {week.current && <span className="methods-tag is-quiet">This week</span>}
            </h4>
            <ul className="methods-week-list">
              {week.releases.map((r) => {
                const state = releaseStatus(r, today);
                return (
                  <li key={r.id} className="methods-release" data-status={state}>
                    <span className="methods-release-date">
                      {dayLabel(r.date)}
                      {r.time && <span className="methods-release-time">{r.time}</span>}
                    </span>
                    <span className="methods-release-name">
                      <span className="methods-release-label">{r.label}</span>
                      <InfoTip
                        label={r.label}
                        content={[
                          ["Release", r.title],
                          ["Publisher", r.publisher],
                          ["Tabs", (Array.isArray(r.tabs) ? r.tabs : []).map(tabLabel).join(", ")],
                        ]}
                      />
                    </span>
                    <PublisherChip publisher={r.publisher} short={publisherShort(r.publisher)} />
                    <ReleaseStatus status={state} />
                  </li>
                );
              })}
            </ul>
          </li>
        ))}
      </ol>
      {releases.length === 0 && <p className="methods-empty">No releases from this publisher in the calendar.</p>}
    </div>
  );
}
