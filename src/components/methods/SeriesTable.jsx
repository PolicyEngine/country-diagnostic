import { Fragment, useMemo, useState } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronDown, ChevronRight, ExternalLink, Eye, FileBadge, Ruler, Timer } from "lucide-react";
import TitleIcon from "../TitleIcon";
import { VIEWS } from "../../utils/views";
import { useCountry } from "../../utils/country";
import { usSpelling } from "../../utils/values";
import { EXTERNAL } from "../../utils/sources";
import { CopyCode, FilterMenu, PHONE_QUERY, PublisherChip, SearchField, useMediaQuery } from "./MethodsParts";
import { SORTS, seriesView } from "./methodsData";

// The table's columns: [key, header, sort key or null]
const COLUMNS = [
  ["name", "Series", "name"],
  ["publisher", "Publisher", "publisher"],
  ["code", "Source code", null],
  ["frequency", "Frequency", null],
  ["through", "Data through", "through"],
  ["next", "Next release", "next"],
];

/** A series' name with what it measures under it, which tells two "Energy" rows apart. */
function SeriesName({ row }) {
  return (
    <span className="methods-series-name">
      <span className="row-name-text">{row.name}</span>
      {row.label !== row.name && <span className="methods-series-measure">{row.label}</span>}
    </span>
  );
}

/** A detail's small icon, before its label. */
function DetailIcon({ icon: Icon }) {
  return (
    <span className="methods-detail-icon" aria-hidden="true">
      <Icon size={13} strokeWidth={1.75} aria-hidden="true" focusable="false" />
    </span>
  );
}

/** The detail behind a row's chevron: unit, lag, shown as, licence, and the source as a button. */
function RowDetail({ row }) {
  const { code } = useCountry();
  return (
    <div className="methods-row-detail">
      <dl>
        <div>
          <dt>
            <DetailIcon icon={Ruler} />
            Unit
          </dt>
          <dd>{row.unit ?? "—"}</dd>
        </div>
        <div>
          <dt>
            <DetailIcon icon={Timer} />
            Typical lag
          </dt>
          <dd>{row.lag ?? "—"}</dd>
        </div>
        <div>
          <dt>
            <DetailIcon icon={Eye} />
            Shown as
          </dt>
          <dd>{row.shownAs ?? "—"}</dd>
        </div>
        <div>
          <dt>
            <DetailIcon icon={FileBadge} />
            {usSpelling("Licence", code)}
          </dt>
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
 * with the groups folded until a search or filter asks for rows; each row's lag, shown as, licence and source
 * behind its chevron. A card list on a phone.
 *
 * @param {Object} props
 * @param {Array<Object>} props.rows - methodsData.seriesRows
 * @param {Object} props.view - The search, menus and sort (methodsData.DEFAULT_VIEW)
 * @param {(view: Object) => void} props.onView
 */
export default function SeriesTable({ rows, view, onView }) {
  const phone = useMediaQuery(PHONE_QUERY);
  const { query, tab, publisher, sort } = view;
  const set = (patch) => onView({ ...view, ...patch });
  const [expanded, setExpanded] = useState(() => new Set());
  // The groups the reader turned the other way: open while browsing, shut while filtering
  const [turned, setTurned] = useState(() => new Set());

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
  const filtered = Boolean(query || tab !== "all" || publisher !== "all");
  const isOpen = (group) => filtered !== turned.has(group.tab);
  const change = (patch) => {
    setTurned(new Set());
    set(patch);
  };
  const groupToggle = (group) => (
    <button type="button" className="methods-group-toggle" aria-expanded={isOpen(group)} onClick={() => toggle(setTurned, group.tab)}>
      <TitleIcon name={VIEWS.find((v) => v.value === group.tab)?.icon ?? "dots"} size={16} className="methods-group-icon" />
      {group.label}
      <span className="methods-chip-count">{group.rows.length}</span>
      {isOpen(group) ? <ChevronDown size={16} aria-hidden="true" /> : <ChevronRight size={16} aria-hidden="true" />}
    </button>
  );

  if (!rows.length) return <p>The list of series appears here once the data job has written its files.</p>;

  return (
    <div className="methods-series">
      <div className="methods-toolbar">
        <SearchField label="Search series" placeholder="Search by name, ID or publisher" value={query} onChange={(q) => change({ query: q })} />
        <FilterMenu label="Topic" options={tabOptions} value={tab} onChange={(v) => change({ tab: v })} />
        <FilterMenu label="Publisher" options={publisherOptions} value={publisher} onChange={(v) => change({ publisher: v })} />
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
      <p className="methods-count" aria-live="polite">
        {shownCount === rows.length ? `${rows.length} series` : `${shownCount} of ${rows.length} series`}
        {filtered && (
          <button type="button" className="methods-clear" onClick={() => change({ query: "", tab: "all", publisher: "all" })}>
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
              <h4 className="methods-cards-group">{groupToggle(group)}</h4>
              {isOpen(group) && (
              <ul>
                {group.rows.map((row) => {
                  const open = expanded.has(row.id);
                  const detailId = `methods-card-${row.id}`;
                  return (
                    <li key={row.id} className="methods-series-card">
                      <SeriesName row={row} />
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
              )}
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
              return (
                <tbody key={group.tab}>
                  <tr className="data-table-group">
                    <th scope="colgroup" colSpan={COLUMNS.length}>
                      {groupToggle(group)}
                    </th>
                  </tr>
                  {isOpen(group) &&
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
                                <SeriesName row={row} />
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
