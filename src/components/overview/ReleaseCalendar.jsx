import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowDown, ArrowUp, CalendarDays, Check, ChevronDown, ChevronLeft, ChevronRight, CircleCheck, Equal, Gavel, Hourglass, List, RefreshCw } from "lucide-react";
import Tip from "../Tip";
import ViewToggle from "../ViewToggle";
import TitleIcon from "../TitleIcon";
import { useDataFiles } from "../../hooks/useDataFile";
import { useManifest } from "../../hooks/useManifest";
import { useCountry } from "../../utils/country";
import { useWidth } from "../../utils/useWidth";
import { FILES, PARSE } from "../../utils/dataContract";
import { OPEN_VIEW_EVENT, TabLink } from "../../utils/methodLink";
import { useReleases } from "../../utils/releases";
import { SHOWN, addDays, addMonths, byDay, comingNext, countdown, dayName, daysUntil, headlineReading, latestUpdates, monthWeeks, zonedNow } from "../../utils/releaseLists";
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

/** A rate decision's outcome in a few words, for its chip: "Held at 4%", "Raised to 4.00–4.25%". */
export function outcomeShort(release) {
  const o = release?.outcome;
  if (!o || o.rate == null || !o.decision) return null;
  const verb = { raised: "Raised", cut: "Cut", lowered: "Cut", held: "Held" }[o.decision] ?? o.decision;
  return `${verb} ${verb === "Held" ? "at" : "to"} ${rateText(o.rate)}`;
}

/** A central bank's rate decision (Bank Rate, the FOMC): its own chip, with the outcome once known. */
export const isRateDecision = (release) => Boolean(release?.outcome) || /rate decision|FOMC|Monetary Policy Committee/i.test(release?.label ?? "");

/** One release: its name and any marks, its publisher and time, the tabs it feeds. */
function Release({ release, views, zone, reading = null, showState = false }) {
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
        {[release.time ? `${release.time} ${zone.label}` : null, release.publisher].filter(Boolean).join(" · ")}
        {showState && <span className={`release-state-tag is-${stateOf(release)}`}>{STATE_LABELS[stateOf(release)]}</span>}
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

const STATE_LABELS = { held: "In the tracker", missing: "Out, not in the tracker yet", next: "To come" };

/** A release's topic, for its chip's colour: its first tab, or "rate" for a rate decision. */
const topicOf = (release) => (isRateDecision(release) ? "rate" : release.tabs?.[0] ?? "other");

/**
 * One release as a small chip in a day: its topic's colour and icon (a
 * gavel for a rate decision, with the outcome once known), its short
 * name, and its state by style: solid with a tick (in the tracker),
 * outlined (to come), dashed with a dot (out, not in the tracker yet).
 */
function Chip({ release, icon }) {
  const state = stateOf(release);
  const rate = isRateDecision(release);
  const outcome = rate ? outcomeShort(release) : null;
  // A rate's outcome on two lines: "Raised to" over "4.00–4.25%", the rate never split
  // and short: "4–4.25%" for "4.00–4.25%"
  const split = outcome?.replace(/(\d)\.00(?!\d)/g, "$1").match(/^(\S+ (?:to|at)) (.+)$/);
  return (
    <span className={`release-chip is-${state} is-topic-${topicOf(release)}`} aria-hidden="true">
      {rate ? <Gavel size={11} className="release-chip-icon" /> : <TitleIcon name={icon ?? "calendar"} size={11} className="release-chip-icon" />}
      {split ? (
        <span className="release-chip-text is-outcome">
          {split[1]} <span className="release-chip-rate">{split[2]}</span>
        </span>
      ) : (
        <span className="release-chip-text">{outcome ?? release.label}</span>
      )}
      {state === "held" && <Check size={10} strokeWidth={3} className="release-chip-tick" />}
      {state === "missing" && <span className="release-chip-dot" />}
    </span>
  );
}

/** The key's sample of a state: a blank chip in that style. */
function Mark({ state }) {
  return (
    <span className={`release-chip is-${state} is-topic-key is-sample`} aria-hidden="true">
      {state === "held" && <Check size={10} strokeWidth={3} className="release-chip-tick" />}
      {state === "missing" && <span className="release-chip-dot" />}
    </span>
  );
}

// Chips in one day of the grid, before "+2 more"
const MARKS = 2;

/** A day's words for screen readers: the date, then each release and its state. */
const dayLabel = (day, rows, today) =>
  [day === today ? `Today, ${longDay(day)}` : longDay(day), rows.length ? rows.map((r) => `${r.label}, ${STATE_WORDS[stateOf(r)]}${outcomeShort(r) ? `, ${outcomeShort(r)}` : ""}`).join("; ") : "no releases"].join(": ");

/** Whether a day falls on a Saturday or Sunday. */
const isWeekend = (day) => [0, 6].includes(new Date(`${day}T12:00:00Z`).getUTCDay());

/** The month's head: its name, Today, and the previous and next months (only those the calendar file has dates in). */
function MonthHead({ month, months, onMonth, onToday, todayIn }) {
  const at = months.indexOf(month);
  const title = word(`${month}-01`, { month: "long", year: "numeric" });
  return (
    <div className="release-month-head">
      <p className="release-month-title" aria-live="polite">
        {title}
      </p>
      <button type="button" className="release-month-today" onClick={onToday} disabled={!todayIn}>
        Today
      </button>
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
  );
}

/**
 * The month as a grid of days (one tab stop: the arrow keys move by day and
 * week, Home and End to the week's ends, Page Up and Down by month; Enter
 * picks the day). Each day shows up to two releases as chips, then "+n
 * more"; today is ringed, weekends muted and past days faded. Hovering a
 * day shows its releases in the panel beside the grid.
 */
function MonthGrid({ month, months, onMonth, days, picked, onPick, onHover, today, weekStart, iconOf }) {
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
  const title = word(`${month}-01`, { month: "long", year: "numeric" });
  return (
    <table ref={gridRef} className="release-grid" role="grid" aria-label={`Releases in ${title}`} onKeyDown={onKeyDown} onMouseLeave={() => onHover(null)}>
      <thead>
        <tr role="row">
          {Array.from({ length: 7 }, (_, i) => {
            // 4 January 2026 is a Sunday
            const day = addDays("2026-01-04", (i + weekStart) % 7);
            return (
              <th key={i} role="columnheader" scope="col" abbr={word(day, { weekday: "long" })} className={isWeekend(day) ? "is-weekend" : undefined}>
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
              const classes = [
                "release-cell",
                rows.length ? "has-releases" : null,
                day === picked ? "is-picked" : null,
                day === today ? "is-today" : null,
                isWeekend(day) ? "is-weekend" : null,
                day < today ? "is-past" : null,
              ];
              return (
                <td key={i} role="gridcell" aria-selected={day === picked}>
                  <button
                    type="button"
                    data-day={day}
                    className={classes.filter(Boolean).join(" ")}
                    tabIndex={day === active ? 0 : -1}
                    aria-label={dayLabel(day, rows, today)}
                    aria-current={day === today ? "date" : undefined}
                    onMouseEnter={() => onHover(rows.length ? day : null)}
                    onClick={() => {
                      setFocus(day);
                      onPick(day);
                    }}
                  >
                    <span className="release-cell-day">{Number(day.slice(8))}</span>
                    {rows.length > 0 && (
                      <span className="release-cell-marks">
                        {rows.slice(0, MARKS).map((r) => (
                          <Chip key={r.id} release={r} icon={iconOf(r)} />
                        ))}
                        {rows.length > MARKS && <span className="release-cell-more">+{rows.length - MARKS} more</span>}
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
  );
}

/** The first day of the week a day falls in. */
const weekOf = (day, weekStart) => addDays(day, -((new Date(`${day}T12:00:00Z`).getUTCDay() - weekStart + 7) % 7));

/**
 * A phone's month: week by week, only the days with releases, each a row
 * of its chips (no grid to squeeze). A day picks as in the grid.
 */
function WeekList({ month, days, picked, onPick, today, weekStart, iconOf }) {
  const weeks = monthWeeks(month, weekStart)
    .map((week) => week.filter((day) => day && days.has(day)))
    .filter((week) => week.length);
  const title = word(`${month}-01`, { month: "long", year: "numeric" });
  if (!weeks.length) return <p className="release-empty">No releases in {title}.</p>;
  return (
    <ol className="release-weeks" aria-label={`Releases in ${title}, week by week`}>
      {weeks.map((week) => (
        <li key={week[0]} className="release-week">
          <p className="release-week-head">Week of {word(weekOf(week[0], weekStart), { day: "numeric", month: "short" })}</p>
          <ul>
            {week.map((day) => {
              const rows = days.get(day);
              const classes = ["release-week-day", day === picked ? "is-picked" : null, day === today ? "is-today" : null, day < today ? "is-past" : null];
              return (
                <li key={day}>
                  <button type="button" data-day={day} className={classes.filter(Boolean).join(" ")} aria-label={dayLabel(day, rows, today)} aria-pressed={day === picked} onClick={() => onPick(day)}>
                    <span className="release-week-date">
                      <strong>{word(day, { day: "numeric" })}</strong>
                      {word(day, { weekday: "short" })}
                    </span>
                    <span className="release-week-chips">
                      {rows.map((r) => (
                        <Chip key={r.id} release={r} icon={iconOf(r)} />
                      ))}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </li>
      ))}
    </ol>
  );
}

/**
 * The next three release days, as cards above the month: the weekday and
 * date large, how far off, and each release with its time, publisher and
 * topic. A card picks its day.
 */
function NextDays({ next, today, zone, views, onPick }) {
  const ahead = byDay(next).slice(0, 3);
  if (!ahead.length) return null;
  return (
    <ol className="release-next-days" aria-label="Next release days">
      {ahead.map((day) => {
        const soon = daysUntil(day.date, today) <= 1;
        return (
          <li key={day.date}>
            <button type="button" className="release-next-day" onClick={() => onPick(day.date)} aria-label={`${longDay(day.date)}, ${countdown(day.date, today)}: ${day.rows.map((r) => r.label).join(", ")}`}>
              <span className="release-next-date">
                <span className="release-next-weekday">{word(day.date, { weekday: "long" })}</span>
                <strong>{word(day.date, { day: "numeric", month: "short" })}</strong>
                <span className={`release-next-when${soon ? " is-soon" : ""}`}>{countdown(day.date, today)}</span>
              </span>
              <ul className="release-next-rows">
                {day.rows.slice(0, 3).map((r) => {
                  const view = views.find((v) => v.value === r.tabs?.[0]);
                  const rate = isRateDecision(r);
                  return (
                    <li key={r.id}>
                      <span className="release-next-time">{r.time ?? "—"}</span>
                      <span className="release-next-text">
                        <span className="release-next-name">{r.label}</span>
                        <span className="release-next-meta">
                          {r.publisher}
                          {(rate || view) && (
                            <span className={`release-next-topic is-topic-${topicOf(r)}`}>
                              {rate ? <Gavel size={12} className="release-next-topic-icon" aria-hidden="true" /> : <TitleIcon name={view.icon} size={12} className="release-next-topic-icon" />}
                              {rate ? outcomeShort(r) ?? "Rate decision" : view.label}
                            </span>
                          )}
                        </span>
                      </span>
                    </li>
                  );
                })}
                {day.rows.length > 3 && <li className="release-next-more">+{day.rows.length - 3} more</li>}
              </ul>
            </button>
          </li>
        );
      })}
    </ol>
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
  const [hoverDay, setHover] = useState(null);
  // A phone (the card under 520px wide): the month week by week, not a grid
  const plotRef = useRef(null);
  const phone = useWidth(plotRef, 1024) < 520;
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
    const shownDay = hoverDay ?? picked;
    const agenda = days.get(shownDay) ?? [];
    const toToday = () => pick(at.day);
    body = (
      <>
        {view === "calendar" && <NextDays next={next} today={at.day} zone={zone} views={views} onPick={pick} />}
        {view === "calendar" ? (
          <div className="release-calendar">
            <div className="release-month">
              <MonthHead month={month} months={months} onMonth={setMonth} onToday={toToday} todayIn={months.includes(at.day.slice(0, 7))} />
              {phone ? (
                <WeekList month={month} days={days} picked={picked} onPick={pick} today={at.day} weekStart={weekStart} iconOf={iconOf} />
              ) : (
                <MonthGrid month={month} months={months} onMonth={setMonth} days={days} picked={picked} onPick={pick} onHover={setHover} today={at.day} weekStart={weekStart} iconOf={iconOf} />
              )}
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
                <li>
                  <span className="release-chip is-next is-topic-rate is-sample" aria-hidden="true">
                    <Gavel size={11} />
                  </span>
                  Rate decision
                </li>
              </ul>
            </div>
            <section className="release-agenda" aria-label="The chosen day's releases" aria-live="polite">
              <h4>
                {word(shownDay, { weekday: "long", day: "numeric", month: "long" })} <span className="release-agenda-when">{countdown(shownDay, at.day)}</span>
              </h4>
              {agenda.length ? (
                <ul>
                  {agenda.map((release) => (
                    <Release key={release.id} release={release} views={views} zone={zone} reading={readingOf(release)} showState />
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
      <div id={id} ref={plotRef} className="release-card is-bare" role="group" aria-label={title}>
        <div className="release-bare-toggle">{toggle}</div>
        {body}
      </div>
    );
  }
  return (
    <article id={id} ref={plotRef} className="release-card" aria-labelledby={`${id}-title`}>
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
