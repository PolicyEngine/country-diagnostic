import { Fragment, useMemo, useState } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronDown, ChevronRight, ExternalLink } from "lucide-react";
import InfoTip from "../InfoTip";
import { EXTERNAL } from "../../utils/sources";
import { CopyCode, FilterChips, PHONE_QUERY, PublisherChip, SearchField, useMediaQuery } from "./MethodsParts";
import { SORTS, seriesView } from "./methodsData";

// The table's columns: [key, header, sort key or null]
const COLUMNS = [
  ["name", "Series", "name"],
  ["publisher", "Publisher", "publisher"],
  ["code", "ID", null],
  ["frequency", "Frequency", null],
  ["through", "Data through", "through"],
  ["next", "Next release", "next"],
];

const tipRows = (row) => [
  ["Definition", row.label],
  ["Unit", row.unit],
  ["Source", [row.publisher, row.code].filter(Boolean).join(", ")],
  ["Shown as", row.shownAs],
  ["Typical lag", row.lag],
];

/** The detail behind a row's chevron: lag, shown as, licence, and the source as a button. */
function RowDetail({ row }) {
  return (
    <div className="methods-row-detail">
      <dl>
        <div>
          <dt>Typical lag</dt>
          <dd>{row.lag ?? "—"}</dd>
        </div>
        <div>
          <dt>Shown as</dt>
          <dd>{row.shownAs ?? "—"}</dd>
        </div>
        <div>
          <dt>Licence</dt>
          <dd>{row.licenceText ?? "—"}</dd>
        </div>
      </dl>
      {row.link && (
        <a className="methods-source-button" href={String(row.link)} {...EXTERNAL} aria-label={`Open source for ${row.name} (opens in a new tab)`}>
          Open source
          <ExternalLink size={13} aria-hidden="true" />
        </a>
      )}
    </div>
  );
}

function SortHeader({ label, sortKey, sort, onSort }) {
  const active = sort.by === sortKey;
  const Icon = active ? (sort.dir === 1 ? ArrowUp : ArrowDown) : ArrowUpDown;
  return (
    <button type="button" className={`methods-sort${active ? " is-active" : ""}`} onClick={() => onSort(sortKey)}>
      {label}
      <Icon size={12} aria-hidden="true" />
    </button>
  );
}

/**
 * Every series: search, filter by tab and publisher, sort, grouped by tab
 * with collapsible groups; each row's lag, shown as, licence and source
 * behind its chevron. A card list on a phone.
 *
 * @param {Object} props
 * @param {Array<Object>} props.rows - methodsData.seriesRows
 * @param {Object} props.view - The search, chips and sort (methodsData.DEFAULT_VIEW)
 * @param {(view: Object) => void} props.onView
 */
export default function SeriesTable({ rows, view, onView }) {
  const phone = useMediaQuery(PHONE_QUERY);
  const { query, tab, publisher, sort } = view;
  const set = (patch) => onView({ ...view, ...patch });
  const [expanded, setExpanded] = useState(() => new Set());
  const [collapsed, setCollapsed] = useState(() => new Set());

  const { tabOptions, publisherOptions, groups, rows: shown } = useMemo(() => seriesView(rows, view), [rows, view]);
  const shownCount = shown.length;

  const onSort = (by) => set({ sort: { by, dir: sort.by === by ? -sort.dir : 1 } });
  const toggle = (setter, key) =>
    setter((was) => {
      const next = new Set(was);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  const filtered = query || tab !== "all" || publisher !== "all";

  if (!rows.length) return <p>The list of series appears here once the data job has written its files.</p>;

  return (
    <div className="methods-series">
      <div className="methods-toolbar">
        <SearchField label="Search series" placeholder="Search by name, ID or publisher" value={query} onChange={(q) => set({ query: q })} />
        {phone && (
          <label className="methods-sort-select">
            <span>Sort by</span>
            <select value={sort.by} onChange={(event) => set({ sort: { by: event.target.value, dir: 1 } })}>
              {Object.entries(SORTS).map(([key, { label }]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      <FilterChips label="Topic" options={tabOptions} value={tab} onChange={(v) => set({ tab: v })} />
      <FilterChips label="Publisher" options={publisherOptions} value={publisher} onChange={(v) => set({ publisher: v })} />
      <p className="methods-count" aria-live="polite">
        {shownCount === rows.length ? `${rows.length} series` : `${shownCount} of ${rows.length} series`}
        {filtered && (
          <button type="button" className="methods-clear" onClick={() => set({ query: "", tab: "all", publisher: "all" })}>
            Clear filters
          </button>
        )}
      </p>
      {shownCount === 0 ? (
        <p className="methods-empty">No series match. Try another word or clear the filters.</p>
      ) : phone ? (
        <div className="methods-series-cards">
          {groups.map((group) => (
            <section key={group.tab} aria-label={`${group.label}, ${group.rows.length} series`}>
              <h4 className="methods-cards-group">
                {group.label} <span className="methods-chip-count">{group.rows.length}</span>
              </h4>
              <ul>
                {group.rows.map((row) => {
                  const open = expanded.has(row.id);
                  const detailId = `methods-card-${row.id}`;
                  return (
                    <li key={row.id} className="methods-series-card">
                      <div className="row-name">
                        <span className="row-name-text">{row.name}</span>
                        <InfoTip label={row.label} content={tipRows(row)} />
                      </div>
                      <div className="methods-series-card-meta">
                        <PublisherChip publisher={row.publisher} short={row.publisherShort} />
                        <CopyCode code={row.code} />
                      </div>
                      <p className="methods-series-card-dates">
                        {[row.frequency, row.throughText && `Data through ${row.throughText}`, row.nextText && `Next ${row.nextText}`]
                          .filter(Boolean)
                          .join(" · ")}
                      </p>
                      <button
                        type="button"
                        className="methods-expand methods-expand-text"
                        aria-expanded={open}
                        aria-controls={detailId}
                        onClick={() => toggle(setExpanded, row.id)}
                      >
                        {open ? <ChevronDown size={14} aria-hidden="true" /> : <ChevronRight size={14} aria-hidden="true" />}
                        Details
                      </button>
                      {open && (
                        <div id={detailId}>
                          <RowDetail row={row} />
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      ) : (
        <div className="methods-table-wrap">
          <table className="data-table methods-table">
            <caption className="policy-sr-only">Every series on the dashboard, with its source</caption>
            <thead>
              <tr>
                {COLUMNS.map(([key, header, sortKey]) => (
                  <th
                    key={key}
                    scope="col"
                    className={key === "name" ? undefined : "is-text"}
                    aria-sort={sortKey ? (sort.by === sortKey ? (sort.dir === 1 ? "ascending" : "descending") : "none") : undefined}
                  >
                    {sortKey ? <SortHeader label={header} sortKey={sortKey} sort={sort} onSort={onSort} /> : header}
                  </th>
                ))}
              </tr>
            </thead>
            {groups.map((group) => {
              const shut = collapsed.has(group.tab);
              return (
                <tbody key={group.tab}>
                  <tr className="data-table-group">
                    <th scope="colgroup" colSpan={COLUMNS.length}>
                      <button type="button" className="methods-group-toggle" aria-expanded={!shut} onClick={() => toggle(setCollapsed, group.tab)}>
                        {shut ? <ChevronRight size={14} aria-hidden="true" /> : <ChevronDown size={14} aria-hidden="true" />}
                        {group.label}
                        <span className="methods-chip-count">{group.rows.length}</span>
                      </button>
                    </th>
                  </tr>
                  {!shut &&
                    group.rows.map((row) => {
                      const open = expanded.has(row.id);
                      const detailId = `methods-row-${row.id}`;
                      return (
                        <Fragment key={row.id}>
                          <tr className={open ? "is-open" : undefined}>
                            <th scope="row">
                              <div className="row-name">
                                <button
                                  type="button"
                                  className="methods-expand"
                                  aria-expanded={open}
                                  aria-controls={detailId}
                                  aria-label={`Details for ${row.name}`}
                                  onClick={() => toggle(setExpanded, row.id)}
                                >
                                  {open ? <ChevronDown size={14} aria-hidden="true" /> : <ChevronRight size={14} aria-hidden="true" />}
                                </button>
                                <span className="row-name-text" title={row.name}>
                                  {row.name}
                                </span>
                                <InfoTip label={row.label} content={tipRows(row)} />
                              </div>
                            </th>
                            <td className="is-text">
                              <PublisherChip publisher={row.publisher} short={row.publisherShort} />
                            </td>
                            <td className="is-text">
                              <CopyCode code={row.code} />
                            </td>
                            <td className="is-text">{row.frequency ?? "—"}</td>
                            <td className="is-text">{row.throughText ?? "—"}</td>
                            <td className="is-text">{row.nextText ?? "—"}</td>
                          </tr>
                          {open && (
                            <tr id={detailId} className="methods-detail-row">
                              <td colSpan={COLUMNS.length} className="is-text">
                                <RowDetail row={row} />
                              </td>
                            </tr>
                          )}
                        </Fragment>
                      );
                    })}
                </tbody>
              );
            })}
          </table>
        </div>
      )}
    </div>
  );
}
