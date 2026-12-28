import { staleSource, staleText } from "../../utils/headline";
import { buildChartCsv, csvSource } from "../../utils/chartCsv";
import { columnOf, formatPeriod, observationLabel, periodKind } from "../../utils/periods";
import { changeTag, formatValue, isFlat, spreadUnit, unitOf, unitWords, usSpelling } from "../../utils/values";
import { baselineLabel, goodShort, legendSentence } from "../../utils/deviation";
import { displayLabel } from "../../utils/displayLabels";

/**
 * The heat map's rows as data: which are coloured, their caveats, their
 * short "when", the words of their info tooltip and the CSV of what the
 * grid shows. Pure functions, so HeatMap.jsx stays the layout.
 */

// The fewest baseline observations a row needs to be coloured (PLAN.md section 5)
const MIN_BASELINE = { month: 24, quarter: 8 };

/** Flag codes the pipeline may write, in words; anything else is printed as given. */
export const FLAG_TEXT = {
  no_baseline: "No pre-2020 baseline",
  lfs_quality: "Labour Force Survey: low response",
  provisional: "Provisional",
};

const flagCode = (f) => (typeof f === "string" ? f : f?.code);

/**
 * Whether a row is coloured: it has a baseline with a positive SD and at
 * least 24 monthly or 8 quarterly observations in it (PLAN.md section 5).
 * The row's own frequency says which: a quarterly survey may date its
 * values by month ("2026-11").
 * A row without is printed, uncoloured, and marked "No pre-2020 baseline".
 */
export function rowHasBaseline(row) {
  if (row.coloured === false) return false;
  const b = row.baseline;
  if (!b || !Number.isFinite(Number(b.sd)) || Number(b.sd) <= 0 || b.insufficient) return false;
  if ((row.flags ?? []).some((f) => flagCode(f) === "no_baseline")) return false;
  const kind = { Q: "quarter", M: "month" }[row.frequency] ?? periodKind(row.latest?.period ?? row.cells?.[0]?.period);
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
    const code = flagCode(flag);
    const text = typeof flag === "string" ? FLAG_TEXT[flag] ?? flag : flag?.text ?? FLAG_TEXT[code] ?? code;
    if (code === "no_baseline" || code === "short_baseline" || code === "provisional" || !text || /^provisional$/i.test(text)) continue;
    if (!flags.includes(text)) flags.push(text);
  }
  return flags;
}

/**
 * Whether a row's latest value is provisional: ONS's "[p]" on its period
 * label ("Sep-2026 [p]"), a `provisional` mark on the value or the row, or
 * a provisional flag.
 */
export function isProvisional(row) {
  const latest = row?.latest;
  if (latest?.provisional === true || row?.provisional === true) return true;
  if (/\[p\]/i.test(String(latest?.label ?? ""))) return true;
  return (row?.flags ?? []).some((f) => flagCode(f) === "provisional" || /^provisional$/i.test(typeof f === "string" ? f : f?.text ?? ""));
}

const SHORT_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/**
 * A value's "when" for its tile, as short as the column it sits under:
 * "Sep 26" for a month (a rolling window: its column's month), "Q3 26"
 * for a quarter. The full period stays in the tooltip and screen-reader
 * text.
 */
export function shortWhen(cell, row) {
  if (!cell) return "";
  const period = String(cell.period ?? "");
  const quarter = /^(\d{4})-Q([1-4])$/.exec(period);
  if (quarter) return `Q${quarter[2]} ${quarter[1].slice(2)}`;
  const column = cell.column ?? columnOf(cell, row?.period_convention);
  const month = /^(\d{4})-(\d{2})$/.exec(String(column ?? ""));
  if (!month) return formatPeriod(period, { short: true });
  return `${SHORT_MONTHS[Number(month[2]) - 1]} ${month[1].slice(2)}`;
}

/** A row's source in one line: "ONS, MM23 D7G7". */
export function sourceText(source) {
  if (!source) return null;
  const where = [source.dataset, source.series_id].filter(Boolean).join(" ");
  return [source.publisher, where].filter(Boolean).join(", ") || null;
}

/** A row's "12-month change" tag (values.js changeTag), by its series' own unit in the registry; null when it needs none. */
export const rowTag = (row, registry = []) => changeTag(row.transform, registry.find((e) => e.id === row.series)?.unit);

/** A row's unit in words, sentence case: "Per cent", "Thousands". */
export function unitLabel(unit) {
  const u = unitOf(unit);
  const words = u === "thousands" ? "thousands" : unitWords(unit);
  const text = words || (u ? u.replace(/_/g, " ") : "");
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : null;
}

/** A row's cells by month column. */
export function cellsByColumn(row) {
  const map = new Map();
  for (const cell of row.cells ?? []) {
    const column = cell.column ?? columnOf(cell, row.period_convention);
    if (column) map.set(column, cell);
  }
  return map;
}

/**
 * The row's last months as a sentence: "from 3.4% in December 2025 to
 * 3.6% in October 2026"; null when fewer than two have values.
 */
export function sparkSentence(row, columns) {
  const byCol = cellsByColumn(row);
  const shown = columns.map((col) => ({ col, cell: byCol.get(col), v: byCol.get(col)?.value ?? null })).filter((p) => p.v != null);
  if (shown.length < 2) return null;
  // A 3-month window in full, any other value by its column's month
  const when = ({ col, cell }) => (cell.window_offset != null ? observationLabel(cell) : formatPeriod(col));
  const f = (v) => formatValue(v, row.unit, { decimals: row.decimals });
  return `from ${f(shown[0].v)} in ${when(shown[0])} to ${f(shown.at(-1).v)} in ${when(shown.at(-1))}`;
}

/**
 * Which way a row went over the months the grid shows, first shown value to
 * last (the span sparkSentence words): "up", "down", "flat" (within the
 * series' flat threshold), or null with fewer than two values.
 */
export function sparkTrend(row, columns) {
  const byCol = cellsByColumn(row);
  const shown = columns.map((col) => byCol.get(col)?.value ?? null).filter((v) => v != null);
  if (shown.length < 2) return null;
  const [from, to] = [shown[0], shown.at(-1)];
  if (isFlat(from, to, row.unit, { flatThreshold: row.flat_threshold ?? null })) return "flat";
  return to > from ? "up" : "down";
}

/**
 * Why a row's distance is not its change over the printed SD: its SD in the
 * baseline was below the series' floor (sd_floor), so the floor was used.
 * Null where the floor does not bind.
 */
export function floorText(row, label) {
  const { sd, sd_floor: floor } = row.baseline ?? {};
  if (floor == null || sd == null || !(Number(sd) < Number(floor))) return null;
  return `Scored with an SD floor of ${formatValue(floor, spreadUnit(row.unit), { decimals: 2 })}: its ${label} SD was smaller`;
}

/**
 * A row's baseline in words, for its tooltip: its average and SD, a short
 * window named, or why it is not coloured.
 */
export function baselineNote(row, baseline) {
  if (!rowHasBaseline(row)) return "No pre-2020 baseline, so not coloured";
  const b = row.baseline;
  const floor = floorText(row, baselineLabel(baseline));
  const numbers = `average ${formatValue(b.mean, row.unit, { decimals: row.decimals })}, SD ${formatValue(b.sd, spreadUnit(row.unit), { decimals: 2 })}${floor ? `. ${floor}` : ""}`;
  const given = (row.flags ?? []).map((f) => (typeof f === "string" ? f : f?.text ?? "")).find((f) => /^short baseline/i.test(f));
  if (given || b.short) {
    const window = { start: b.start ?? baseline.start, end: b.end ?? baseline.end };
    return `${given ?? `Short baseline: ${baselineLabel(window)}`}; ${numbers}`;
  }
  return `${baselineLabel(baseline)} ${numbers}`;
}

/**
 * A row's other caveats for its tooltip: provisional, not updated on time,
 * and any longer notes the pipeline wrote ("Nominal GDP is published to …").
 */
export function rowCaveats(row, baseline, manifest = null) {
  const status = [];
  if (isProvisional(row)) status.push("Provisional: may be revised");
  const notes = [];
  for (const flag of rowFlags(row, baseline, manifest)) {
    if (flag === FLAG_TEXT.no_baseline || /^short baseline/i.test(flag)) continue;
    if (/^not updated since/i.test(flag)) status.push(flag);
    else notes.push(flag);
  }
  return { status: status.join("; ") || null, notes: notes.join(" ") || null };
}

/** A registry entry's licence (the series file's source.licence), else the row's own. */
const licenceOf = (row, registry) => registry?.find?.((e) => e.id === row.series)?.source?.licence ?? row.source?.licence ?? null;

/**
 * The heat map's CSV: exactly the rows it shows, in its order, against its
 * baseline: each row's short and full names, unit and source, its latest
 * value and distance, its baseline average and SD, then each month's value
 * and distance. "#" lines carry the title, sources, units and licence.
 *
 * @param {Object} spec
 * @param {string} spec.title
 * @param {Array<{row: Object, group: Object}>} spec.rows - The rows shown, in order
 * @param {string[]} spec.columns - The month columns shown
 * @param {{start: string, end: string}} spec.baseline
 * @param {Object|null} [spec.manifest]
 * @param {Array} [spec.registry] - The series registry, for licences
 * @param {string[]} [spec.hidden] - Groups folded away, named in a note
 */
export function heatmapCsv({ title, rows, columns, baseline, manifest = null, registry = [], hidden = [], country = "uk" }) {
  const bLabel = baselineLabel(baseline);
  const cols = [
    { key: "group", label: "Group" },
    { key: "name", label: "Measure" },
    { key: "label", label: "Full label" },
    { key: "unit", label: "Unit" },
    { key: "better_when", label: "Better when" },
    { key: "source", label: "Source" },
    { key: "latest_period", label: "Latest period" },
    { key: "latest", label: "Latest value", decimals: 4 },
    { key: "latest_z", label: "Latest SD from average", decimals: 2 },
    { key: "mean", label: `${bLabel} average`, decimals: 4 },
    { key: "sd", label: `${bLabel} SD`, decimals: 4 },
    ...columns.flatMap((col) => [
      { key: `v_${col}`, label: col, decimals: 4 },
      { key: `z_${col}`, label: `${col} SD from average`, decimals: 2 },
    ]),
    { key: "notes", label: "Notes" },
  ];
  const data = rows.map(({ row, group }) => {
    const byCol = cellsByColumn(row);
    const has = rowHasBaseline(row);
    const notes = [isProvisional(row) ? "Provisional" : null, ...rowFlags(row, baseline, manifest), has ? floorText(row, bLabel) : null].filter(Boolean);
    return {
      group: group?.label ?? "",
      name: [displayLabel(row), rowTag(row, registry)].filter(Boolean).join(", "),
      label: row.label,
      unit: usSpelling(unitLabel(row.unit), country) ?? "",
      better_when: goodShort(row.good),
      source: sourceText(row.source) ?? "",
      latest_period: row.latest?.window_offset != null ? observationLabel(row.latest) : row.latest?.period ?? "",
      latest: row.latest?.value,
      latest_z: has ? row.latest?.z : null,
      mean: has ? row.baseline?.mean : null,
      sd: has ? row.baseline?.sd : null,
      ...Object.fromEntries(columns.flatMap((col) => [[`v_${col}`, byCol.get(col)?.value], [`z_${col}`, has ? byCol.get(col)?.z : null]])),
      notes: notes.join("; "),
    };
  });
  const publishers = [...new Set(rows.map(({ row }) => row.source?.publisher).filter(Boolean))];
  const licences = [...new Set(rows.map(({ row }) => licenceOf(row, registry)).filter(Boolean))];
  return buildChartCsv({
    title,
    units: `Each measure's own unit (Unit column); SD = standard deviations from the ${bLabel} average`,
    source: publishers.length ? `${publishers.join("; ")}; via ${csvSource()}` : csvSource(),
    licence: licences.length ? licences.join("; ") : null,
    columns: cols,
    rows: data,
    notes: [
      legendSentence(baseline),
      "Quarterly values and 3-month windows sit under the window's last month.",
      hidden.length ? `Folded away, so left out: ${hidden.join(", ")}.` : null,
    ].filter(Boolean),
  });
}
