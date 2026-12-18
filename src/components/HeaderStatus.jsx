import { useEffect, useId, useRef, useState } from "react";
import { useCountry } from "../utils/country";
import { ArrowRight, ClockAlert, Download, Info, RefreshCw, RotateCw } from "lucide-react";
import { TabLink } from "../utils/methodLink";
import { CALENDAR_ID } from "./overview/calendarLink";
import { CHECK_EXPLAINER, POLL_MS, checkLine, isStale, newestLine, nextCheck, slotText } from "../utils/updateStatus";
import { useReleases } from "../utils/releases";
import { zonedNow } from "../utils/releaseLists";

/**
 * The title band's status line: how long ago the tracker last checked its
 * sources and the check's exact time, "Checked 2 hours ago · 18 Dec, 07:24
 * UK time" (ET for the US). The words keep up with the reader's clock,
 * minute by minute. The info button shows, on hover or a tap, a small
 * panel with the rest: how the checks run, the newest data, the next
 * scheduled check, with a link to Overview's release calendar. A last
 * check more than two days old reads "Last checked 14 Dec, 07:24 UK time".
 *
 * While the page is open it re-reads manifest.json every ten minutes (the
 * file is served with max-age=0); if the data has changed since the page
 * was built, a quiet "New data is available · Reload" shows instead of
 * figures changing under the reader. Nothing here starts a data update:
 * only the scheduled job does that.
 *
 * The page itself is built once, so the static HTML shows the time only.
 *
 * @param {Object} props
 * @param {string|null} [props.checked] - manifest.checked (ISO time)
 * @param {string|null} [props.updated] - manifest.updated (ISO time): the data's last change
 * @param {string|null} [props.version] - manifest.content_hash: the data's version
 * @param {{label: string, date?: string}|null} [props.latest] - manifest.latest_release
 * @param {Date} [props.now] - For tests: the time to compare with (no clock runs)
 */
export function UpdateStatus({ checked = null, updated = null, version = null, latest = null, now: fixedNow = null }) {
  const { zone, base, checks } = useCountry();
  const { releases = [] } = useReleases();
  const [now, setNow] = useState(fixedNow);
  useEffect(() => {
    if (fixedNow) return undefined;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the reader's clock, once the page is open
    setNow(new Date());
    const tick = setInterval(() => setNow(new Date()), 60 * 1000);
    return () => clearInterval(tick);
  }, [fixedNow]);
  const fresh = useNewData(base, version);
  const line = checkLine(checked, now, zone);
  const stale = isStale(checked, now);
  const at = now ? zonedNow(now, zone) : null;
  const next = at ? slotText(nextCheck(checks, releases, at), at.day) : null;
  const Icon = stale ? ClockAlert : RefreshCw;
  return (
    <div className={`band-status${stale ? " is-stale" : ""}`} data-status={stale ? "stale" : line ? "ok" : "none"}>
      <Icon className="band-control-icon" size={15} aria-hidden="true" />
      <span className="band-status-text">
        {line &&
          (stale ? (
            `Last checked ${line.stamp}`
          ) : (
            <>
              <span className="band-status-strong">Checked{line.ago ? ` ${line.ago}` : ""}</span>
              {line.ago ? <span className="band-status-stamp">{` · ${line.stamp}`}</span> : ` ${line.stamp}`}
            </>
          ))}
      </span>
      <StatusInfo when={line?.stamp ?? null} newest={newestLine(latest, updated, zone)} next={next ? `${next} ${zone.label}` : null} stale={stale} />
      {fresh && (
        <span className="band-new-data" role="status">
          <span className="band-new-data-text">New data is available</span>
          <button type="button" className="band-new-data-reload" aria-label="New data is available: reload the page" onClick={() => window.location.reload()}>
            <RotateCw size={13} aria-hidden="true" />
            Reload
          </button>
        </span>
      )}
    </div>
  );
}

/**
 * Whether the published data has moved on since the page was built: re-reads
 * manifest.json every POLL_MS (and when the tab comes back into view after
 * that long) and compares its content_hash with the page's. Stops once it
 * has seen new data.
 */
export function useNewData(base, version) {
  const [fresh, setFresh] = useState(false);
  useEffect(() => {
    if (!version || fresh) return undefined;
    let last = Date.now();
    let alive = true;
    const look = async () => {
      last = Date.now();
      try {
        const response = await fetch(`${base}/data/manifest.json`, { cache: "no-cache" });
        if (!response.ok) return;
        const manifest = await response.json();
        if (alive && manifest?.content_hash && manifest.content_hash !== version) setFresh(true);
      } catch {
        // Offline or a failed read: try again at the next turn
      }
    };
    const timer = setInterval(look, POLL_MS);
    const onShow = () => {
      if (document.visibilityState === "visible" && Date.now() - last >= POLL_MS) look();
    };
    document.addEventListener("visibilitychange", onShow);
    return () => {
      alive = false;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onShow);
    };
  }, [base, version, fresh]);
  return fresh;
}

// How long the panel stays after the mouse leaves, to reach its link (ms)
const LEAVE_DELAY = 200;

/**
 * The info button and its panel (a button, not a tip: the panel holds a
 * link). A mouse opens it by hovering; a tap or a key press toggles it.
 */
function StatusInfo({ when, newest, next, stale }) {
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
                <dd>{when}</dd>
              </div>
            )}
            {newest && (
              <div>
                <dt>Last new data</dt>
                <dd>{newest}</dd>
              </div>
            )}
            {next && (
              <div>
                <dt>Next check</dt>
                <dd>{next}</dd>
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
