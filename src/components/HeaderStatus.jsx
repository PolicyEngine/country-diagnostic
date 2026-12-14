import { CalendarDays, Download } from "lucide-react";

/**
 * The title band's right side: when the figures were last updated and the
 * latest period they cover (from public/data/manifest.json at build), then
 * the all-data downloads. Placeholders until the data job publishes its
 * manifest: the dates read "—" and the buttons are disabled.
 *
 * @param {Object} props
 * @param {string|null} [props.updated] - When the data was last refreshed
 * @param {string|null} [props.dataThrough] - The latest period covered
 * @param {boolean} [props.showThrough] - False on a tab with no period of
 *   its own (Households, Sources and methods)
 */
export function BandDates({ updated = null, dataThrough = null, showThrough = true }) {
  return (
    <div className="band-dates-text">
      <CalendarDays className="band-control-icon" size={16} strokeWidth={2} aria-hidden="true" />
      <span className="band-control-text">
        <span className="band-control-label">Updated</span>
        <span className="band-control-value" data-band-date="updated">{updated ?? "—"}</span>
      </span>
      {showThrough && (
        <>
          <span className="band-dates-sep" aria-hidden="true">·</span>
          <span className="band-control-text">
            <span className="band-control-label">Data through</span>
            <span className="band-control-value" data-band-date="through">{dataThrough ?? "—"}</span>
          </span>
        </>
      )}
    </div>
  );
}

// The two all-data files, in the band's order: [format, short label]
const FORMATS = [
  ["excel", "Excel"],
  ["csv", "CSV"],
];

/**
 * "All data (Excel)" and "All data (CSV)": every series in one file. Each
 * is a disabled button until its file is published, then a download link.
 * On a phone the band shows only the format ("Excel", "CSV").
 *
 * @param {Object} props
 * @param {{excel?: string|null, csv?: string|null}} [props.files] - Each
 *   file's address, once published
 */
export function AllDataButtons({ files = {} }) {
  return FORMATS.map(([format, short]) => {
    const href = files[format] ?? null;
    const name = `All data (${short})`;
    const content = (
      <>
        <Download className="band-control-icon" size={16} strokeWidth={2} aria-hidden="true" />
        <span className="band-control-value">
          <span className="band-long">{name}</span>
          <span className="band-short" aria-hidden="true">{short}</span>
        </span>
      </>
    );
    return href ? (
      <a key={format} className="band-control band-download-button" href={href} download aria-label={name}>
        {content}
      </a>
    ) : (
      <button
        key={format}
        type="button"
        className="band-control band-download-button"
        disabled
        aria-label={name}
        title="Available once the first data is published"
      >
        {content}
      </button>
    );
  });
}
