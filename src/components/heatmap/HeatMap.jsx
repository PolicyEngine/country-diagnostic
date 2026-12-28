import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import ChartCard from "../ChartCard";
import ControlBar, { Segmented } from "../ControlBar";
import CardState from "../cards/CardState";
import SeriesHistoryDialog from "../cards/SeriesHistoryDialog";
import { VIEW_BY_KEY } from "../../utils/views";
import InfoTip from "../InfoTip";
import { markedItem } from "../InfoSections";
import TitleIcon from "../TitleIcon";
import { TabLink } from "../../utils/methodLink";
import LegendBox, { DeviationScale } from "../legend/LegendBox";
import useDataFile, { useDataFiles } from "../../hooks/useDataFile";
import { useManifest } from "../../hooks/useManifest";
import { useRegistry } from "../../utils/registryContext";
import { useCountry } from "../../utils/country";
import { staleList } from "../../utils/headline";
import { FILES, PARSE } from "../../utils/dataContract";
import { displayLabel } from "../../utils/displayLabels";
import { twoLevelMonths } from "../../utils/monthTicks";
import { formatDate, formatPeriod, observationLabel } from "../../utils/periods";
import { formatValue, isChangeUnit, isFlat, labelWithTag, spreadUnit, unitOf, usSpelling } from "../../utils/values";
import { baselineLabel, describeZ, deviationStyle, formatZ, legendGradient, legendSentence, readGood } from "../../utils/deviation";
import HeatMapRowName, { NoBaselineMark } from "./HeatMapRowName";
import { heatmapColumns } from "./heatmapColumns";
import { measureTextWidth } from "../../utils/textMeasure";
import { cellsByColumn, floorText, heatmapCsv, isProvisional, rowHasBaseline, rowTag, shortWhen, sparkSentence, sparkTrend } from "./heatmapRows";
import {
  Activity,
  ArrowDownRight,
  ArrowLeftRight,
  ArrowRight,
  ArrowUpRight,
  Armchair,
  BadgeDollarSign,
  Banknote,
  Blocks,
  Briefcase,
  Building,
  Building2,
  ChartColumn,
  ChartColumnStacked,
  ChartLine,
  ChartPie,
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  CircleDot,
  ClipboardCheck,
  ClipboardList,
  Clock,
  Coins,
  Compass,
  CreditCard,
  Factory,
  Gauge,
  HandCoins,
  HardHat,
  Home,
  Hourglass,
  KeyRound,
  Landmark,
  Layers,
  ListPlus,
  ListTree,
  PackageSearch,
  Percent,
  PiggyBank,
  Receipt,
  RotateCcw,
  Scale,
  Ship,
  ShoppingBasket,
  ShoppingCart,
  SlidersHorizontal,
  Store,
  Tag,
  Telescope,
  Truck,
  UserCheck,
  UserMinus,
  UserSearch,
  Users,
  UsersRound,
  Wallet,
  Zap,
} from "lucide-react";
import "./HeatMap.css";

/** How to use the grid, behind the info icon by the legend. */
export const HEATMAP_HINT = "Hover over or move to a cell for its details. Select a row or its line to open its history.";

export { FLAG_TEXT, rowFlags, rowHasBaseline } from "./heatmapRows";

const NO_FILES = [];

// Fixed columns before the months: measure, latest, average
const FIXED = 3;

/**
 * The heat map against another baseline window ("2015-19"): each row takes
 * that window's mean, SD and colouring from its `baselines`, and every z is
 * recomputed from them, with the series' SD floor as the pipeline applies
 * it (baseline.py). The file's own window keeps the file's z values.
 */
export function withWindow(data, win) {
  if (!data || !win || win === baselineLabel(data.baseline) || !data.baselineWindows?.[win]) return data;
  const z = (value, b) => {
    const sd = Math.max(Number(b?.sd ?? 0), Number(b?.sd_floor ?? 0));
    return value == null || !(sd > 0) ? null : (value - Number(b.mean)) / sd;
  };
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

/**
 * The rows in display order: by group (the file's order), by the latest
 * |z|, largest first, or by the latest release, newest first (rows with no
 * release date last, in the file's order).
 */
export function orderRows(groups, sort) {
  const rows = groups.flatMap((g) => g.rows.map((row) => ({ row, group: g })));
  if (sort === "importance") {
    // Headline rows (importance 1, the default) first, then supporting (2)
    // and detail (3), each in the file's order
    const rank = ({ row }) => row.importance ?? 1;
    return rows.map((r, i) => ({ r, i })).sort((a, b) => rank(a.r) - rank(b.r) || a.i - b.i).map(({ r }) => r);
  }
  if (sort === "release") {
    const when = ({ row }) => row.release?.last_release ?? "";
    return rows.map((r, i) => ({ r, i })).sort((a, b) => (when(b.r) > when(a.r) ? 1 : when(b.r) < when(a.r) ? -1 : a.i - b.i)).map(({ r }) => r);
  }
  if (sort !== "distance") return rows;
  const size = ({ row }) => (rowHasBaseline(row) && row.latest?.z != null ? Math.abs(row.latest.z) : -1);
  return [...rows].sort((a, b) => size(b) - size(a));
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

// A small icon for each heat-map group, by its id (any other: a dot)
const GROUP_ICONS = {
  // Prices
  headline: Gauge,
  underlying: Layers,
  essentials: ShoppingBasket,
  pipeline: Truck,
  expectations: Telescope,
  who_it_hits: Users,
  alternative_core_measures: Blocks,
  pce_detail: ListTree,
  cpi_detail: Tag,
  pipeline_detail: PackageSearch,
  expectations_detail: Compass,
  breadth: ChartPie,
  // Jobs
  employment: Briefcase,
  unemployment: UserMinus,
  inactivity: Armchair,
  participation: UserCheck,
  tightness: Activity,
  claims_and_turnover: ArrowLeftRight,
  unemployment_detail: UserSearch,
  employment_detail: Building,
  hours: Clock,
  who_is_unemployed: UsersRound,
  duration_and_reasons: Hourglass,
  // Pay
  earnings: Wallet,
  real_pay: Banknote,
  productivity: Zap,
  household_income: HandCoins,
  earnings_detail: Coins,
  compensation: BadgeDollarSign,
  pay_distribution: Scale,
  pay_by_industry: Factory,
  income_detail: Receipt,
  // Growth
  output: Factory,
  spending: ShoppingCart,
  business: Building2,
  output_detail: ChartColumn,
  orders_and_production: ClipboardList,
  surveys_and_conditions: ClipboardCheck,
  contributions_to_growth: ChartColumnStacked,
  spending_detail: Store,
  government_and_trade: Ship,
  // Money and housing
  rates: Percent,
  mortgages: KeyRound,
  credit_and_saving: PiggyBank,
  credit: CreditCard,
  housing: Home,
  rates_detail: ChartLine,
  housing_construction: HardHat,
  credit_detail: Coins,
  // Public finances
  borrowing: Receipt,
  deficit: Receipt,
  debt: Landmark,
  interest: Percent,
  receipts: Coins,
};

/** A group's icon component. */
export const groupIcon = (group) => GROUP_ICONS[group?.id] ?? CircleDot;

/**
 * Which way a row's latest value moved from the one before it: "up",
 * "down" or "flat" (within the series' flat threshold), or null.
 */
export function direction(row) {
  const latest = row.latest;
  if (!latest || latest.value == null) return null;
  const earlier = (row.cells ?? []).filter((c) => c.value != null && String(c.period) < String(latest.period));
  const previous = earlier.at(-1);
  if (!previous) return null;
  if (isFlat(previous.value, latest.value, row.unit, { flatThreshold: row.flat_threshold ?? null })) return "flat";
  return latest.value > previous.value ? "up" : "down";
}

const DIRECTION_ICON = { up: ArrowUpRight, down: ArrowDownRight, flat: ArrowRight };

/**
 * A row's last-12-months line, as SVG points in a w × h box: `points` the
 * whole line, `runs` its unbroken stretches and `bridges` the dotted
 * joins over a month with no value (the US October 2025 gap), and its
 * last point.
 */
export function sparkPoints(values, w = 64, h = 20, pad = 3) {
  const shown = values.map((v, i) => ({ v, i })).filter((p) => p.v != null && Number.isFinite(Number(p.v)));
  if (shown.length < 2) return null;
  const lo = Math.min(...shown.map((p) => p.v));
  const hi = Math.max(...shown.map((p) => p.v));
  const span = hi - lo || 1;
  const x = (i) => pad + (i * (w - 2 * pad)) / Math.max(1, values.length - 1);
  const y = (v) => h - pad - ((v - lo) * (h - 2 * pad)) / span;
  const xy = (p) => `${x(p.i).toFixed(1)},${y(p.v).toFixed(1)}`;
  const points = shown.map(xy).join(" ");
  const runs = [[shown[0]]];
  const bridges = [];
  for (let k = 1; k < shown.length; k += 1) {
    if (shown[k].i - shown[k - 1].i > 1) {
      bridges.push(`${xy(shown[k - 1])} ${xy(shown[k])}`);
      runs.push([]);
    }
    runs.at(-1).push(shown[k]);
  }
  const last = shown.at(-1);
  return { points, runs: runs.map((r) => r.map(xy).join(" ")), bridges, last: [x(last.i), y(last.v)] };
}

/**
 * A value as the grid prints it. A count drops the unit its label names,
 * "Vacancies (thousands)": 690, not 690,000; a month also drops a unit in
 * letters ("24.4 wks", "+0.96 pts"), which the Latest tile shows. Both keep
 * the months narrow; labels, tooltips and screen readers keep the full figure.
 */
export function gridValue(row, value, { month = false } = {}) {
  const text =
    unitOf(row.unit) === "thousands" && /thousands/i.test(row.label)
      ? formatValue(value, "", { decimals: row.decimals ?? 0, plus: isChangeUnit(row.unit) })
      : formatValue(value, row.unit, { decimals: row.decimals });
  return month ? String(text).replace(/\s(?:wks?|hrs?|weeks|hours|pp|pts)$/, "") : text;
}

// Where the grid turns into its phone form (HeatMap.css)
const PHONE_MAX = 600;

/** The widest texts a heat map prints, in px: its row names (with their marks), month values and Latest tiles. */
function widestTexts(groups, columns, fontFamily, registry) {
  const width = (text, fontSize, fontWeight = "400") => {
    try {
      // Digits print at one width (tabular-nums), which a canvas does not know
      return measureTextWidth(String(text).replace(/\d/g, "0"), { fontSize, fontWeight, fontFamily });
    } catch {
      return String(text).length * fontSize * 0.6;
    }
  };
  let name = 0;
  let value = 0;
  let latest = 0;
  let latestPhone = 0;
  for (const { rows } of groups) {
    for (const row of rows) {
      // The name, its marks (16px each) and the info icon (24px), 4px apart, then a 12px gutter
      const tag = rowTag(row, registry);
      name = Math.max(name, Math.max(width(displayLabel(row), 13, "500"), tag ? width(tag, 11) : 0) + (isProvisional(row) ? 20 : 0) + (rowHasBaseline(row) ? 0 : 17) + 28 + 12);
      const cells = cellsByColumn(row);
      for (const col of columns) if (cells.get(col)?.value != null) value = Math.max(value, width(gridValue(row, cells.get(col).value, { month: true }), 12));
      if (row.latest?.value == null) continue;
      const z = rowHasBaseline(row) && row.latest.z != null ? width(`${formatZ(row.latest.z)} SD`, 10, "500") + 12 : 0;
      const shown = width(gridValue(row, row.latest.value), 13, "600") + 15;
      const when = width(shortWhen(row.latest, row) ?? "", 10.5);
      latestPhone = Math.max(latestPhone, shown, when);
      latest = Math.max(latest, shown, when + z);
    }
  }
  return { name: name + 1, value: value + 1, latest: latest + 1, latestPhone: latestPhone + 1 };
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

/**
 * The legend: a slim bar sampling the colour scale from 3 SD better to 3
 * SD worse, between its two ends, and the line on the neutral measures.
 */
export function HeatMapLegend({ baseline }) {
  const { code } = useCountry();
  const label = baselineLabel(baseline);
  return (
    <div className="heatmap-legend">
      <div className="heatmap-legend-scale" aria-hidden="true">
        <span className="heatmap-legend-end">← Better than the {label} average</span>
        <span className="heatmap-legend-bar" style={{ "--legend-bar": legendGradient() }} />
        <span className="heatmap-legend-end">Worse →</span>
      </div>
      <p className="heatmap-legend-sentence">{usSpelling(legendSentence(baseline), code)}</p>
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
        <RotateCcw size={14} strokeWidth={1.75} aria-hidden="true" />
        Reset to baseline ({defaultValue})
      </button>
    </div>
  );
}

/** "3 measures", "1 measure". */
/**
 * Rows from several tabs' heat maps as one: each tab a group named for it,
 * its chosen series in order (a tab with none of them: its first group).
 */
export function pickRows(files, picked, views) {
  const groups = [];
  const starts = [];
  const months = new Set();
  let first = null;
  for (const [tab, series] of Object.entries(picked)) {
    const file = files[FILES.heatmap(tab)];
    if (!file) continue;
    first ??= file;
    const all = file.groups.flatMap((g) => g.rows);
    const chosen = series.map((id) => all.find((row) => row.series === id)).filter((row) => row?.latest);
    const rows = chosen.length ? chosen : file.groups.find((g) => g.rows.length)?.rows ?? [];
    // The months this tab can show: its grid's, and the earlier ones its rows hold
    const covered = [...file.columns, ...rows.flatMap((row) => [...cellsByColumn(row).keys()])].sort();
    if (covered.length) starts.push(covered[0]);
    for (const month of covered) months.add(month);
    const view = views.find((v) => v.value === tab);
    groups.push({ id: tab, label: view?.label ?? tab, tab, icon: view?.icon, rows: rows.map((row) => ({ ...row, homeTab: tab })) });
  }
  if (!first) return null;
  // Tabs can end in different months: start where every tab has its values,
  // so no month reads as empty because one tab's file starts after it
  const from = starts.sort().at(-1);
  const columns = [...months].filter((month) => month >= from).sort();
  return { ...first, tab: "overview", columns, groups, omittedGroups: [], dataThrough: null };
}

/** Where a tile's tooltip goes: over its middle, under it near the top, kept inside the plot. */
function tipPlace(node, plot) {
  const a = node.getBoundingClientRect();
  const b = plot.getBoundingClientRect();
  const x = a.left - b.left + a.width / 2;
  return { x: b.width > 240 ? Math.min(Math.max(x, 110), b.width - 110) : x, y: a.top - b.top, below: a.top - b.top < 96 ? a.bottom - b.top : null };
}

/** The tab's heat map file, or Overview's rows picked from several. */
function useHeatMapFile(tab, picked) {
  const { views } = useCountry();
  const one = useDataFile(picked ? null : FILES.heatmap(tab), PARSE.heatmap);
  const many = useDataFiles(picked ? Object.keys(picked).map((key) => FILES.heatmap(key)) : NO_FILES, PARSE.heatmap);
  return useMemo(
    () => (picked ? { status: many.status, rows: many.status === "ready" ? pickRows(many.files, picked, views) : null } : one),
    [picked, many, one, views],
  );
}

const measures = (n) => `${n} ${n === 1 ? "measure" : "measures"}`;

/**
 * The groups under "More detail", folded away at first: those the file marks,
 * else, in a long heat map, all after the first few (heatMapFoldAfter).
 */
export function extraGroups(groups, foldAfter) {
  const filled = groups.filter((g) => g.rows.length);
  if (!foldAfter) return new Set();
  const marked = filled.filter((g) => g.folded).map((g) => g.id);
  if (marked.length) return new Set(marked);
  if (filled.reduce((n, g) => n + g.rows.length, 0) <= foldAfter.rows) return new Set();
  return new Set(filled.slice(foldAfter.groups).map((g) => g.id));
}

/**
 * A group's name on screen: "CPI detail" reads "CPI" under the "More
 * detail" heading, unless a headline group on the tab already has that name.
 */
export function groupName(group, groups, extra) {
  const short = group.label.replace(/ detail$/, "");
  return extra.has(group.id) && !groups.some((g) => g !== group && g.label === short) ? short : group.label;
}

/** "28 more measures in 5 groups". */
const moreCount = (sections) => {
  const n = sections.reduce((sum, s) => sum + s.group.rows.length, 0);
  return `${n} more ${n === 1 ? "measure" : "measures"} in ${sections.length} ${sections.length === 1 ? "group" : "groups"}`;
};

// A folded group's tiles on a phone, before "+N"
const PHONE_TILES = 10;

/**
 * A topic tab's heat map (PLAN.md section 5), as on EconHeatmap: one row
 * per measure in its group, with its latest value and period, its 2016-19
 * average and its last 12 months, each cell shaded by its distance from
 * the average in standard deviations: blue where that is better, red where
 * it is worse (the row's `good`), grey below and teal above for a measure
 * with no better direction. Every cell prints its value. A row's name is its short name;
 * the full label, source, baseline and dates sit behind its info icon.
 * A grid: the arrow keys, Home and End move between cells; Enter or a
 * click opens the measure's history. Hovering or focusing a cell puts its
 * details in a tooltip and the line under the grid. Groups fold away.
 *
 * @param {Object} props
 * @param {string} props.tab - The heat map file's tab (heatmap/<tab>.json)
 * @param {string} props.label - The tab's name
 * @param {string} [props.subject] - What the title compares with the average ("Headline measures"); the label by default
 * @param {Record<string, string[]>|null} [props.picked] - Overview's: rows from
 *   several tabs' files, by tab, each tab a group that links to it
 */
export default function HeatMap({ tab, label, subject = label, picked = null }) {
  const file = useHeatMapFile(tab, picked);
  const manifest = useManifest();
  const { registry = [] } = useRegistry();
  // A country may offer more sorts (the US: by latest release) and fold a
  // long heat map's later groups at first (heatMapFoldAfter groups)
  const { code: country, heatMapSorts = [], heatMapFoldAfter = null } = useCountry();
  const [sort, setSort] = useState("category");
  const [shading, setShading] = useState("on");
  const [show, setShow] = useState("values");
  const [win, setWin] = useState(null);
  const [active, setActive] = useState({ r: 0, c: 0 });
  const [hover, setHover] = useState(null);
  // Whether a cell has had focus, so the detail line follows it
  const [focused, setFocused] = useState(false);
  const [opened, setOpened] = useState(null);
  // The groups folded away (by id), in the category view
  const [folded, setFolded] = useState(() => new Set());
  const cellRefs = useRef(new Map());
  const data = useMemo(() => withWindow(file.rows, win), [file.rows, win]);
  // A long heat map opens with its first groups only (once, when it loads)
  const autoFolded = useRef(false);
  const extra = useMemo(() => extraGroups(file.rows?.groups ?? [], heatMapFoldAfter), [file.rows, heatMapFoldAfter]);
  useEffect(() => {
    if (autoFolded.current || !file.rows?.groups?.length) return;
    autoFolded.current = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- once, when the file first arrives
    if (extra.size) setFolded(new Set(extra));
  }, [file.rows, extra]);

  const ordered = useMemo(() => (data ? orderRows(data.groups, sort) : []), [data, sort]);
  // The rows on screen, in order, and the group headers over them
  const { visible, sections } = useMemo(() => {
    if (!data) return { visible: [], sections: [] };
    if (sort !== "category") return { visible: ordered, sections: [{ group: null, start: 0, count: ordered.length }] };
    const rows = [];
    const parts = [];
    // The headline groups, then those under "More detail"
    for (const group of [...data.groups.filter((g) => !extra.has(g.id)), ...data.groups.filter((g) => extra.has(g.id))]) {
      if (!group.rows.length) continue;
      const isFolded = folded.has(group.id);
      parts.push({ group, start: rows.length, count: isFolded ? 0 : group.rows.length, folded: isFolded });
      if (!isFolded) rows.push(...group.rows.map((row) => ({ row, group })));
    }
    return { visible: rows, sections: parts };
  }, [data, sort, ordered, folded, extra]);
  const columns = useMemo(() => shownColumns(data), [data]);
  const scrollRef = useRef(null);
  const plotRef = useRef(null);
  // Where the grid scrolls sideways, Latest pins just right of Measure and
  // the months come to rest right of Latest: both from the columns' real
  // widths, as the measure column takes whatever room the tiles leave
  const [room, setRoom] = useState({ width: 0, phone: false, fontFamily: undefined });
  useLayoutEffect(() => {
    const box = scrollRef.current;
    if (!box) return undefined;
    const measure = () => {
      if (!box.clientWidth) return;
      const next = { width: box.clientWidth, phone: window.innerWidth <= PHONE_MAX, fontFamily: getComputedStyle(box).fontFamily || undefined };
      setRoom((was) => (was.width === next.width && was.phone === next.phone && was.fontFamily === next.fontFamily ? was : next));
    };
    measure();
    // The page's own font may load after the first measure
    document.fonts?.ready?.then(() => setRoom((was) => ({ ...was })));
    if (typeof ResizeObserver === "undefined") return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    return () => observer.disconnect();
  }, [file.status]);
  const cols = useMemo(
    () => heatmapColumns({ width: room.width || 1070, phone: room.phone, months: columns.length, ...widestTexts(data?.groups ?? [], columns, room.fontFamily, registry) }),
    [data, columns, room, registry],
  );
  useLayoutEffect(() => {
    const box = scrollRef.current;
    const plot = plotRef.current;
    if (!box || !plot) return undefined;
    const pin = () => {
      const measure = box.querySelector("thead th.heatmap-measure");
      const latest = box.querySelector("thead th.heatmap-latest");
      if (!measure || !latest || !measure.offsetWidth) return;
      plot.style.setProperty("--pin-latest", `${measure.offsetWidth}px`);
      plot.style.setProperty("--pin-months", `${measure.offsetWidth + latest.offsetWidth}px`);
    };
    pin();
    if (typeof ResizeObserver === "undefined") return undefined;
    const observer = new ResizeObserver(pin);
    observer.observe(box);
    return () => observer.disconnect();
  }, [columns, file.status, cols]);
  // When the grid is wider than its box, open on the newest months: the
  // measure column stays put and the scroll starts at the right
  useLayoutEffect(() => {
    const box = scrollRef.current;
    if (!box || box.scrollWidth <= box.clientWidth) return;
    const max = box.scrollWidth - box.clientWidth;
    // Rest on a whole column beside the pinned Measure and Latest: the
    // furthest column start that scrolling can reach, so no sliver of a
    // half-hidden tile shows next to them
    // (the pinned two from their widths: a stuck column's offsetLeft moves)
    const measure = box.querySelector("thead th.heatmap-measure");
    const latest = box.querySelector("thead th.heatmap-latest");
    const edge = (measure?.offsetWidth ?? 0) + (latest?.offsetWidth ?? 0);
    const starts = [...box.querySelectorAll("thead th.heatmap-average, thead th.heatmap-month")]
      .map((th) => th.offsetLeft - edge)
      .filter((x) => x >= 0 && x <= max);
    box.scrollLeft = starts.length && Math.abs(max - Math.max(...starts)) > 2 ? Math.max(...starts) : max;
  }, [columns, file.status, cols.total, cols.scrolls]);
  // The months, then the last-12-months line
  const width = FIXED + columns.length + 1;
  const trendCol = width - 1;
  // The hovered or focused tile's tooltip, placed over the grid
  const [tip, setTip] = useState(null);
  const showTip = (r, c, node) => {
    const plot = plotRef.current;
    if (!plot || !node || c === 0) return setTip(null);
    setTip({ r, c, ...tipPlace(node, plot) });
  };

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

  // "Prices against 2016-19", after the chosen baseline window
  const title = `${subject} against ${baselineLabel(data?.baseline)}`;
  if (file.status !== "ready" || !data || !ordered.length) {
    return (
      <CardState
        title={title}
        icon="layers"
        status={file.status === "ready" ? "missing" : file.status}
        line={`How far each measure sits from its ${baselineLabel(data?.baseline)} average.`}
      />
    );
  }

  const baseline = data.baseline;
  const bLabel = baselineLabel(baseline);
  const coloured = shading === "on";
  // The active cell, kept on a row still shown after a group folds away
  const act = { r: Math.min(active.r, Math.max(0, visible.length - 1)), c: active.c };

  const onKeyDown = (event) => {
    // A button in the grid (a group's fold, an info icon) keeps its own keys
    if (!visible.length || event.target.closest?.("button, a")) return;
    const { r, c } = act;
    const last = visible.length - 1;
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
        if (!visible[r].row.notYet) setOpened(visible[r].row);
        return;
      default:
        return;
    }
    event.preventDefault();
    focusCell(next.r, next.c);
  };

  // Each cell's text, label and style, by row and column index
  const describe = (given, c) => {
    // A change in a rate or an amount says so wherever its value is read out
    const row = { ...given, label: labelWithTag(given.label, rowTag(given, registry)) };
    const unit = row.unit;
    const decimals = row.decimals;
    const has = rowHasBaseline(row);
    if (c === 0) {
      const marks = [isProvisional(row) ? "provisional" : null, has ? null : usSpelling("not coloured: no pre-2020 baseline", country)].filter(Boolean);
      return { text: displayLabel(row), aria: `${row.label}${marks.length ? ` (${marks.join("; ")})` : ""}.${row.notYet ? "" : " Press Enter for its history."}` };
    }
    if (c === trendCol) {
      const sentence = sparkSentence(row, columns);
      const text = sentence ? `Last ${columns.length} months: ${sentence}` : `Last ${columns.length} months: too few values to draw`;
      const byCol = cellsByColumn(row);
      return { text: "", spark: sparkPoints(columns.map((col) => byCol.get(col)?.value ?? null)), aria: `${row.label}. ${text}`, detail: `${row.label}. ${text}` };
    }
    if (c === 2) {
      const mean = row.baseline?.mean;
      return {
        text: has ? gridValue(row, mean, { month: true }) : "—",
        aria: has ? `${row.label}, ${bLabel} average: ${formatValue(mean, unit, { decimals })}` : `${row.label}: no ${bLabel} average`,
        detail: has
          ? `${row.label}: ${bLabel} average ${formatValue(mean, unit, { decimals })}, standard deviation ${formatValue(row.baseline.sd, spreadUnit(unit), { decimals: 2 })}${row.baseline.n ? ` (${row.baseline.n} observations)` : ""}${floorText(row, bLabel) ? `. ${floorText(row, bLabel)}` : ""}`
          : `${row.label}: too few observations before 2020 to compare`,
      };
    }
    const cell = c === 1 ? row.latest : cellsByColumn(row).get(columns[c - FIXED]);
    if (!cell || cell.value == null) {
      const when = c === 1 ? "latest" : formatPeriod(columns[c - FIXED]);
      // A row not built yet (a missing key), or a month a row's flag
      // explains (the October 2025 shutdown gap names the month it leaves empty)
      const why = row.notYet
        ? row.notYet
        : c > 1
          ? (row.flags ?? []).map((f) => (typeof f === "string" ? f : f?.text ?? "")).find((f) => /shutdown/i.test(f) && f.includes(when))
          : null;
      // A month the file does not hold is not a month without a figure
      const held = c === 1 || cell || !(row.latest?.column >= columns[c - FIXED]);
      const empty = held ? "no value published" : "not in this table; open the measure's history for it";
      return why
        ? { text: row.notYet && c === 1 ? "n/a" : "—", aria: `${row.label}, ${when}: ${why}`, detail: `${row.label}, ${when}: ${why}`, gap: true }
        : { text: "—", aria: `${row.label}, ${when}: ${empty}`, detail: `${row.label}, ${when}: ${empty}` };
    }
    const period = observationLabel(cell);
    const value = formatValue(cell.value, unit, { decimals });
    const z = has ? cell.z : null;
    const distance = has ? describeZ(z, baseline) : `not compared: no pre-2020 baseline`;
    const style = has && coloured ? deviationStyle(z, row.good) : null;
    const release = row.release?.last_release ?? cell.released ?? null;
    return {
      text: show === "sd" && has ? formatZ(z) : gridValue(row, cell.value, { month: c !== 1 }),
      when: c === 1 ? shortWhen(cell, row) : null,
      chip: c === 1 && show !== "sd" && has && z != null ? `${formatZ(z)} SD` : null,
      tip: {
        title: [displayLabel(row), rowTag(row, registry), period].filter(Boolean).join(" · "),
        value,
        average: has ? `${bLabel} average ${formatValue(row.baseline.mean, unit, { decimals })}` : "No pre-2020 average",
        z: has && z != null ? `${formatZ(z)} SD` : null,
      },
      aria: `${row.label}, ${period}: ${value}, ${distance}`,
      detail: [
        `${row.label}, ${period}: ${value}`,
        distance,
        has ? `${bLabel} average ${formatValue(row.baseline.mean, unit, { decimals })}, SD ${formatValue(row.baseline.sd, spreadUnit(unit), { decimals: 2 })}` : null,
        has ? floorText(row, bLabel) : null,
        row.transform && row.transform !== "level" ? `Scored on: ${row.transform.replace(/_/g, " ")}` : null,
        release ? `Released ${formatDate(release)}` : null,
      ]
        .filter(Boolean)
        .join(" · "),
      style,
    };
  };

  // The download: what the grid shows, in its order, against its baseline
  const hiddenGroups = sort === "category" ? sections.filter((s) => s.folded).map((s) => s.group.label) : [];
  const csv = () => heatmapCsv({ title, rows: visible, columns, baseline, manifest, registry, hidden: hiddenGroups, country });

  const detailCell = hover ?? (focused ? act : null);
  const detail = detailCell && visible[detailCell.r] ? describe(visible[detailCell.r].row, detailCell.c).detail : null;
  // The baseline windows the file offers, the file's own first
  const fileLabel = baselineLabel(file.rows.baseline);
  const windows = [fileLabel, ...Object.keys(data.baselineWindows ?? {}).filter((w) => w !== fileLabel)];
  // The newest month any row reaches (the last column shown)
  const through = data.dataThrough ?? (columns.length ? formatPeriod(columns.at(-1)) : null);
  const anyProvisional = ordered.some(({ row }) => isProvisional(row));
  const anyUncoloured = ordered.some(({ row }) => !rowHasBaseline(row));
  // The neutral key only where a shown row has no better direction
  const anyNeutral = ordered.some(({ row }) => !row.notYet && readGood(row.good) === "neutral");
  // The column under the pointer or focus: its header lights up
  const hotCol = hover?.c ?? tip?.c ?? null;
  const months = twoLevelMonths(columns);
  const omitted = data.omittedGroups ?? [];
  const omittedReason = omitted[0]?.reason && omitted.every((g) => g.reason === omitted[0].reason) ? ` ${omitted[0].reason}.` : "";

  const toggleGroup = (id) => {
    setTip(null);
    setFolded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const extraFolded = [...extra].some((id) => folded.has(id));
  const toggleExtra = () =>
    setFolded((prev) => {
      const next = new Set(prev);
      for (const id of extra) {
        if (extraFolded) next.delete(id);
        else next.add(id);
      }
      return next;
    });

  // A folded group in small: one tile per measure, by its latest distance
  const groupTiles = (group) => {
    const shown = room.phone ? group.rows.slice(0, PHONE_TILES) : group.rows;
    return (
      <span className="heatmap-group-tiles" aria-hidden="true">
        {shown.map((row) => {
          const { tip: text, style } = describe(row, 1);
          return (
            <span
              key={row.series}
              className={`heatmap-mini${rowHasBaseline(row) ? "" : " is-uncoloured"}`}
              style={style ? { background: style.backgroundVar } : undefined}
              onMouseEnter={(event) => text && plotRef.current && setTip({ text, ...tipPlace(event.currentTarget, plotRef.current) })}
              onMouseLeave={() => setTip(null)}
            />
          );
        })}
        {group.rows.length > shown.length && <span className="heatmap-mini-more">+{group.rows.length - shown.length}</span>}
      </span>
    );
  };

  const renderRow = ({ row, group }, r) => {
    const dir = direction(row);
    const DirIcon = dir ? DIRECTION_ICON[dir] : null;
    const has = rowHasBaseline(row);
    const provisional = isProvisional(row);
    return (
      <tr key={`${group.id}-${row.series}`} role="row" aria-rowindex={r + 2} className={tip?.r === r ? "is-hot" : undefined}>
        {Array.from({ length: width }, (_, c) => {
          const d = describe(row, c);
          const isActive = act.r === r && act.c === c;
          const tone = d.style;
          const props = {
            ref: (node) => {
              if (node) cellRefs.current.set(`${r}:${c}`, node);
              else cellRefs.current.delete(`${r}:${c}`);
            },
            tabIndex: isActive ? 0 : -1,
            "aria-label": d.aria,
            "aria-colindex": c + 1,
            onClick: () => {
              setActive({ r, c });
              if (!row.notYet) setOpened(row);
            },
            onFocus: (event) => {
              if (event.target !== event.currentTarget) return;
              setActive({ r, c });
              setFocused(true);
              showTip(r, c, event.currentTarget);
            },
            onBlur: () => setTip(null),
            onMouseEnter: (event) => {
              setHover({ r, c });
              showTip(r, c, event.currentTarget);
            },
            onMouseLeave: () => setHover(null),
            "data-step": tone?.step,
            "data-strong": tone?.strong ? "" : undefined,
            style: tone ? { "--tile-bg": tone.backgroundVar, "--tile-text": tone.textVar, color: tone.textVar } : undefined,
          };
          if (c === 0) {
            return (
              <th key={c} {...props} role="rowheader" scope="row" className="heatmap-measure">
                <HeatMapRowName
                  row={row}
                  group={group}
                  baseline={baseline}
                  coloured={has}
                  provisional={provisional}
                  spark={sparkSentence(row, columns)}
                  trend={sparkTrend(row, columns)}
                  months={columns.length}
                  manifest={manifest}
                />
              </th>
            );
          }
          if (c === trendCol) {
            return (
              <td key={c} {...props} role="gridcell" className="heatmap-trend">
                {d.spark && (
                  <span className="heatmap-spark-button">
                    <svg className="heatmap-spark" viewBox="0 0 64 20" width={room.phone ? 36 : 50} height="18" preserveAspectRatio="none" aria-hidden="true" focusable="false">
                      {d.spark.runs.map((pts) => (pts.includes(" ") ? <polyline key={pts} points={pts} /> : <circle key={pts} cx={pts.split(",")[0]} cy={pts.split(",")[1]} r="1" />))}
                      {d.spark.bridges.map((pts) => (
                        <polyline key={pts} points={pts} className="is-gap" />
                      ))}
                    </svg>
                  </span>
                )}
              </td>
            );
          }
          const kind = c === 1 ? "heatmap-latest" : c === 2 ? "heatmap-average" : "heatmap-month";
          const classes = [kind, tone ? "is-tile" : null, hotCol === c ? "is-col-hot" : null, c === 1 && !has ? "is-uncoloured" : null, d.gap ? "is-gap" : null].filter(Boolean).join(" ");
          return (
            <td key={c} {...props} role="gridcell" className={classes}>
              <span className="heatmap-tile">
                <span className="heatmap-value">
                  {d.text}
                  {c === 1 && DirIcon && <DirIcon className={`heatmap-dir is-${dir}`} size={13} strokeWidth={2} aria-hidden="true" />}
                </span>
                {c === 1 && (d.when || d.chip) && (
                  <span className="heatmap-when">
                    {d.when}
                    {d.chip && <span className="heatmap-chip">{d.chip}</span>}
                  </span>
                )}
              </span>
            </td>
          );
        })}
      </tr>
    );
  };

  return (
    <>
      <ChartCard
        id={`heatmap-${tab}`}
        title={title}
        icon="layers"
        summary={heatmapHeadline(data.groups, baseline)}
        controls={
          <ControlBar
            name={title}
            options={[
              {
                label: "Sort",
                value: sort,
                onChange: setSort,
                options: [
                  { value: "category", label: "By category" },
                  { value: "distance", label: "By distance from average" },
                  ...heatMapSorts,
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
                  { value: "on", label: "Shading on" },
                  { value: "off", label: "Shading off" },
                ],
              },
              ...(windows.length > 1
                ? [
                    {
                      label: "Advanced options",
                      icon: <SlidersHorizontal size={14} aria-hidden="true" className="control-bar-group-icon" />,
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
        download={{ filename: title.toLowerCase().replace(/[^a-z0-9]+/g, "-"), title, csv }}
        dates={{
          text: through ? `Data through ${through}` : null,
          series: ordered.map(({ row }) => row.series),
          stale: staleList(
            ordered.map(({ row }) => ({ id: row.series, label: displayLabel(row), status: row.status, release: row.release })),
            manifest,
          ),
        }}
        info={{
          shows: `Each measure's latest value, its ${bLabel} average and its last ${columns.length} months, shaded by how far each value sits from that average.`,
          read: [
            markedItem(<span className="heatmap-mark-scale" style={{ "--legend-bar": legendGradient() }} />, `Colour shows distance from the ${bLabel} average and whether that is better or worse: blue better, red worse, deeper further away. Each measure's info icon says which way counts as better.`),
            markedItem(<span className="heatmap-mark-scale" style={{ "--legend-bar": legendGradient("neutral") }} />, `Measures with no clear better direction (interest rates, house prices, pay before inflation) use teal above the ${bLabel} average and grey below it.`),
            markedItem(<span className="row-badge">P</span>, "P marks a provisional figure, which the publisher may revise."),
            markedItem(
              <span className="heatmap-mark-uncoloured">
                <NoBaselineMark size={11} />
              </span>,
              "A dashed tile and a crossed circle mark a row with no pre-2020 baseline: it is not coloured.",
            ),
            markedItem(<ArrowUpRight size={14} strokeWidth={2} />, "The arrow by the latest value shows its move since the reading before."),
          ],
          formula: (
            <div className="heatmap-formula">
              <p>
                <i>z</i> = (value − {bLabel} average) ÷ {bLabel} standard deviation
              </p>
              <DeviationScale label={bLabel} compact />
            </div>
          ),
          how: ["Quarterly values sit under the quarter's last month", "The colour deepens up to 3 SD either side"],
          caveats: [
            "Better or worse is a judgement on each measure's direction alone (higher GDP, lower inflation), not on its causes; measures where neither direction is clearly better use teal and grey",
            "Short baselines use the years available; rows with too few pre-2020 values aren't coloured",
            omitted.length ? `Not shown yet: ${omitted.map((g) => g.label).join(", ")}.${omittedReason}` : null,
          ],
        }}
      >
        <div className="chart-plot heatmap-plot" ref={plotRef} style={room.width ? { "--grid-view": `${room.width}px` } : undefined} onMouseLeave={() => setTip(null)}>
          <div className="heatmap-scroll" ref={scrollRef} onScroll={() => setTip(null)}>
            <table
              className={`heatmap-grid${show === "sd" ? " shows-sd" : ""}`}
              role="grid"
              aria-label={`${title}: heat map`}
              aria-describedby={`heatmap-legend-${tab}`}
              aria-rowcount={visible.length + 1}
              aria-colcount={width}
              onKeyDown={onKeyDown}
              style={{ width: cols.total, "--month-fs": `${cols.font}px` }}
            >
              <colgroup>
                <col style={{ width: cols.name }} />
                <col style={{ width: cols.latest }} />
                <col style={{ width: cols.average }} />
                {columns.map((col) => (
                  <col key={col} style={{ width: cols.month }} />
                ))}
                <col style={{ width: cols.trend }} />
              </colgroup>
              <thead>
                <tr role="row">
                  <th role="columnheader" scope="col" className="heatmap-measure">
                    Measure
                  </th>
                  <th role="columnheader" scope="col" className={`heatmap-latest${hotCol === 1 ? " is-hot" : ""}`}>
                    Latest
                  </th>
                  <th role="columnheader" scope="col" className={`heatmap-average${hotCol === 2 ? " is-hot" : ""}`} abbr={`${bLabel} average`}>
                    <span className="heatmap-head-year">Average</span>
                    <span className="heatmap-head-label">{bLabel}</span>
                  </th>
                  {months.map(({ period, month, year }, i) => {
                    const isLatest = i === months.length - 1;
                    const classes = ["heatmap-month", hotCol === FIXED + i ? "is-hot" : null, isLatest ? "is-latest" : null].filter(Boolean).join(" ");
                    return (
                      <th key={period} role="columnheader" scope="col" className={classes} abbr={formatPeriod(period)}>
                        <span className="heatmap-head-year" aria-hidden="true">
                          {year ?? ""}
                        </span>
                        <span className="heatmap-head-month" aria-hidden="true">
                          {month}
                          {isLatest && <span className="heatmap-head-dot" />}
                        </span>
                        <span className="policy-sr-only">
                          {formatPeriod(period)}
                          {isLatest ? ", latest month" : ""}
                        </span>
                      </th>
                    );
                  })}
                  <th role="columnheader" scope="col" className="heatmap-trend">
                    <span className="heatmap-head-year">{`${columns.length} months`}</span>
                    <span className="heatmap-head-label">History</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {sections.map(({ group, start, count, folded: isFolded }, i) => {
                  const rows = visible.slice(start, start + count).map((item, k) => renderRow(item, start + k));
                  if (!group) return rows;
                  const isExtra = extra.has(group.id);
                  const head = [];
                  if (isExtra && !extra.has(sections[i - 1]?.group?.id)) {
                    head.push(
                      <tr key="more" role="row" className="heatmap-more">
                        <th role="rowheader" scope="colgroup" colSpan={width} aria-colspan={width}>
                          <div className="heatmap-more-bar">
                            <span className="heatmap-more-title">
                              <ListPlus size={16} strokeWidth={1.75} aria-hidden="true" />
                              More detail
                            </span>{" "}
                            <span className="heatmap-group-count">{moreCount(sections.filter((s) => extra.has(s.group.id)))}</span>
                            <button type="button" className="heatmap-more-all" onClick={toggleExtra} data-export="skip">
                              {extraFolded ? <ChevronsUpDown size={14} strokeWidth={1.75} aria-hidden="true" /> : <ChevronsDownUp size={14} strokeWidth={1.75} aria-hidden="true" />}
                              {extraFolded ? "Open all" : "Close all"}
                              <span className="policy-sr-only"> detail groups</span>
                            </button>
                          </div>
                        </th>
                      </tr>,
                    );
                  }
                  const name = groupName(group, data.groups, extra);
                  if (group.tab) {
                    head.push(
                      <tr key={`g-${group.id}`} role="row" className="heatmap-group">
                        <th role="rowheader" scope="colgroup" colSpan={width} aria-colspan={width}>
                          <TabLink tab={group.tab} className="heatmap-group-bar is-link" aria-label={`${group.label}: open the tab`}>
                            <span className="heatmap-group-title">
                              <TitleIcon name={group.icon} size={14} className="heatmap-group-icon" />
                              <span className="heatmap-group-name">{name}</span>
                            </span>
                            <ChevronRight className="heatmap-group-go" size={16} strokeWidth={1.75} aria-hidden="true" data-export="skip" />
                          </TabLink>
                        </th>
                      </tr>,
                    );
                    return [...head, ...rows];
                  }
                  const GroupIcon = groupIcon(group);
                  return [
                    ...head,
                    <tr key={`g-${group.id}`} role="row" className={`heatmap-group${isFolded ? " is-folded" : ""}`}>
                      <th role="rowheader" scope="colgroup" colSpan={width} aria-colspan={width}>
                        <button type="button" className="heatmap-group-bar" aria-expanded={!isFolded} onClick={() => toggleGroup(group.id)}>
                          <span className="heatmap-group-title">
                            <span className="heatmap-group-icon" aria-hidden="true">
                              <GroupIcon size={14} strokeWidth={1.75} />
                            </span>
                            <span className="heatmap-group-name">{name}</span>
                          </span>{" "}
                          <span className="heatmap-group-count">{measures(group.rows.length)}</span>
                          {isFolded && groupTiles(group)}
                          <ChevronDown className="heatmap-group-chevron" size={16} strokeWidth={1.75} aria-hidden="true" data-export="skip" />
                        </button>
                      </th>
                    </tr>,
                    ...rows,
                  ];
                })}
              </tbody>
            </table>
          </div>
          {tip && (tip.text || visible[tip.r]) && (() => {
            const d = tip.text ? { tip: tip.text } : describe(visible[tip.r].row, tip.c);
            if (!d.tip && !d.detail) return null;
            return (
              <div className={`heatmap-tip${tip.below != null ? " is-below" : ""}`} style={{ left: tip.x, top: tip.below ?? tip.y }} aria-hidden="true" data-export="skip">
                {d.tip ? (
                  <>
                    <strong>{d.tip.title}</strong>
                    <span className="heatmap-tip-value">{d.tip.value}</span>
                    <span>{d.tip.average}</span>
                    {d.tip.z && <span>{d.tip.z} from it</span>}
                  </>
                ) : (
                  <span>{d.detail}</span>
                )}
              </div>
            );
          })()}
          <p id={`heatmap-legend-${tab}`} className="policy-sr-only">
            {usSpelling(legendSentence(baseline), country)} Use the arrow keys to move between cells, Home and End to reach a row's ends, and Enter to open a measure's history.
          </p>
          {/* The cell under the keyboard, read out; sighted users get its tip */}
          <p className="heatmap-detail policy-sr-only" aria-live="polite" data-export="skip">
            {detail ?? ""}
          </p>
          <LegendBox label="Heat map legend" className="heatmap-legend-box">
            <span className="heatmap-legend-scale">
              <DeviationScale label={bLabel} neutral={anyNeutral} />
              <span className="heatmap-hint" data-export="skip">
                <InfoTip label="Using the heat map" content={HEATMAP_HINT} />
              </span>
            </span>
            {(anyProvisional || anyUncoloured) && (
              <ul className="legend-items heatmap-legend-marks">
                {anyProvisional && (
                  <li>
                    <span className="legend-item">
                      <span className="row-badge" aria-hidden="true">
                        P
                      </span>
                      <span className="legend-label">Provisional</span>
                    </span>
                  </li>
                )}
                {anyUncoloured && (
                  <li>
                    <span className="legend-item">
                      <NoBaselineMark />
                      <span className="legend-label">{usSpelling("Not coloured: no pre-2020 baseline", country)}</span>
                    </span>
                  </li>
                )}
              </ul>
            )}
          </LegendBox>
        </div>
      </ChartCard>
      {opened && (
        <SeriesHistoryDialog
          seriesId={opened.series}
          title={labelWithTag(opened.label, rowTag(opened, registry))}
          good={opened.good}
          baseline={opened.baseline ?? null}
          icon={VIEW_BY_KEY[opened.homeTab ?? tab]?.icon ?? undefined}
          changeDecimals={opened.decimals}
          onClose={() => setOpened(null)}
        />
      )}
    </>
  );
}
