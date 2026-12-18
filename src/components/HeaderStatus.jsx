import { useEffect, useId, useRef, useState } from "react";
import { useCountry } from "../utils/country";
import { ArrowRight, ClockAlert, Download, Info, RefreshCw } from "lucide-react";
import { TabLink } from "../utils/methodLink";
import { CALENDAR_ID } from "./overview/calendarLink";
import { CHECK_EXPLAINER, formatCheck, isStale, newestData } from "../utils/updateStatus";

/**
 * The title band's status line: "Checked daily · 18 Dec 2026", the day the
 * tracker last checked its sources. The info button shows, on hover or a tap, a small panel
 * with the rest: how the checks run, the check's time and the newest data,
 * with a link to Overview's release calendar. A last check more than two
 * days old reads "Last checked 14 Dec 2026". The age is worked out after
 * the page opens (the page itself is built once), so the static HTML
 * always shows the plain line.
 *
 * @param {Object} props
 * @param {string|null} [props.checked] - manifest.checked (ISO time)
 * @param {{label: string, date?: string}|null} [props.latest] - manifest.latest_release
 * @param {Date} [props.now] - For tests: the time to compare with
 */
export function UpdateStatus({ checked = null, latest = null, now: fixedNow = null }) {
  const { zone } = useCountry();
  const [now, setNow] = useState(fixedNow);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the reader's clock, once the page is open
    if (!fixedNow) setNow(new Date());
  }, [fixedNow]);
  const day = formatCheck(checked, { time: false, zone });
  const stale = isStale(checked, now);
  const Icon = stale ? ClockAlert : RefreshCw;
  return (
    <div className={`band-status${stale ? " is-stale" : ""}`} data-status={stale ? "stale" : day ? "ok" : "none"}>
      <Icon className="band-control-icon" size={15} aria-hidden="true" />
      <span className="band-status-text">
        {stale ? (
          `Last checked ${day}`
        ) : (
          <>
            <span className="band-status-strong">Checked daily</span>
            {day && ` · ${day}`}
          </>
        )}
      </span>
      <StatusInfo when={formatCheck(checked, { zone })} zone={zone} newest={newestData(latest)} stale={stale} />
    </div>
  );
}

// How long the panel stays after the mouse leaves, to reach its link (ms)
const LEAVE_DELAY = 200;

/**
 * The info button and its panel (a button, not a tip: the panel holds a
 * link). A mouse opens it by hovering; a tap or a key press toggles it.
 */
function StatusInfo({ when, zone, newest, stale }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const rootRef = useRef(null);
  const buttonRef = useRef(null);
  const hovering = useRef(false);
  const leaveTimer = useRef(null);
  useEffect(() => () => clearTimeout(leaveTimer.current), []);
  useEffect(() => {
    if (!open) return undefined;
    const onDown = (event) => {
      if (!rootRef.current?.contains(event.target)) setOpen(false);
    };
    const onKey = (event) => {
      if (event.key !== "Escape") return;
      setOpen(false);
      buttonRef.current?.focus();
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);
  return (
    <span
      ref={rootRef}
      className="band-status-more"
      onPointerEnter={(event) => {
        if (event.pointerType !== "mouse") return;
        clearTimeout(leaveTimer.current);
        hovering.current = true;
        setOpen(true);
      }}
      onPointerLeave={(event) => {
        if (event.pointerType !== "mouse") return;
        hovering.current = false;
        leaveTimer.current = setTimeout(() => setOpen(false), LEAVE_DELAY);
      }}
      onBlur={(event) => {
        if (event.relatedTarget && !rootRef.current?.contains(event.relatedTarget)) setOpen(false);
      }}
    >
      <button
        ref={buttonRef}
        type="button"
        className="band-status-info"
        aria-label="How updates work"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={(event) => {
          // A mouse click on the panel that hovering opened keeps it open
          const mouse = hovering.current && event.detail > 0;
          setOpen((was) => mouse || !was);
        }}
      >
        <Info size={16} aria-hidden="true" />
      </button>
      {open && (
        <div id={id} className="band-status-panel" role="group" aria-label="How updates work">
          <p>{CHECK_EXPLAINER}</p>
          {stale && <p>The last check is more than two days old, so automatic updates may be paused.</p>}
          <dl>
            {when && (
              <div>
                <dt>Last check</dt>
                <dd>
                  {when} {zone.label}
                </dd>
              </div>
            )}
            {newest && (
              <div>
                <dt>Newest data</dt>
                <dd>{newest}</dd>
              </div>
            )}
          </dl>
          <TabLink tab="overview" anchor={CALENDAR_ID} className="band-status-link" onOpen={() => setOpen(false)}>
            Release calendar
            <ArrowRight size={14} aria-hidden="true" />
          </TabLink>
        </div>
      )}
    </span>
  );
}

// The two all-data files: [format, label, detail]
export const ALL_DATA_FORMATS = [
  ["excel", "Excel workbook", "Every series, one sheet each (.xlsx)"],
  ["csv", "CSV files", "Every series as CSV, zipped (.zip)"],
];

/**
 * The all-data downloads, as rows with a download icon (the overview
 * drawer and the Sources and methods tab). Each is a disabled row until its
 * file is published, then a download link.
 *
 * @param {Object} props
 * @param {{excel?: string|null, csv?: string|null}} [props.files] - Each file's address, once published
 */
export function AllDataLinks({ files = {} }) {
  return (
    <ul className="all-data-links">
      {ALL_DATA_FORMATS.map(([format, label, detail]) => {
        const href = files[format] ?? null;
        const body = (
          <>
            <Download className="all-data-icon" size={16} aria-hidden="true" />
            <span className="all-data-text">
              <span className="all-data-label">{label}</span>
              <span className="all-data-detail">{href ? detail : "Available once the data is published"}</span>
            </span>
          </>
        );
        return (
          <li key={format}>
            {href ? (
              <a className="all-data-link" href={href} download aria-label={`Download all data: ${label}`}>
                {body}
              </a>
            ) : (
              <span className="all-data-link is-disabled" aria-disabled="true">
                {body}
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}
