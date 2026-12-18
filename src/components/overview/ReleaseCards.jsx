import { useEffect, useMemo, useState } from "react";
import { ChevronDown, CircleCheck, Hourglass, RefreshCw } from "lucide-react";
import TitleIcon from "../TitleIcon";
import { useDataFiles } from "../../hooks/useDataFile";
import { useManifest } from "../../hooks/useManifest";
import { useCountry } from "../../utils/country";
import { FILES, PARSE } from "../../utils/dataContract";
import { TabLink } from "../../utils/methodLink";
import { useReleases } from "../../utils/releases";
import { SHOWN, byDay, comingNext, dayName, headlineReading, latestUpdates, zonedNow } from "../../utils/releaseLists";
import { formatCheck } from "../../utils/updateStatus";
import "./ReleaseCards.css";

/** The id the band's status popup links to. */
export const UPDATES_ID = "latest-updates";

const word = (date, options) => new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", ...options }).format(new Date(`${date}T12:00:00Z`));

/** A day as a small calendar leaf: "Tue", "22", "Dec". */
function DateBlock({ date }) {
  return (
    <time className="release-date" dateTime={date} aria-label={word(date, { weekday: "long", day: "numeric", month: "long", year: "numeric" })}>
      <span aria-hidden="true">{word(date, { weekday: "short" })}</span>
      <strong aria-hidden="true">{word(date, { day: "numeric" })}</strong>
      <span aria-hidden="true">{word(date, { month: "short" })}</span>
    </time>
  );
}

/** One release: its name and any marks, its publisher and time, the tabs it feeds. */
function Release({ release, views, zone, reading = null }) {
  const tabs = (release.tabs ?? []).map((tab) => views.find((view) => view.value === tab)).filter(Boolean);
  return (
    <li className="release">
      <p className="release-name">
        {release.label}
        {/* Only while it is still to come (`held` is set once it is out) */}
        {release.provisional && release.held === undefined && <span className="release-tag">Provisional date</span>}
        {release.byHand && <span className="release-tag">Date entered by hand</span>}
      </p>
      <p className="release-meta">
        {[release.publisher, release.time ? `${release.time} ${zone.label}` : null].filter(Boolean).join(" · ")}
      </p>
      {reading && (
        <p className="release-state is-held" title={reading.label}>
          <CircleCheck size={14} aria-hidden="true" />
          <span>
            {reading.name} <strong>{reading.value}</strong>
            {reading.since}
            {reading.period && `, ${reading.period}`}
          </span>
        </p>
      )}
      {release.held === false && (
        <p className="release-state">
          <Hourglass size={14} aria-hidden="true" />
          <span>Out, not in the tracker yet</span>
        </p>
      )}
      {tabs.length > 0 && (
        <p className="release-tabs">
          {tabs.map((view) => (
            <TabLink key={view.value} tab={view.value} className="release-tab">
              <TitleIcon name={view.icon} size={14} className="release-tab-icon" />
              {view.label}
            </TabLink>
          ))}
        </p>
      )}
    </li>
  );
}

/** A card of releases by day: the first few, then "Show all". */
function ReleaseCard({ id, title, icon, rows, empty, today, views, zone, readingOf = () => null, children }) {
  const [all, setAll] = useState(false);
  const shown = rows && (all ? rows : rows.slice(0, SHOWN));
  return (
    <article id={id} className="release-card" aria-labelledby={`${id}-title`}>
      <h3 id={`${id}-title`}>
        <TitleIcon name={icon} />
        <span className="title-text">{title}</span>
      </h3>
      {children}
      {!rows?.length ? (
        <p className="release-empty">{empty}</p>
      ) : (
        <ol className="release-days">
          {byDay(shown).map((day) => {
            const name = dayName(day.date, today);
            return (
              <li key={day.date} className="release-day">
                <DateBlock date={day.date} />
                <div className="release-day-body">
                  {name && <p className={`release-day-name${name === "Today" ? " is-today" : ""}`}>{name}</p>}
                  <ul>
                    {day.rows.map((release) => (
                      <Release key={release.id} release={release} views={views} zone={zone} reading={readingOf(release)} />
                    ))}
                  </ul>
                </div>
              </li>
            );
          })}
        </ol>
      )}
      {rows?.length > SHOWN && (
        <button type="button" className={`release-all${all ? " is-open" : ""}`} aria-expanded={all} onClick={() => setAll((was) => !was)}>
          {all ? `Show the first ${SHOWN}` : `Show all ${rows.length}`}
          <ChevronDown size={16} aria-hidden="true" />
        </button>
      )}
    </article>
  );
}

/**
 * Overview's release dates: "Coming next" and "Latest updates", side by
 * side (one above the other on a narrow screen). Both are worked out from
 * the reader's clock once the page is open, so nothing already out is
 * listed as coming, and the static page waits rather than guess a date.
 *
 * @param {Object} props
 * @param {Date} [props.now] - For tests
 */
export default function ReleaseCards({ now: fixedNow = null }) {
  const { code, views, zone, overviewRows = {} } = useCountry();
  const { releases, byHand, status } = useReleases();
  const manifest = useManifest();
  const [now, setNow] = useState(fixedNow);
  useEffect(() => {
    if (fixedNow) return undefined;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the reader's clock, once the page is open
    setNow(new Date());
    // A page left open moves releases across as their hour passes
    const timer = setInterval(() => setNow(new Date()), 60 * 1000);
    return () => clearInterval(timer);
  }, [fixedNow]);
  const tabs = useMemo(() => [...new Set([...Object.keys(overviewRows), ...views.map((v) => v.value)])].filter((tab) => views.some((v) => v.value === tab && (v.heatMap || v.subTabs?.some((s) => s.heatMap)))), [overviewRows, views]);
  const names = useMemo(() => tabs.map((tab) => FILES.heatmap(tab)), [tabs]);
  const maps = useDataFiles(names, PARSE.heatmap);
  const rowsById = useMemo(
    () => Object.fromEntries(Object.values(maps.files).flatMap((file) => (file?.groups ?? []).flatMap((g) => g.rows.map((row) => [row.series, row])))),
    [maps],
  );
  const at = now ? zonedNow(now, zone) : null;
  const ready = at && status === "ready";
  const featured = Object.values(overviewRows).flat();
  const checked = formatCheck(manifest?.checked, { zone });
  const wait = status === "error" ? "Release dates could not be loaded. Try reloading the page." : status === "missing" || status === "off" ? "Release dates appear here once the calendar is published." : "Loading release dates…";
  const shared = { today: at?.day, views, zone };
  return (
    <section className="release-cards" aria-label="Release dates">
      <ReleaseCard {...shared} id="coming-next" title="Coming next" icon="calendar" rows={ready ? comingNext({ releases, byHand, at }) : null} empty={ready ? "No more releases in the calendar." : wait} />
      <ReleaseCard
        {...shared}
        id={UPDATES_ID}
        title="Latest updates"
        icon="refresh"
        rows={ready ? latestUpdates({ releases, at }) : null}
        empty={ready ? "No recent releases in the calendar." : wait}
        readingOf={(release) => headlineReading(release, rowsById, featured, code)}
      >
        {checked && (
          <p className="release-checked">
            <RefreshCw size={14} aria-hidden="true" />
            Last checked {checked} {zone.label}
          </p>
        )}
      </ReleaseCard>
    </section>
  );
}
