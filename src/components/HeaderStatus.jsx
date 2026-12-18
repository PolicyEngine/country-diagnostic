import { useEffect, useState } from "react";
import { useCountry } from "../utils/country";
import { ClockAlert, Download, Info, RefreshCw } from "lucide-react";
import Tip from "./Tip";
import { CHECK_EXPLAINER, formatCheck, isStale, newestData } from "../utils/updateStatus";

/**
 * The title band's status line: how the tracker keeps itself up to date.
 * "Checked daily · last checked 14 Dec 2026, 13:59 · newest data: CPI,
 * 16 Dec 2026", with an info tip that says how the checks run. A last
 * check more than 36 hours old turns the line muted: "Last checked
 * 14 Dec 2026 — automatic updates may be paused". The age is worked out
 * after the page opens (the page itself is built once), so the static
 * HTML always shows the plain line.
 *
 * @param {Object} props
 * @param {string|null} [props.checked] - manifest.checked (ISO time)
 * @param {{label: string, date?: string}|null} [props.latest] - manifest.latest_release
 * @param {Date} [props.now] - For tests: the time to compare with
 */
export function UpdateStatus({ checked = null, latest = null, now: fixedNow = null }) {
  const { updateLine = null } = useCountry();
  const [now, setNow] = useState(fixedNow);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the reader's clock, once the page is open
    if (!fixedNow) setNow(new Date());
  }, [fixedNow]);
  const when = formatCheck(checked);
  // A country updated by hand from pinned sources (the US, for now): its
  // own line, with no daily check to go stale
  if (updateLine) {
    return (
      <div className="band-status" data-status={when ? "ok" : "none"}>
        <RefreshCw className="band-control-icon" size={15} aria-hidden="true" />
        <span className="band-status-text">
          <span className="band-status-strong">{updateLine}</span>
          {when && (
            <>
              <span className="band-dates-sep" aria-hidden="true"> · </span>
              <span className="band-status-part">built {formatCheck(checked, { time: false })}</span>
            </>
          )}
        </span>
      </div>
    );
  }
  const stale = isStale(checked, now);
  const newest = newestData(latest);
  if (stale) {
    return (
      <div className="band-status is-stale" data-status="stale">
        <ClockAlert className="band-control-icon" size={16} aria-hidden="true" />
        <span className="band-status-text">
          Last checked {formatCheck(checked, { time: false })} — automatic updates may be paused
        </span>
        <StatusTip />
      </div>
    );
  }
  return (
    <div className="band-status" data-status={when ? "ok" : "none"}>
      <RefreshCw className="band-control-icon" size={15} aria-hidden="true" />
      <span className="band-status-text">
        <span className="band-status-strong">Checked daily</span>
        {when && (
          <>
            <span className="band-dates-sep" aria-hidden="true"> · </span>
            <span className="band-status-part">last checked {when}</span>
          </>
        )}
        {newest && (
          <>
            <span className="band-dates-sep band-status-wide" aria-hidden="true"> · </span>
            <span className="band-status-part band-status-wide">newest data: {newest}</span>
          </>
        )}
      </span>
      <StatusTip />
    </div>
  );
}

function StatusTip() {
  return (
    <Tip content={CHECK_EXPLAINER}>
      <button type="button" className="band-status-info" aria-label={`How updates work: ${CHECK_EXPLAINER}`}>
        <Info size={16} aria-hidden="true" />
      </button>
    </Tip>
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
