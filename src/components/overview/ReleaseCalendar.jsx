import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowDown, ArrowUp, CalendarDays, Check, ChevronDown, ChevronLeft, ChevronRight, CircleCheck, Equal, Hourglass, List, RefreshCw, Timer } from "lucide-react";
import Tip from "../Tip";
import ViewToggle from "../ViewToggle";
import TitleIcon from "../TitleIcon";
import { useDataFiles } from "../../hooks/useDataFile";
import { useManifest } from "../../hooks/useManifest";
import { useCountry } from "../../utils/country";
import { FILES, PARSE } from "../../utils/dataContract";
import { OPEN_VIEW_EVENT, TabLink } from "../../utils/methodLink";
import { useReleases } from "../../utils/releases";
import { SHOWN, addDays, addMonths, byDay, comingNext, countdown, dayName, headlineReading, latestUpdates, monthWeeks, zonedNow } from "../../utils/releaseLists";
import { formatCheck } from "../../utils/updateStatus";
import { CALENDAR_ID, anchorDay } from "./calendarLink";
import "./ReleaseCalendar.css";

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

/** A rate as published: "4%", or a target range "4.00-4.25%". */
const rateText = (rate) =>
  Array.isArray(rate) ? `${rate.map((v) => Number(v).toFixed(2)).join("–")}%` : `${Number(rate).toLocaleString("en-GB", { maximumFractionDigits: 2 })}%`;

const OUTCOME_ICONS = { raised: ArrowUp, cut: ArrowDown, lowered: ArrowDown, held: Equal };

/**
 * A rate decision's outcome in words, from the calendar's `outcome`
 * ({rate, previous, change, decision}): "Bank Rate held at 4%", "Fed
 * raised the target range to 4.00–4.25%". Null for anything else.
 */
export function outcomeText(release) {
  const o = release?.outcome;
  if (!o || o.rate == null || !o.decision) return null;
  const who = Array.isArray(o.rate) ? "Fed" : release.publisher === "Bank of England" ? "Bank Rate" : release.publisher ?? "Rate";
  const what = Array.isArray(o.rate) ? " the target range" : "";
  const verb = { raised: "raised", cut: "cut", lowered: "cut", held: "held" }[o.decision] ?? o.decision;
  return `${who} ${verb}${what} ${verb === "held" ? "at" : "to"} ${rateText(o.rate)}`;
}

/** One release: its name and any marks, its publisher and time, the tabs it feeds. */
function Release({ release, views, zone, reading = null }) {
  const tabs = (release.tabs ?? []).map((tab) => views.find((view) => view.value === tab)).filter(Boolean);
  const outcome = outcomeText(release);
  const OutcomeIcon = OUTCOME_ICONS[release.outcome?.decision] ?? CircleCheck;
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
      {outcome && (
        <p className={`release-state is-held release-outcome is-${release.outcome.decision}`}>
          <OutcomeIcon size={14} aria-hidden="true" />
          <span>
            <strong>{outcome}</strong>
            {release.outcome.previous != null && release.outcome.decision !== "held" ? `, from ${rateText(release.outcome.previous)}` : ""}
          </span>
        </p>
      )}
      {reading && !outcome && (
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

/** Releases by day, as a list: the first few, then "Show all". */
function ReleaseList({ title, icon, rows, empty, today, readingOf, ...rest }) {
  const [all, setAll] = useState(false);
  const shown = all ? rows : rows.slice(0, SHOWN);
  return (
    <section className="release-list" aria-label={title}>
      <h4>
        <TitleIcon name={icon} size={16} className="release-list-icon" />
        {title}
      </h4>
      {!rows.length ? (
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
                      <Release key={release.id} release={release} reading={readingOf(release)} {...rest} />
                    ))}
                  </ul>
                </div>
              </li>
            );
          })}
        </ol>
      )}
      {rows.length > SHOWN && (
        <button type="button" className={`release-all${all ? " is-open" : ""}`} aria-expanded={all} onClick={() => setAll((was) => !was)}>
          {all ? `Show the first ${SHOWN}` : `Show all ${rows.length}`}
          <ChevronDown size={16} aria-hidden="true" />
        </button>
      )}
    </section>
  );
}

const longDay = (date) => word(date, { weekday: "long", day: "numeric", month: "long", year: "numeric" });

/** A release's state as the calendar marks it. */
const stateOf = (release) => (release.held === undefined ? "next" : release.held ? "held" : "missing");
const STATE_WORDS = { held: "in the tracker", missing: "out, not in the tracker yet", next: "to come" };

/** One release's mark: filled with a tick (in the tracker), outlined (to come) or a dashed hourglass (out, missing). */
function Mark({ state, icon }) {
  return (
    <span className={`release-mark is-${state}`} aria-hidden="true">
      {state === "missing" ? <Hourglass size={13} strokeWidth={2} /> : <TitleIcon name={icon ?? "calendar"} size={13} className="release-mark-icon" />}
      {state === "held" && (
        <span className="release-mark-tick">
          <Check size={8} strokeWidth={4} />
        </span>
      )}
    </span>
  );
}

// Marks in one day of the grid, before "+2"
const MARKS = 3;

/**
 * The month as a grid of days (one tab stop: the arrow keys move by day and
 * week, Home and End to the week's ends, Page Up and Down by month; Enter
 * picks the day), each day's releases as their tabs' icons.
 */
function MonthGrid({ month, months, onMonth, days, picked, onPick, today, weekStart, iconOf }) {
  const [focus, setFocus] = useState(null);
  const gridRef = useRef(null);
  const wantFocus = useRef(false);
  const weeks = useMemo(() => monthWeeks(month, weekStart), [month, weekStart]);
  const active = [focus, picked, today, [...days.keys()].find((d) => d.startsWith(month)), `${month}-01`].find((d) => d?.startsWith(month));
  useEffect(() => {
    if (!wantFocus.current) return;
    wantFocus.current = false;
    gridRef.current?.querySelector(`[data-day="${active}"]`)?.focus();
  }, [active, month]);
  const go = (day) => {
    const to = day.slice(0, 7);
    if (!months.includes(to)) return;
    wantFocus.current = true;
    setFocus(day);
    if (to !== month) onMonth(to);
  };
  const onKeyDown = (event) => {
    const column = weeks.find((w) => w.includes(active))?.indexOf(active) ?? 0;
    const monthStep = (n) => {
      const to = addMonths(month, n);
      const last = monthWeeks(to, weekStart).flat().filter(Boolean).at(-1);
      const same = `${to}${active.slice(7)}`;
      return same > last ? last : same;
    };
    const to = {
      ArrowLeft: () => addDays(active, -1),
      ArrowRight: () => addDays(active, 1),
      ArrowUp: () => addDays(active, -7),
      ArrowDown: () => addDays(active, 7),
      Home: () => addDays(active, -column),
      End: () => addDays(active, 6 - column),
      PageUp: () => monthStep(-1),
      PageDown: () => monthStep(1),
    }[event.key];
    if (!to) return;
    event.preventDefault();
    go(to());
  };
  const at = months.indexOf(month);
  const title = word(`${month}-01`, { month: "long", year: "numeric" });
  return (
    <div className="release-month">
      <div className="release-month-head">
        <p className="release-month-title" aria-live="polite">
          {title}
        </p>
        <Tip content="Previous month">
          <button type="button" className="release-month-step" aria-label="Previous month" disabled={at <= 0} onClick={() => onMonth(months[at - 1])}>
            <ChevronLeft size={18} aria-hidden="true" />
          </button>
        </Tip>
        <Tip content="Next month">
          <button type="button" className="release-month-step" aria-label="Next month" disabled={at >= months.length - 1} onClick={() => onMonth(months[at + 1])}>
            <ChevronRight size={18} aria-hidden="true" />
          </button>
        </Tip>
      </div>
      <table ref={gridRef} className="release-grid" role="grid" aria-label={`Releases in ${title}`} onKeyDown={onKeyDown}>
        <thead>
          <tr role="row">
            {Array.from({ length: 7 }, (_, i) => {
              // 4 January 2026 is a Sunday
              const day = addDays("2026-01-04", (i + weekStart) % 7);
              return (
                <th key={i} role="columnheader" scope="col" abbr={word(day, { weekday: "long" })}>
                  {word(day, { weekday: "short" })}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {weeks.map((week, w) => (
            <tr key={w} role="row">
              {week.map((day, i) => {
                if (!day) return <td key={i} role="gridcell" className="is-blank" />;
                const rows = days.get(day) ?? [];
                const label = [
                  day === today ? `Today, ${longDay(day)}` : longDay(day),
                  rows.length ? rows.map((r) => `${r.label}, ${STATE_WORDS[stateOf(r)]}`).join("; ") : "no releases",
                ].join(": ");
                return (
                  <td key={i} role="gridcell" aria-selected={day === picked}>
                    <button
                      type="button"
                      data-day={day}
                      className={["release-cell", rows.length ? "has-releases" : null, day === picked ? "is-picked" : null, day === today ? "is-today" : null].filter(Boolean).join(" ")}
                      tabIndex={day === active ? 0 : -1}
                      aria-label={label}
                      aria-current={day === today ? "date" : undefined}
                      onClick={() => {
                        setFocus(day);
                        onPick(day);
                      }}
                    >
                      <span className="release-cell-day">{Number(day.slice(8))}</span>
                      {rows.length > 0 && (
                        <span className="release-cell-marks">
                          {rows.slice(0, MARKS).map((r) => (
                            <Mark key={r.id} state={stateOf(r)} icon={iconOf(r)} />
                          ))}
                          {rows.length > MARKS && <span className="release-cell-more">+{rows.length - MARKS}</span>}
                        </span>
                      )}
                    </button>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <ul className="release-key" aria-label="Key">
        <li>
          <Mark state="held" />
          In the tracker
        </li>
        <li>
          <Mark state="next" />
          To come
        </li>
        <li>
          <Mark state="missing" />
          Out, not in the tracker yet
        </li>
      </ul>
    </div>
  );
}

const CALENDAR_VIEWS = [
  { value: "calendar", label: "Show as calendar", Icon: CalendarDays },
  { value: "list", label: "Show as list", Icon: List },
];

/**
 * The release dates: a month of days, each with its releases' icons, and
 * the chosen day's releases beside it, or the same as two plain lists
 * (coming next, latest updates). Opens on the next release day, or on the
 * day a link names (calendarLink.js). All worked out from the reader's
 * clock once the page is open, so nothing already out is shown as to come,
 * and the static page waits rather than guess a date.
 *
 * @param {Object} props
 * @param {string} [props.id] - Its id; the links go to CALENDAR_ID
 * @param {string} [props.title]
 * @param {boolean} [props.bare] - Inside another card: no card, title or "last checked" of its own
 * @param {Date} [props.now] - For tests
 */
export default function ReleaseCalendar({ id = CALENDAR_ID, title = "Release calendar", bare = false, now: fixedNow = null }) {
  const { code, views, zone, weekStart = 1, overviewRows = {} } = useCountry();
  const { releases, byHand, from, to, status } = useReleases();
  const manifest = useManifest();
  const [now, setNow] = useState(fixedNow);
  const [view, setView] = useState("calendar");
  const [pickedDay, setPicked] = useState(null);
  const [shownMonth, setMonth] = useState(null);
  useEffect(() => {
    if (fixedNow) return undefined;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the reader's clock, once the page is open
    setNow(new Date());
    // A page left open moves releases across as their hour passes
    const timer = setInterval(() => setNow(new Date()), 60 * 1000);
    return () => clearInterval(timer);
  }, [fixedNow]);
  // A link to one day (a card's "Next 13 Jan" tag): from the address, then as they are used
  useEffect(() => {
    if (id !== CALENDAR_ID) return undefined;
    const open = (anchor) => {
      const day = anchorDay(anchor);
      if (!day) return;
      setView("calendar");
      setPicked(day);
      setMonth(day.slice(0, 7));
    };
    open(window.location.hash);
    const onOpenView = (event) => open(event.detail?.anchor);
    window.addEventListener(OPEN_VIEW_EVENT, onOpenView);
    return () => window.removeEventListener(OPEN_VIEW_EVENT, onOpenView);
  }, [id]);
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
  const readingOf = (release) => headlineReading(release, rowsById, featured, code);
  const iconOf = (release) => views.find((v) => v.value === release.tabs?.[0])?.icon;

  let body = (
    <p className="release-empty">
      {status === "error" ? "Release dates could not be loaded. Try reloading the page." : status === "missing" || status === "off" ? "Release dates appear here once the calendar is published." : "Loading release dates…"}
    </p>
  );
  if (ready) {
    const next = comingNext({ releases, byHand, at });
    const latest = latestUpdates({ releases, at });
    const all = [...latest].reverse().concat(next);
    const days = new Map(byDay([...all].sort((a, b) => a.date.localeCompare(b.date))).map((d) => [d.date, d.rows]));
    const picked = pickedDay ?? next[0]?.date ?? at.day;
    // The months the calendar covers, from its first day to its last known date
    const dates = [from, to, at.day, ...days.keys()].filter(Boolean).sort();
    const months = [];
    for (let m = dates[0].slice(0, 7); m <= dates.at(-1).slice(0, 7); m = addMonths(m, 1)) months.push(m);
    const month = months.includes(shownMonth) ? shownMonth : months.includes(picked.slice(0, 7)) ? picked.slice(0, 7) : at.day.slice(0, 7);
    const pick = (day) => {
      setPicked(day);
      setMonth(day.slice(0, 7));
    };
    const first = next[0];
    const sameDay = next.filter((r) => r.date === first?.date).length - 1;
    const agenda = days.get(picked) ?? [];
    body = (
      <>
        {first && (
          <p className="release-next-up">
            <Timer size={16} aria-hidden="true" />
            <span>
              Next up:{" "}
              <button
                type="button"
                onClick={() => {
                  setView("calendar");
                  pick(first.date);
                }}
              >
                {first.label}
              </button>
              {sameDay > 0 && ` and ${sameDay} more`} <strong>{countdown(first.date, at.day)}</strong>
              {`, ${word(first.date, { weekday: "short", day: "numeric", month: "short" })}${first.time ? `, ${first.time} ${zone.label}` : ""}`}
            </span>
          </p>
        )}
        {view === "calendar" ? (
          <div className="release-calendar">
            <MonthGrid month={month} months={months} onMonth={setMonth} days={days} picked={picked} onPick={pick} today={at.day} weekStart={weekStart} iconOf={iconOf} />
            <section className="release-agenda" aria-label="The chosen day's releases" aria-live="polite">
              <h4>
                {word(picked, { weekday: "long", day: "numeric", month: "long" })} <span className="release-agenda-when">{countdown(picked, at.day)}</span>
              </h4>
              {agenda.length ? (
                <ul>
                  {agenda.map((release) => (
                    <Release key={release.id} release={release} views={views} zone={zone} reading={readingOf(release)} />
                  ))}
                </ul>
              ) : (
                <p className="release-empty">No releases on this day.</p>
              )}
            </section>
          </div>
        ) : (
          <div className="release-lists">
            <ReleaseList title="Coming next" icon="calendar" rows={next} empty="No more releases in the calendar." today={at.day} views={views} zone={zone} readingOf={() => null} />
            <ReleaseList title="Latest updates" icon="refresh" rows={latest} empty="No recent releases in the calendar." today={at.day} views={views} zone={zone} readingOf={readingOf} />
          </div>
        )}
      </>
    );
  }
  const toggle = <ViewToggle views={CALENDAR_VIEWS} value={view} onChange={setView} name="release dates" />;
  if (bare) {
    return (
      <div id={id} className="release-card is-bare" role="group" aria-label={title}>
        <div className="release-bare-toggle">{toggle}</div>
        {body}
      </div>
    );
  }
  return (
    <article id={id} className="release-card" aria-labelledby={`${id}-title`}>
      <header className="release-head">
        <h3 id={`${id}-title`}>
          <TitleIcon name="calendar" />
          <span className="title-text">{title}</span>
        </h3>
        {toggle}
      </header>
      {body}
      {checked && (
        <p className="release-checked">
          <RefreshCw size={14} aria-hidden="true" />
          Last checked {checked} {zone.label}
        </p>
      )}
    </article>
  );
}
