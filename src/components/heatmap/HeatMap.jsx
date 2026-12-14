import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import ChartCard from "../ChartCard";
import ControlBar, { Segmented } from "../ControlBar";
import CardState from "../cards/CardState";
import CardFoot from "../cards/CardFoot";
import SeriesHistoryDialog from "../cards/SeriesHistoryDialog";
import useDataFile from "../../hooks/useDataFile";
import { useManifest } from "../../hooks/useManifest";
import { staleSource, staleText } from "../../utils/headline";
import { FILES, PARSE } from "../../utils/dataContract";
import { buildChartCsv } from "../../utils/chartCsv";
import { columnOf, formatDate, formatPeriod, observationLabel, periodKind } from "../../utils/periods";
import { formatValue, unitOf } from "../../utils/values";
import { DEVIATION_STEPS, baselineLabel, describeZ, deviationStyle, formatZ, legendSentence } from "../../utils/deviation";
import "./HeatMap.css";

// The fewest baseline observations a row needs to be coloured (PLAN.md section 5)
const MIN_BASELINE = { month: 24, quarter: 8 };

// Fixed columns before the months: measure, latest, average
const FIXED = 3;

/** Flag codes the pipeline may write, in words; anything else is printed as given. */
const FLAG_TEXT = {
  no_baseline: "No pre-2020 baseline",
  lfs_quality: "Labour Force Survey: low response",
  provisional: "Provisional",
};

/**
 * Whether a row is coloured: it has a baseline with a positive SD and at
 * least 24 monthly or 8 quarterly observations in it (PLAN.md section 5).
 * A row without is printed, uncoloured, with "No pre-2020 baseline".
 */
export function rowHasBaseline(row) {
  if (row.coloured === false) return false;
  const b = row.baseline;
  if (!b || !Number.isFinite(Number(b.sd)) || Number(b.sd) <= 0 || b.insufficient) return false;
  if ((row.flags ?? []).some((f) => (typeof f === "string" ? f : f?.code) === "no_baseline")) return false;
  const kind = periodKind(row.latest?.period ?? row.cells?.[0]?.period);
  const min = MIN_BASELINE[kind] ?? MIN_BASELINE.month;
  return b.n == null || Number(b.n) >= min;
}

/**
 * A row's flags as text: "Not updated since …" first for a stale series,
 * then the short-baseline flag (naming its real window) and the rest.
 */
export function rowFlags(row, baseline, manifest = null) {
  const flags = [];
  const stale = staleText(staleSource(row.series, manifest, row));
  if (stale) flags.push(stale);
  const given = (row.flags ?? []).map((f) => (typeof f === "string" ? f : f?.text ?? ""));
  if (row.baseline?.short && rowHasBaseline(row) && !given.some((f) => /^short baseline/i.test(f))) {
    const window = { start: row.baseline.start ?? baseline.start, end: row.baseline.end ?? baseline.end };
    flags.push(`Short baseline: ${baselineLabel(window)}`);
  }
  if (!rowHasBaseline(row)) flags.push(FLAG_TEXT.no_baseline);
  for (const flag of row.flags ?? []) {
    const code = typeof flag === "string" ? flag : flag?.code;
    const text = typeof flag === "string" ? FLAG_TEXT[flag] ?? flag : flag?.text ?? FLAG_TEXT[code] ?? code;
    if (code === "no_baseline" || code === "short_baseline" || !text) continue;
    if (!flags.includes(text)) flags.push(text);
  }
  return flags;
}

// A flag longer than this is a note under the grid, not a line in the row
const NOTE_LENGTH = 40;

/** A row's flags split: short ones print under its name, long ones as notes. */
export function splitFlags(row, baseline, manifest = null) {
  const all = rowFlags(row, baseline, manifest);
  return { inline: all.filter((f) => f.length <= NOTE_LENGTH), notes: all.filter((f) => f.length > NOTE_LENGTH) };
}

/**
 * The heat map against another baseline window ("2015-19"): each row takes
 * that window's mean, SD and colouring from its `baselines`, and every z is
 * recomputed from them. The file's own window keeps the file's z values.
 */
export function withWindow(data, win) {
  if (!data || !win || win === baselineLabel(data.baseline) || !data.baselineWindows?.[win]) return data;
  const z = (value, b) => (value == null || !b || !(Number(b.sd) > 0) ? null : (value - Number(b.mean)) / Number(b.sd));
  return {
    ...data,
    baseline: { ...data.baseline, ...data.baselineWindows[win] },
    groups: data.groups.map((g) => ({
      ...g,
      rows: g.rows.map((row) => {
        const b = row.baselines?.[win];
        if (!b) return { ...row, coloured: false };
        return {
          ...row,
          baseline: b,
          coloured: b.coloured !== false,
          latest: row.latest ? { ...row.latest, z: z(row.latest.value, b) } : null,
          cells: row.cells.map((c) => ({ ...c, z: z(c.value, b) })),
        };
      }),
    })),
  };
}

/** The rows in display order: by group (the file's order) or by the latest |z|, largest first. */
export function orderRows(groups, sort) {
  const rows = groups.flatMap((g) => g.rows.map((row) => ({ row, group: g })));
  if (sort !== "distance") return rows;
  const size = ({ row }) => (rowHasBaseline(row) && row.latest?.z != null ? Math.abs(row.latest.z) : -1);
  return [...rows].sort((a, b) => size(b) - size(a));
}

/** A row's cells by month column. */
function cellsByColumn(row) {
  const map = new Map();
  for (const cell of row.cells ?? []) {
    const column = cell.column ?? columnOf(cell, row.period_convention);
    if (column) map.set(column, cell);
  }
  return map;
}

/**
 * The month columns to show: the file's, less any at the end with no value
 * in any row (a month nothing has reached yet), then the last `count`.
 */
export function shownColumns(data, count = 12) {
  if (!data?.columns) return [];
  const filled = new Set();
  for (const group of data.groups ?? []) {
    for (const row of group.rows ?? []) {
      for (const [column, cell] of cellsByColumn(row)) if (cell?.value != null) filled.add(column);
    }
  }
  let end = data.columns.length;
  while (end > 0 && !filled.has(data.columns[end - 1])) end -= 1;
  return data.columns.slice(0, end).slice(-count);
}

/** The headline: how many rows sit 1.5 SD or more from their average, each way. */
export function heatmapHeadline(groups, baseline) {
  const rows = groups.flatMap((g) => g.rows).filter((r) => rowHasBaseline(r) && r.latest?.z != null);
  if (!rows.length) return null;
  const above = rows.filter((r) => r.latest.z >= 1.5).length;
  const below = rows.filter((r) => r.latest.z <= -1.5).length;
  const label = baselineLabel(baseline);
  const n = (k) => `${k} ${k === 1 ? "sits" : "sit"}`;
  return `Of the ${rows.length} measures compared with their ${label} average, ${n(above)} 1.5 SD or more above it and ${n(below)} 1.5 SD or more below it at their latest reading.`;
}

/** The legend: seven labelled swatches between the two ends, and the sentence (PLAN.md section 11). */
export function HeatMapLegend({ baseline }) {
  const label = baselineLabel(baseline);
  return (
    <div className="heatmap-legend">
      <ul className="heatmap-legend-steps" aria-hidden="true">
        {DEVIATION_STEPS.map((step) => (
          <li key={step.key}>
            <span className="heatmap-legend-swatch" style={{ background: step.backgroundVar }} />
            <span className="heatmap-legend-label">{step.label}</span>
          </li>
        ))}
      </ul>
      <div className="heatmap-legend-ends" aria-hidden="true">
        <span>Below the {label} average</span>
        <span>Above the {label} average</span>
      </div>
      <p className="heatmap-legend-sentence">{legendSentence(baseline)}</p>
    </div>
  );
}

/**
 * The heat map's advanced options: the other baseline windows the pipeline
 * computed (2015-19, 2010-19), and "Reset to baseline", which goes back to
 * the dashboard's 2016-19 default with shading on. The button is live
 * whenever either differs from the default.
 */
function AdvancedBaseline({ windows, value, defaultValue, onChange, isDefault, onReset }) {
  return (
    <div className="heatmap-advanced">
      <Segmented
        group={{
          label: "Baseline",
          value,
          onChange,
          options: windows.map((w) => ({
            value: w,
            label: w,
            description: w === defaultValue ? "The dashboard's default: the four years before the pandemic" : `Each value against its ${w} average`,
          })),
        }}
      />
      <button type="button" className="heatmap-advanced-reset" onClick={onReset} disabled={isDefault}>
        Reset to baseline ({defaultValue})
      </button>
    </div>
  );
}

/**
 * A topic tab's heat map (PLAN.md section 5), as on EconHeatmap: one row
 * per measure in its group, with its latest value and period, its 2016-19
 * average and its last 12 months, each cell shaded by its distance from
 * the average in standard deviations (teal below, grey-purple above;
 * never good or bad). Every cell prints its value. A grid: the arrow keys,
 * Home and End move between cells; Enter or a click opens the measure's
 * history. Hovering or focusing a cell puts its details in the line under
 * the grid.
 *
 * @param {Object} props
 * @param {string} props.tab - The heat map file's tab (heatmap/<tab>.json)
 * @param {string} props.label - The tab's name, for the grid's name
 */
export default function HeatMap({ tab, label }) {
  const file = useDataFile(FILES.heatmap(tab), PARSE.heatmap);
  const manifest = useManifest();
  const [sort, setSort] = useState("category");
  const [shading, setShading] = useState("on");
  const [show, setShow] = useState("values");
  const [win, setWin] = useState(null);
  const [active, setActive] = useState({ r: 0, c: 0 });
  const [hover, setHover] = useState(null);
  // Whether a cell has had focus, so the detail line follows it
  const [focused, setFocused] = useState(false);
  const [opened, setOpened] = useState(null);
  const cellRefs = useRef(new Map());
  const data = useMemo(() => withWindow(file.rows, win), [file.rows, win]);

  const ordered = useMemo(() => (data ? orderRows(data.groups, sort) : []), [data, sort]);
  const columns = useMemo(() => shownColumns(data), [data]);
  // When the grid is wider than its box, open on the newest months: the
  // measure column stays put and the scroll starts at the right
  const scrollRef = useRef(null);
  useLayoutEffect(() => {
    const box = scrollRef.current;
    if (box && box.scrollWidth > box.clientWidth) box.scrollLeft = box.scrollWidth;
  }, [columns, file.status]);
  const width = FIXED + columns.length;

  // A key press moves focus to the new active cell once it has rendered
  const wantFocus = useRef(false);
  const focusCell = useCallback((r, c) => {
    wantFocus.current = true;
    setActive({ r, c });
  }, []);
  useEffect(() => {
    if (!wantFocus.current) return;
    wantFocus.current = false;
    cellRefs.current.get(`${active.r}:${active.c}`)?.focus();
  }, [active]);

  if (file.status !== "ready" || !data || !ordered.length) {
    return (
      <CardState
        title="Heat map"
        icon="layers"
        status={file.status === "ready" ? "missing" : file.status}
        line={`How far each measure sits from its ${baselineLabel(data?.baseline)} average.`}
      />
    );
  }

  const baseline = data.baseline;
  const bLabel = baselineLabel(baseline);
  const coloured = shading === "on";

  const onKeyDown = (event) => {
    const { r, c } = active;
    const last = ordered.length - 1;
    let next = null;
    switch (event.key) {
      case "ArrowRight":
        next = { r, c: Math.min(width - 1, c + 1) };
        break;
      case "ArrowLeft":
        next = { r, c: Math.max(0, c - 1) };
        break;
      case "ArrowDown":
        next = { r: Math.min(last, r + 1), c };
        break;
      case "ArrowUp":
        next = { r: Math.max(0, r - 1), c };
        break;
      case "Home":
        next = event.ctrlKey ? { r: 0, c: 0 } : { r, c: 0 };
        break;
      case "End":
        next = event.ctrlKey ? { r: last, c: width - 1 } : { r, c: width - 1 };
        break;
      case "Enter":
      case " ":
        event.preventDefault();
        setOpened(ordered[r].row);
        return;
      default:
        return;
    }
    event.preventDefault();
    focusCell(next.r, next.c);
  };

  // Each cell's text, label and style, by row and column index
  const describe = (row, c) => {
    const unit = row.unit;
    const decimals = row.decimals;
    const has = rowHasBaseline(row);
    // The grid shows a count in the unit its label names, "Vacancies
    // (thousands)": 690, not 690,000, which also keeps the months narrow.
    // Labels, tooltips and screen readers keep the full figure
    const inGrid = (v) =>
      unitOf(unit) === "thousands" && /thousands/i.test(row.label)
        ? formatValue(v, "", { decimals: decimals ?? 0 })
        : formatValue(v, unit, { decimals });
    if (c === 0) return { text: row.label, aria: `${row.label}. Press Enter for its history.` };
    if (c === 2) {
      const mean = row.baseline?.mean;
      return {
        text: has ? inGrid(mean) : "—",
        aria: has ? `${row.label}, ${bLabel} average: ${formatValue(mean, unit, { decimals })}` : `${row.label}: no ${bLabel} average`,
        detail: has
          ? `${row.label}: ${bLabel} average ${formatValue(mean, unit, { decimals })}, standard deviation ${formatValue(row.baseline.sd, unit === "percent" ? "pp" : unit, { decimals: 2 })}${row.baseline.n ? ` (${row.baseline.n} observations)` : ""}`
          : `${row.label}: too few observations before 2020 to compare`,
      };
    }
    const cell = c === 1 ? row.latest : cellsByColumn(row).get(columns[c - FIXED]);
    if (!cell || cell.value == null) {
      const when = c === 1 ? "latest" : formatPeriod(columns[c - FIXED]);
      return { text: "—", aria: `${row.label}, ${when}: no value published`, detail: `${row.label}, ${when}: no value published` };
    }
    const period = observationLabel(cell);
    const value = formatValue(cell.value, unit, { decimals });
    const z = has ? cell.z : null;
    const distance = has ? describeZ(z, baseline) : `not compared: no pre-2020 baseline`;
    const style = has && coloured ? deviationStyle(z) : null;
    const release = row.release?.last_release ?? cell.released ?? null;
    return {
      text: show === "sd" && has ? formatZ(z) : inGrid(cell.value),
      sub: c === 1 ? observationLabel(cell, { short: true }) : null,
      aria: `${row.label}, ${period}: ${value}, ${distance}`,
      detail: [
        `${row.label}, ${period}: ${value}`,
        distance,
        has ? `${bLabel} average ${formatValue(row.baseline.mean, unit, { decimals })}, SD ${formatValue(row.baseline.sd, unit === "percent" ? "pp" : unit, { decimals: 2 })}` : null,
        row.transform && row.transform !== "level" ? `Scored on: ${row.transform.replace(/_/g, " ")}` : null,
        release ? `Released ${formatDate(release)}` : null,
      ]
        .filter(Boolean)
        .join(" · "),
      style,
    };
  };

  const csv = () => {
    const cols = [
      { key: "group", label: "Group" },
      { key: "measure", label: "Measure" },
      { key: "latest_period", label: "Latest period" },
      { key: "latest", label: "Latest value", decimals: 4 },
      { key: "latest_z", label: "Latest SD from average", decimals: 2 },
      { key: "mean", label: `${bLabel} average`, decimals: 4 },
      { key: "sd", label: `${bLabel} SD`, decimals: 4 },
      ...columns.flatMap((col) => [
        { key: `v_${col}`, label: col, decimals: 4 },
        { key: `z_${col}`, label: `${col} SD from average`, decimals: 2 },
      ]),
      { key: "flags", label: "Flags" },
    ];
    const rows = ordered.map(({ row, group }) => {
      const byCol = cellsByColumn(row);
      const has = rowHasBaseline(row);
      return {
        group: group.label,
        measure: row.label,
        latest_period: row.latest?.period ?? "",
        latest: row.latest?.value,
        latest_z: has ? row.latest?.z : null,
        mean: has ? row.baseline?.mean : null,
        sd: has ? row.baseline?.sd : null,
        ...Object.fromEntries(columns.flatMap((col) => [[`v_${col}`, byCol.get(col)?.value], [`z_${col}`, has ? byCol.get(col)?.z : null]])),
        flags: rowFlags(row, baseline, manifest).join("; "),
      };
    });
    return buildChartCsv({ title: `Heat map: ${label}`, units: "Each measure's own unit; SD = standard deviations from the average", columns: cols, rows, notes: [legendSentence(baseline)] });
  };

  const detailCell = hover ?? (focused ? active : null);
  const detail = detailCell && ordered[detailCell.r] ? describe(ordered[detailCell.r].row, detailCell.c).detail : null;
  // The baseline windows the file offers, the file's own first
  const fileLabel = baselineLabel(file.rows.baseline);
  const windows = [fileLabel, ...Object.keys(data.baselineWindows ?? {}).filter((w) => w !== fileLabel)];
  // Long flags, once each, with the measures they apply to
  const notes = new Map();
  for (const { row } of ordered) {
    for (const note of splitFlags(row, baseline, manifest).notes) notes.set(note, [...(notes.get(note) ?? []), row.label]);
  }
  const latestPeriod = ordered.map(({ row }) => row.latest?.period).filter(Boolean).sort().at(-1);

  return (
    <>
      <ChartCard
        id={`heatmap-${tab}`}
        title="Heat map"
        icon="layers"
        subtitle={`Each value against its own ${bLabel} average. Shading is distance, not good or bad.`}
        summary={heatmapHeadline(data.groups, baseline)}
        controls={
          <ControlBar
            name="Heat map"
            options={[
              {
                label: "Sort",
                value: sort,
                onChange: setSort,
                options: [
                  { value: "category", label: "By category" },
                  { value: "distance", label: "By distance from average" },
                ],
              },
              {
                label: "Cells show",
                value: show,
                onChange: setShow,
                options: [
                  { value: "values", label: "Values" },
                  { value: "sd", label: "Distance in SD" },
                ],
              },
              {
                label: "Shading",
                value: shading,
                onChange: setShading,
                options: [
                  { value: "on", label: "On" },
                  { value: "off", label: "Off" },
                ],
              },
              ...(windows.length > 1
                ? [
                    {
                      label: "Advanced options",
                      summary: bLabel === fileLabel ? "" : `Baseline ${bLabel}`,
                      control: (
                        <AdvancedBaseline
                          windows={windows}
                          value={bLabel}
                          defaultValue={fileLabel}
                          onChange={setWin}
                          isDefault={bLabel === fileLabel && coloured}
                          onReset={() => {
                            setWin(fileLabel);
                            setShading("on");
                          }}
                        />
                      ),
                    },
                  ]
                : []),
            ]}
          />
        }
        download={{ filename: `heatmap-${tab}`, csv }}
        foot={<CardFoot text={data.dataThrough || latestPeriod ? `Data through ${data.dataThrough ?? formatPeriod(latestPeriod)}` : null} />}
        info={{
          shows: `Each measure's latest value, its ${bLabel} average and its last 12 months. A cell's shade shows how far the value sits from that average, in standard deviations of the ${bLabel} values.`,
          how: [
            "z = (value − baseline average) ÷ baseline standard deviation, on the measure as the row names it (a rate, or a change on a year earlier for levels).",
            "Within 0.5 SD is unshaded grey; steps at 0.5, 1.5 and 2.5 SD; values beyond 3 SD take the end step.",
            "Quarterly values and 3-month windows sit under the window's last month.",
          ],
          caveats: [
            "A shade marks distance from the average only. It does not say whether a value is good or bad.",
            "Rows with a short baseline use the years they have; rows with too few observations before 2020 are not shaded.",
          ],
        }}
      >
        <div className="chart-plot heatmap-plot">
          <HeatMapLegend baseline={baseline} />
          <div className="heatmap-scroll" ref={scrollRef}>
            <table
              className={`heatmap-grid${show === "sd" ? " shows-sd" : ""}`}
              role="grid"
              aria-label={`${label}: heat map`}
              aria-describedby={`heatmap-legend-${tab}`}
              aria-rowcount={ordered.length + 1}
              aria-colcount={width}
              onKeyDown={onKeyDown}
            >
              <thead>
                <tr role="row">
                  <th role="columnheader" scope="col" className="heatmap-measure">
                    Measure
                  </th>
                  <th role="columnheader" scope="col" className="heatmap-latest">
                    Latest
                  </th>
                  <th role="columnheader" scope="col" className="heatmap-average">
                    {bLabel} average
                  </th>
                  {columns.map((col) => (
                    <th key={col} role="columnheader" scope="col" className="heatmap-month" abbr={formatPeriod(col)}>
                      {formatPeriod(col, { short: true }).replace(/ \d{2}(\d{2})$/, " $1")}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {ordered.map(({ row, group }, r) => {
                  const header =
                    sort === "category" && (r === 0 || ordered[r - 1].group.id !== group.id) ? (
                      <tr key={`g-${group.id}`} role="row" className="heatmap-group">
                        <th role="rowheader" scope="colgroup" colSpan={width} aria-colspan={width}>
                          <span className="heatmap-group-label">{group.label}</span>
                        </th>
                      </tr>
                    ) : null;
                  const flags = splitFlags(row, baseline, manifest).inline;
                  return [
                    header,
                    <tr key={`${group.id}-${row.series}`} role="row" aria-rowindex={r + 2}>
                      {Array.from({ length: width }, (_, c) => {
                        const d = describe(row, c);
                        const isActive = active.r === r && active.c === c;
                        const props = {
                          ref: (node) => {
                            if (node) cellRefs.current.set(`${r}:${c}`, node);
                            else cellRefs.current.delete(`${r}:${c}`);
                          },
                          tabIndex: isActive ? 0 : -1,
                          "aria-label": d.aria,
                          "aria-colindex": c + 1,
                          title: d.detail ?? undefined,
                          onClick: () => {
                            setActive({ r, c });
                            setOpened(row);
                          },
                          onFocus: () => {
                            setActive({ r, c });
                            setFocused(true);
                          },
                          onMouseEnter: () => setHover({ r, c }),
                          onMouseLeave: () => setHover(null),
                          "data-step": d.style?.step,
                          style: d.style ? { background: d.style.backgroundVar, color: d.style.textVar } : undefined,
                        };
                        if (c === 0) {
                          return (
                            <th key={c} {...props} role="rowheader" scope="row" className="heatmap-measure">
                              <span className="heatmap-measure-label">{row.label}</span>
                              {sort === "distance" && <span className="heatmap-measure-group">{group.label}</span>}
                              {flags.map((flag) => (
                                <span key={flag} className="heatmap-flag">
                                  {flag}
                                </span>
                              ))}
                            </th>
                          );
                        }
                        return (
                          <td key={c} {...props} role="gridcell" className={c === 1 ? "heatmap-latest" : c === 2 ? "heatmap-average" : "heatmap-month"}>
                            <span className="heatmap-value">{d.text}</span>
                            {d.sub && <span className="heatmap-period">{d.sub}</span>}
                          </td>
                        );
                      })}
                    </tr>,
                  ];
                })}
              </tbody>
            </table>
          </div>
          <p id={`heatmap-legend-${tab}`} className="policy-sr-only">
            {legendSentence(baseline)} Use the arrow keys to move between cells, Home and End to reach a row's ends, and Enter to open a measure's history.
          </p>
          <p className="heatmap-detail" aria-live="polite">
            {detail ?? "Hover over or move to a cell for its details. Select a row for its history."}
          </p>
          {notes.size > 0 && (
            <ul className="heatmap-notes">
              {[...notes].map(([note, measures]) => (
                <li key={note}>
                  {measures.join("; ")}: {note}
                </li>
              ))}
            </ul>
          )}
          {data.omittedGroups?.length > 0 && (
            <p className="heatmap-omitted">
              Not shown yet: {data.omittedGroups.map((g) => g.label).join(", ")}.{" "}
              {data.omittedGroups[0].reason && data.omittedGroups.every((g) => g.reason === data.omittedGroups[0].reason) ? `${data.omittedGroups[0].reason}.` : ""}
            </p>
          )}
        </div>
      </ChartCard>
      {opened && (
        <SeriesHistoryDialog seriesId={opened.series} title={opened.label} onClose={() => setOpened(null)} />
      )}
    </>
  );
}
