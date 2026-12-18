import { useState } from "react";
import { Bar, BarChart, CartesianGrid, Cell, Customized, Line, LineChart, ReferenceArea, ReferenceDot, ReferenceLine, ResponsiveContainer, XAxis, YAxis } from "recharts";
import { Tooltip } from "../ViewportTooltip";
import ChartTooltip, { TOOLTIP_PROPS } from "../ChartTooltip";
import LegendBox from "../legend/LegendBox";
import MonthYearTick, { MONTH_YEAR_HEIGHT } from "./MonthYearTick";
import { useChartText } from "../ChartCard";
import SelectedYearShade from "../SelectedYearShade";
import ChartUnitLabel, { UNIT_LABEL_TOP_MARGIN } from "../../utils/ChartUnitLabel";
import useElementWidth from "../../hooks/useElementWidth";
import {
  barShape,
  AXIS_LINE,
  AXIS_TITLE_STYLE,
  GRID_PROPS,
  TICK_STYLE,
  axisWidth,
  useNarrowViewport,
  CHART_COLOURS,
  ACTIVE_DOT,
  LINE_STYLE,
  LINE_WIDTH,
  fiscalYearTicks,
  HOVER_CURSOR,
  tickTextWidth,
} from "../../utils/chartTheme";
import { fyLabel } from "../../utils/format";
import { useCountry } from "../../utils/country";
import { gapLabel, gapNote, withBridges } from "../../utils/gaps";
import { periodKind } from "../../utils/periods";

// The year a thinned fiscal axis always labels, if any (the baseYear prop);
// with none it counts from the first year
const BASE_YEAR = null;

/** Lines on one chart differ in pattern as well as colour. */
export const dashOf = (s) => s.dash ?? (s.dashed ? "8 4" : undefined);

/** Legend items for a line chart's series (the legend and the exports). */
export const lineLegendItems = (series) =>
  series.filter((s) => !s.hidden).map((s) => ({ label: s.name, color: s.colour, type: "line", dash: dashOf(s) }));

/**
 * A legend item as LegendBox takes it ({key, label, colour, kind, dash}),
 * from either that shape or the older one ({label, color, type, dash,
 * muted}) the downloads still use.
 */
export function legendBoxItem(item, index = 0) {
  if (item.kind || item.colour) return { key: item.key ?? `${item.label}-${index}`, ...item };
  const kind = item.type === "line" ? (item.dash ? "dash" : "line") : item.type === "hollow" ? "hollow" : item.type === "dot" ? "dot" : "bar";
  return { key: item.key ?? `${item.label}-${index}`, label: item.label, title: item.title, colour: item.color, kind, dash: item.dash };
}

/**
 * A line chart's y axis fitted to its values with round ticks, not from
 * zero (zero only when `zero`, or when the values cross it): 80 to 100
 * for debt at 81% to 99%. About five intervals, at 1, 2 or 5 times a
 * power of ten.
 *
 * @param {number[]} values
 * @param {{zero?: boolean}} [options]
 * @returns {{domain: [number, number], ticks: number[]}}
 */
export function lineAxis(values, { zero = false } = {}) {
  const vals = values.filter((v) => v != null && Number.isFinite(v));
  if (!vals.length) return { domain: [0, 1], ticks: [0, 1] };
  let lo = Math.min(...vals);
  let hi = Math.max(...vals);
  if (zero) {
    lo = Math.min(0, lo);
    hi = Math.max(0, hi);
  }
  const span = Math.max(hi - lo, Math.abs(hi) * 0.02, 1e-9);
  // About five intervals: a step of at least a fifth of the span
  const raw = span / 5;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((m) => m * mag).find((candidate) => candidate >= raw * 0.999);
  const clean = (v) => Math.round(v * 1e9) / 1e9 || 0;
  const domain = [clean(Math.floor(lo / step + 1e-9) * step), clean(Math.ceil(hi / step - 1e-9) * step)];
  if (domain[1] - domain[0] < 1e-12) domain[1] = clean(domain[0] + step);
  const ticks = [];
  for (let v = domain[0]; v <= domain[1] + step * 1e-6; v += step) ticks.push(clean(v));
  return { domain, ticks };
}

/**
 * Tick labels without a trailing ".0" when every tick is whole ("10%",
 * not "10.0%"; "£50bn", not "£50.0bn").
 */
export function wholeTicks(ticks, format) {
  if (!ticks?.length || !ticks.every((t) => Number.isInteger(Math.round(t * 1e9) / 1e9))) return format;
  return (v) => String(format(v)).replace(/(\d)\.0+(?!\d)/g, "$1");
}

// Unit titles the ticks already carry ("10%", "£50bn"), so the chart
// leaves them off; an index's base ("Index, 2019 = 100") stays
const UNIT_ONLY = /^(per ?cent|percent|percentage points?|£ ?billion|£ ?million|£ ?bn|£)$/i;

/** The unit title above the plot, or null where the ticks already say it. */
export function unitTitle(yLabel, ticks, format) {
  if (!yLabel) return null;
  const sample = ticks?.length ? String(format(ticks.at(-1))) : "";
  return UNIT_ONLY.test(String(yLabel).trim()) && /[%£]|pp/.test(sample) ? null : yLabel;
}

// The plot's top margin with no unit title above it: room for half the
// top tick label
const BARE_TOP_MARGIN = 12;

// Room a two-level month tick needs (a month name and its gap), and a year label
const MONTH_TICK_WIDTH = 34;
const YEAR_TICK_WIDTH = 40;

const MONTH_PERIOD = /^(\d{4})-(\d{2})$/;
const QUARTER_PERIOD = /^(\d{4})-Q([1-4])$/;

/**
 * The x ticks of a monthly or quarterly axis at a plot width: two levels
 * (month, and the year where it changes: MonthYearTick) every 1, 2, 3 or
 * 6 months where they fit; otherwise each January alone, as the year,
 * thinned to every 2nd, 5th... year so labels never touch. Quarterly
 * rows take years only. Null for any other periods.
 *
 * @param {string[]} periods - The rows' periods, in order
 * @param {number} plotWidth - The plot's width in px (0 before it is measured)
 * @returns {{ticks: string[], twoLevel: boolean}|null}
 */
export function monthAxisTicks(periods, plotWidth) {
  const list = periods.map(String);
  const months = list.filter((p) => MONTH_PERIOD.test(p));
  const quarters = list.filter((p) => QUARTER_PERIOD.test(p));
  if (!months.length && !quarters.length) return null;
  const per = plotWidth > 0 ? plotWidth / Math.max(1, list.length) : 0;
  const gap = (ticks) => {
    let least = Infinity;
    for (let i = 1; i < ticks.length; i += 1) least = Math.min(least, (list.indexOf(ticks[i]) - list.indexOf(ticks[i - 1])) * per);
    return least;
  };
  if (months.length >= quarters.length && per > 0) {
    for (const step of [1, 2, 3, 6]) {
      const ticks = months.filter((p) => (Number(MONTH_PERIOD.exec(p)[2]) - 1) % step === 0);
      if (ticks.length >= 2 && ticks.length <= 14 && gap(ticks) >= MONTH_TICK_WIDTH) return { ticks, twoLevel: true };
    }
  }
  // Years only: each January (or first quarter; the rows' main kind where they mix)
  const starts = (months.length >= quarters.length ? months : quarters).filter((p) => /-(01|Q1)$/.test(p));
  const years = starts.length ? starts : [list[0]];
  if (!per) return { ticks: years, twoLevel: false };
  for (const every of [1, 2, 5, 10, 20]) {
    const ticks = years.filter((p) => Number(p.slice(0, 4)) % every === 0);
    const keep = ticks.length ? ticks : [years[0]];
    if (keep.length < 2 || gap(keep) >= YEAR_TICK_WIDTH) return { ticks: keep, twoLevel: false };
  }
  return { ticks: [years[0], years.at(-1)], twoLevel: false };
}

// Width a calendar-year tick needs; below it every other year is labelled
const SHORT_YEAR_TICK = 38;

/**
 * X-axis ticks that fit the plot. Fiscal years: full, short, or every
 * other. Other labels (calendar years): every one, or every nth.
 */
function xTicksFor({ width, data, xKey, yAxisWidth, fiscal, xFormat, base }) {
  const count = data.length;
  const perTick = count ? Math.max(0, width - yAxisWidth - 8) / count : 0;
  // Every year where they fit; else every second, third... so labels never touch
  if (!fiscal) return { tickFormatter: xFormat, interval: !width || perTick >= SHORT_YEAR_TICK ? 0 : Math.ceil(SHORT_YEAR_TICK / Math.max(1, perTick)) - 1 };
  // Fiscal years: always the full "2027-28", thinned to every second or
  // third year (keeping the first, the last and the base year) where the
  // plot is too narrow for all of them
  const years = data.map((d) => d[xKey]);
  const plotWidth = width ? Math.max(0, width - yAxisWidth - MARGIN.right) : 0;
  return { tickFormatter: fyLabel, ticks: fiscalYearTicks(years, plotWidth, { base }), interval: 0 };
}

/**
 * The y axis's width from its widest tick label, measured in the page's
 * font ("−£250bn" is wider than its characters suggest), plus the gap to
 * the plot: no tick label is ever clipped ("10.0%" read as "0.0%"). The
 * unit sits in the ticks or above the plot, so no gutter for a title.
 */
export function tickWidth(ticks, format = String) {
  const list = ticks?.length ? ticks : [0];
  const widest = Math.max(...list.map((tick) => tickTextWidth(String(format(tick)), 12)), axisWidth(list, format, { title: false }) - 10);
  return Math.ceil(widest) + 14;
}

// The plot's least height. Room for an x-axis title is kept only when a
// chart has one, so the legend sits 12-16px under the axis.
const X_AXIS_HEIGHT = 26;
const X_TITLE_HEIGHT = 18;
// Shorter on a phone, where the forecast charts stack ten deep
const plotHeight = (narrow) => (narrow ? 210 : 300);
// Room for the unit label above the plot, and for the last x tick at the right
const MARGIN = { top: UNIT_LABEL_TOP_MARGIN, right: 30, left: 0, bottom: 0 };

/**
 * The card rows a chart fills: the plot, then its legend (each its own
 * row, so two cards side by side keep them level). The plot
 * is at least `height` tall and fills its row, so beside a taller plot
 * (a dot plot with many rows) its x axis still sits on the same line.
 */
/**
 * A light-to-dark key for many ordered groups ("Lowest income → Highest
 * income"), in place of a swatch per group.
 */
function RampLegend({ ramp }) {
  return (
    <div className="ls-ramp-legend">
      <span>{ramp.from}</span>
      <span
        className="ls-ramp-bar"
        aria-hidden="true"
        style={{ background: `linear-gradient(to right, ${ramp.colours.join(", ")})` }}
      />
      <span>{ramp.to}</span>
    </div>
  );
}

/** One bar's tooltip: "2031-32 · 15th of 20 (70th–75th percentile)" and its value. */
function BarTooltip({ active, payload, describe }) {
  if (!active || !payload?.length) return null;
  const entry = payload[0];
  const { label, value, colour } = describe(String(entry.dataKey), entry.payload);
  return (
    <div className="chart-tooltip">
      <p className="chart-tooltip-label">{label}</p>
      <div className="chart-tooltip-row">
        <span className="chart-tooltip-swatch" style={{ background: colour ?? entry.color }} />
        <span className="chart-tooltip-value">{value}</span>
      </div>
    </div>
  );
}

// The year panel's width
const YEAR_PANEL_WIDTH = 240;

/**
 * Every group's value for the hovered year, as one compact list: a dot
 * from the ramp, the group's plain name, a small bar for its size and
 * sign, and the value; the largest gain and loss bold, the hovered bar's
 * row marked. The years in the title never break.
 */
function YearPanel({ active, payload, describe, hoveredKey }) {
  if (!active || !payload?.length) return null;
  const { year, title, items } = describe(payload[0].payload);
  const values = items.map((item) => item.value).filter(Number.isFinite);
  const max = Math.max(...values);
  const min = Math.min(...values);
  const scale = Math.max(Math.abs(max), Math.abs(min)) || 1;
  return (
    <div className="chart-tooltip ls-year-panel" style={{ width: YEAR_PANEL_WIDTH }}>
      <p className="chart-tooltip-label">
        <span className="ls-nowrap">{year}</span>, {title}
      </p>
      <ul className="ls-year-panel-list">
        {items.map((item) => {
          const v = Number.isFinite(item.value) ? item.value : 0;
          const width = `${(Math.abs(v) / scale) * 50}%`;
          return (
            <li
              key={item.key}
              className={item.key === hoveredKey ? "is-hovered" : undefined}
              style={{ fontWeight: (item.value === max && max > 0) || (item.value === min && min < 0) || item.key === hoveredKey ? 700 : 400 }}
            >
              <span className="ls-year-panel-dot" style={{ background: item.colour }} />
              <span className="ls-year-panel-group">{item.label}</span>
              <span className="ls-year-panel-track" aria-hidden="true">
                <span
                  className="ls-year-panel-bar"
                  style={{ width, background: item.colour, [v < 0 ? "right" : "left"]: "50%" }}
                />
              </span>
              <span className="ls-year-panel-value">{item.text}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export function ChartRows({ plotRef, children, legendItems, height, legendNote = null, ramp = null, legend = true, keyContent = null, label = null }) {
  // The plot as one image, named by the card's title and headline (the
  // table view has the values); `label` replaces it
  const fromCard = useChartText();
  const text = label ?? fromCard;
  const items = (legendItems ?? []).map(legendBoxItem);
  return (
    <>
      <div className="chart-plot ls-plot-fill" ref={plotRef} style={{ minHeight: height }}>
        <div className="ls-plot-canvas" role={text ? "img" : undefined} aria-label={text ?? undefined}>
          {children}
        </div>
      </div>
      {/* The card's own chips (SeriesToggle: a LegendBox) under the plot, as its key */}
      {keyContent && <div className="chart-legend">{keyContent}</div>}
      {/* One legend for every chart: a LegendBox centred under the plot */}
      {legend && !keyContent && (items.length > 0 || ramp || legendNote) && (
        <div className="chart-legend">
          <LegendBox items={ramp ? [] : items}>
            {ramp && <RampLegend ramp={ramp} />}
            {/* A line on what the chart leaves out, under the key */}
            {legendNote && <p className="ls-legend-note">{legendNote}</p>}
          </LegendBox>
        </div>
      )}
    </>
  );
}

/** The area between two of a chart's lines. */
function GapShade({ formattedGraphicalItems = [], keys }) {
  const [upper, lower] = keys.map((key) => formattedGraphicalItems.find((g) => g.item?.props?.dataKey === key)?.props?.points ?? []);
  const at = (p) => p.x != null && p.y != null;
  if (!upper.some(at) || !lower.some(at)) return null;
  const points = [...upper.filter(at), ...lower.filter(at).reverse()].map((p) => `${p.x},${p.y}`).join(" ");
  return <polygon points={points} fill={CHART_COLOURS.highlight} fillOpacity={0.14} stroke="none" />;
}

/** Every label where each has room (40px), else every second, third, counted from the last. */
function spacedTicks(ticks, width) {
  const every = width > 0 ? Math.max(1, Math.ceil((ticks.length * 40) / width)) : 1;
  return ticks.filter((_, i) => (ticks.length - 1 - i) % every === 0);
}

/** A hollow-edged diamond: a figure for the whole year, not a point on a line. */
function DiamondMark({ cx, cy, fill }) {
  return <path d={`M${cx} ${cy - 7}L${cx + 7} ${cy}L${cx} ${cy + 7}L${cx - 7} ${cy}Z`} fill={fill} stroke={CHART_COLOURS.surface} strokeWidth={2} />;
}

/** A mark's words: over, under or beside it, or well over it and ending at it (at the plot's right edge). */
function MarkLabel({ viewBox, mark }) {
  const x = viewBox.x + viewBox.width / 2;
  const y = viewBox.y + viewBox.height / 2;
  const props = {
    top: { x, y: y - 12, textAnchor: "middle" },
    right: { x: x + 10, y: y + 4, textAnchor: "start" },
    bottom: { x: x + 4, y: y + 22, textAnchor: "start" },
    topEnd: { x: x + 6, y: y - (mark.near ? 12 : 22), textAnchor: "end" },
    bottomEnd: { x: x + 6, y: y + (mark.far ? Math.max(40, Math.min(92, 26000 / Math.max(1, viewBox.x))) : 24), textAnchor: "end" },
  }[mark.place ?? "top"];
  return (
    <text {...props} fill={mark.text ?? mark.colour} fontSize={13} fontWeight={600} stroke={CHART_COLOURS.surface} strokeWidth={4} paintOrder="stroke">
      {mark.label}
    </text>
  );
}

/**
 * The one label over a chart's breaks ("No Oct 2025 data: government
 * shutdown"), at the latest break: at the plot's top or foot (gapPlace),
 * running away from the nearer side.
 */
function GapLabel({ viewBox, text, place, plotRight }) {
  if (!viewBox) return null;
  const x = viewBox.x;
  const end = (plotRight ?? x + 300) - x < 260;
  const y = place === "bottom" ? viewBox.y + viewBox.height - 8 : viewBox.y + 14;
  return (
    <g className="chart-gap-label">
      <line x1={x} x2={x} y1={y - 10} y2={y + 2} stroke={CHART_COLOURS.tick} strokeWidth={1} strokeDasharray="2 2" />
      <text x={end ? x - 6 : x + 6} y={y} textAnchor={end ? "end" : "start"} fontSize={12} fill={CHART_COLOURS.obrText} stroke={CHART_COLOURS.surface} strokeWidth={4} paintOrder="stroke">
        {text}
      </text>
    </g>
  );
}

/** A small dotted mark over an earlier break, where the one label is elsewhere. */
function GapTick({ viewBox, place }) {
  if (!viewBox) return null;
  const y = place === "bottom" ? viewBox.y + viewBox.height - 18 : viewBox.y + 4;
  return <line x1={viewBox.x} x2={viewBox.x} y1={y} y2={y + 12} stroke={CHART_COLOURS.tick} strokeWidth={1} strokeDasharray="2 2" />;
}

/**
 * Where a break's label goes: along the plot's top, or its foot, whichever
 * the lines leave clear over the label's own width (it runs left from the
 * break near the right edge, right from it otherwise). `taken`: values of
 * reference lines and labelled marks, which count double.
 */
export function gapPlace({ rows }, period, xKey, lines, domain, text, plotWidth, taken = []) {
  const i = rows.findIndex((r) => r[xKey] === period);
  if (!Array.isArray(domain) || i < 0) return "top";
  const per = plotWidth > 0 ? plotWidth / Math.max(1, rows.length) : 8;
  const span = Math.ceil((tickTextWidth(text, 12) + 12) / per);
  const leftward = plotWidth > 0 ? plotWidth - i * per < 260 : true;
  const near = rows
    .slice(leftward ? Math.max(0, i - span) : i, leftward ? i + 2 : i + span + 1)
    .flatMap((r) => lines.map((s) => r[s.key]))
    .filter((v) => v != null && Number.isFinite(v));
  near.push(...taken, ...taken);
  const range = domain[1] - domain[0] || 1;
  const topHits = near.filter((v) => v > domain[1] - range * 0.12).length;
  const footHits = near.filter((v) => v < domain[0] + range * 0.12).length;
  return footHits < topHits ? "bottom" : "top";
}

/**
 * Line chart in the dashboard's chart theme: light horizontal grid, the
 * unit in the ticks (or an index's base above the plot), straight
 * segments between the points, the shared tooltip, and one LegendBox in
 * the card's row below the plot.
 *
 * series: [{ key, name, colour, dash?, dashed?, hidden?, width? }].
 * Hidden series are not drawn; width (default 2.5) emphasises a line.
 * forecastOf names the line a forecast continues: drawn lighter, it takes
 * that line's focus and hover, and the tooltip leaves it out where the
 * line itself has a value (the month they join). opacity lightens a line.
 */
export function HistoryChart({
  data,
  series,
  xKey = "year",
  xFormat = fyLabel,
  yFormat = (v) => v,
  tooltipFormat = yFormat,
  showPlus = false,
  // A title under the x axis (as HistoryBarChart's), e.g. "Calendar year"
  xLabel,
  yLabel,
  yDomain: domainGiven,
  yTicks: ticksGiven,
  baseYear = BASE_YEAR,
  // [from, to]: the years a card's sentence compares, shaded on the chart
  highlight = null,
  // False where the card's own chips (SeriesToggle) are the key
  legend = true,
  // The key of a line to bring forward (a hovered chip); the others fade
  focusKey = null,
  // The card's line chips (SeriesToggle), drawn under the plot as its key
  keyContent = null,
  // The x values to label, in place of every one (e.g. each January of a
  // monthly series); labelled with xTickFormat, the tooltip with xFormat
  xTickValues = null,
  xTickFormat = xFormat,
  // (key|null) => void: hovering a line (a wide invisible band along it)
  // names it, so the card can bring it forward as a chip does
  onLineHover = null,
  // { from, to, label }: the x values of a forecast period, shaded and
  // labelled (e.g. "OBR forecast")
  forecastRegion = null,
  // [{ y, label }]: horizontal reference lines (a target), dashed and labelled
  referenceLines = [],
  // The label of a shaded `highlight` band ("2016-19 average period")
  highlightLabel = null,
  // Monthly or quarterly rows ("2026-03", "2026-Q1"): two-level month and
  // year ticks where they fit, else years only (monthAxisTicks); in place
  // of xTickValues
  monthAxis = false,
  // [{ key, x, y, label, colour, text, place: "top"|"bottom"|"right"|"topEnd"|"bottomEnd", shape? }]:
  // single labelled points (a line's end, a year's forecast); falsy skipped
  marks = [],
  // [upper, lower]: two drawn lines' keys, the gap between them shaded
  fillBetween = null,
  // One of a card's stacked panels: the plot alone at this height (the card
  // draws the rows and the key), its x labels hidden where `hideXAxis`
  panelHeight = null,
  hideXAxis = false,
  // (row) => lines under the tooltip's values (amounts behind an index)
  tooltipNote = null,
}) {
  const narrow = useNarrowViewport();
  const country = useCountry();
  const [ref, width] = useElementWidth();
  const visible = series.filter((s) => !s.hidden);
  // Breaks in a monthly or quarterly line: joined by a dotted line, one label
  const periodic = ["month", "quarter"].includes(periodKind(data[0]?.[xKey]));
  const bridged = periodic ? withBridges(data, visible, xKey) : { rows: data, bridges: [], periods: [] };
  const gapAt = bridged.periods.at(-1);
  const singles = new Set(visible.filter((s) => data.filter((d) => d[s.key] != null).length === 1).map((s) => s.key));
  const gapSet = new Set(bridged.periods);
  // A forecast line's focus is its outturn line's; `group` joins other
  // lines of one series (two forecasts of it) without forecastOf's tooltip rule
  const groupOf = (s) => s.group ?? s.forecastOf ?? s.key;
  const forecastOf = new Map(visible.filter((s) => s.forecastOf).map((s) => [s.key, s.forecastOf]));
  // Rows key years by their start (2028) or as "2028-29"; match either
  const asKey = (fy) => (typeof data[0]?.[xKey] === "number" ? Number(String(fy).slice(0, 4)) : fy);
  const band = highlight ? highlight.map(asKey) : null;
  const shaded = band && data.some((d) => d[xKey] === band[0]) && data.some((d) => d[xKey] === band[1]);
  // A target on the plot's foot: one more step under it, for its label
  const step = ticksGiven?.length > 1 ? ticksGiven[1] - ticksGiven[0] : 0;
  const under = step > 0 && Array.isArray(domainGiven) && referenceLines.some((line) => line.y <= ticksGiven[0]);
  const foot = under ? Math.round((ticksGiven[0] - step) * 1e9) / 1e9 || 0 : null;
  const yTicks = under ? [foot, ...ticksGiven] : ticksGiven;
  const yDomain = under ? [foot, domainGiven[1]] : domainGiven;
  const yTickFormat = wholeTicks(yTicks, yFormat);
  const yWidth = tickWidth(yTicks, yTickFormat);
  const title = unitTitle(yLabel, yTicks, yTickFormat);
  // A narrow plot takes the short words; the tooltip and caveats keep the reason
  const gapPlot = Math.max(0, width - yWidth - MARGIN.right);
  const fullGap = gapLabel(bridged.periods, country);
  const gapText = fullGap && gapPlot && tickTextWidth(fullGap, 12) > gapPlot * 0.6 ? gapLabel(bridged.periods, country, { short: true }) : fullGap;
  const taken = [...referenceLines.map((line) => line.y), ...marks.filter(Boolean).map((m) => m.y)];
  const gapSide = gapText ? gapPlace(bridged, gapAt, xKey, visible, yDomain, gapText, gapPlot, taken) : null;
  const months = monthAxis ? monthAxisTicks(data.map((d) => d[xKey]), Math.max(0, width - yWidth - MARGIN.right - 16)) : null;
  const xTicks = months
    ? months.twoLevel
      ? { ticks: months.ticks, interval: 0, tick: <MonthYearTick ticks={months.ticks} />, height: MONTH_YEAR_HEIGHT }
      : { ticks: months.ticks, interval: 0, tickFormatter: (p) => String(p).slice(0, 4) }
    : xTickValues
      ? { ticks: spacedTicks(xTickValues, width - yWidth - MARGIN.right), tickFormatter: xTickFormat, interval: 0 }
      : xTicksFor({ width, data, xKey, yAxisWidth: yWidth, fiscal: xFormat === fyLabel, xFormat, base: baseYear });

  const plot = (
    <ResponsiveContainer width="100%" height="100%">
      <LineChart data={bridged.rows} margin={title ? MARGIN : { ...MARGIN, top: BARE_TOP_MARGIN }}>
        <CartesianGrid {...GRID_PROPS} />
        <XAxis
          dataKey={xKey}
          tick={TICK_STYLE}
          axisLine={AXIS_LINE}
          tickLine={false}
          height={X_AXIS_HEIGHT + (xLabel ? X_TITLE_HEIGHT : 0)}
          label={xLabel ? { value: xLabel, position: "insideBottom", offset: 4, style: AXIS_TITLE_STYLE } : undefined}
          // The first year clear of the y axis's 0 label
          padding={{ left: 12, right: 4 }}
          tickMargin={6}
          {...xTicks}
          {...(hideXAxis ? { tick: false, height: 6 } : {})}
        />
        <YAxis
          domain={yDomain}
          ticks={yTicks}
          tickFormatter={yTickFormat}
          tick={TICK_STYLE}
          axisLine={false}
          tickLine={false}
          width={yWidth}
          allowDecimals
        />
        <Tooltip
          {...TOOLTIP_PROPS}
          // The lines' hover bands (onLineHover) are not series to list
          content={(props) => (
            <ChartTooltip
              {...props}
              payload={props.payload?.filter(
                (p) => p.type !== "none" && !(forecastOf.has(p.dataKey) && p.payload?.[forecastOf.get(p.dataKey)] != null),
              )}
              format={tooltipFormat}
              labelFormat={xFormat}
              grouped={false}
              showPlus={showPlus}
              labelNote={gapSet.has(props.label) ? gapNote(props.label, country) : null}
              note={tooltipNote ?? undefined}
            />
          )}
        />
        {shaded && (
          <ReferenceArea
            x1={band[0]}
            x2={band[1]}
            fill={CHART_COLOURS.highlightBand}
            fillOpacity={0.7}
            stroke="none"
            ifOverflow="extendDomain"
            label={
              highlightLabel
                ? { value: highlightLabel, position: "insideTopLeft", offset: 6, fill: CHART_COLOURS.tick, fontSize: 12 }
                : undefined
            }
          />
        )}
        {referenceLines.map((line) => (
          <ReferenceLine
            key={`ref-${line.y}`}
            y={line.y}
            stroke={CHART_COLOURS.reference}
            strokeDasharray="4 4"
            strokeWidth={1.5}
            ifOverflow="extendDomain"
            label={{ value: line.label, position: "insideTopRight", fill: CHART_COLOURS.obrText, fontSize: 12 }}
          />
        ))}
        {forecastRegion && data.some((d) => d[xKey] === forecastRegion.from) && (
          <ReferenceArea
            x1={forecastRegion.from}
            x2={forecastRegion.to}
            fill={CHART_COLOURS.mutedFill}
            fillOpacity={0.8}
            stroke="none"
            label={forecastRegion.label && { value: forecastRegion.label, position: forecastRegion.position ?? "insideTopLeft", offset: 6, fill: CHART_COLOURS.obrText, fontSize: 12, fontWeight: 600 }}
          />
        )}
        {/* The focused line drawn last, over the others */}
        {[...visible.filter((s) => groupOf(s) !== focusKey), ...visible.filter((s) => groupOf(s) === focusKey)].map((s) => (
          <Line
            key={s.key}
            {...LINE_STYLE}
            dataKey={s.key}
            name={s.name}
            stroke={s.colour}
            strokeWidth={focusKey === groupOf(s) ? (s.width ?? LINE_WIDTH) + 1 : s.width ?? LINE_WIDTH}
            strokeOpacity={(focusKey && focusKey !== groupOf(s) ? 0.2 : 1) * (s.opacity ?? 1)}
            strokeDasharray={dashOf(s)}
            // No point markers; a line with one value keeps its dot, so it shows
            dot={singles.has(s.key) ? { r: 3.5, fill: s.colour, stroke: s.colour } : false}
            activeDot={ACTIVE_DOT}
            // A quarterly line among monthly ones has a value every third
            // row: it joins across the months between
            connectNulls={Boolean(s.connect)}
            isAnimationActive={false}
          />
        ))}
        {/* Each break joined by a thin dotted line in its line's colour: no value drawn */}
        {bridged.bridges.map((b) => {
          const s = visible.find((line) => line.key === b.of);
          return (
            <Line
              key={b.key}
              type="linear"
              dataKey={b.key}
              stroke={s.colour}
              strokeWidth={1.5}
              strokeOpacity={(focusKey && focusKey !== groupOf(s) ? 0.2 : 0.6) * (s.opacity ?? 1)}
              strokeDasharray="2 3"
              dot={false}
              activeDot={false}
              tooltipType="none"
              legendType="none"
              connectNulls
              isAnimationActive={false}
              className="chart-gap-bridge"
            />
          );
        })}
        {gapText && (
          <ReferenceLine x={gapAt} stroke="none" ifOverflow="hidden" label={<GapLabel text={gapText} place={gapSide} plotRight={width ? width - MARGIN.right : null} />} />
        )}
        {bridged.periods.slice(0, -1).map((p) => (
          <ReferenceLine key={`gap-${p}`} x={p} stroke="none" ifOverflow="hidden" label={<GapTick place={gapSide === "top" ? "bottom" : "top"} />} />
        ))}
        {fillBetween && <Customized component={<GapShade keys={fillBetween} />} />}
        {marks.filter(Boolean).map((m) => (
          <ReferenceDot
            key={`mark-${m.key}`}
            x={m.x}
            y={m.y}
            r={5}
            fill={m.colour}
            stroke={CHART_COLOURS.surface}
            strokeWidth={2}
            ifOverflow="extendDomain"
            shape={m.shape === "diamond" ? <DiamondMark /> : undefined}
            label={<MarkLabel mark={m} />}
          />
        ))}
        {onLineHover &&
          visible.map((s) => (
            <Line
              key={`${s.key}-hit`}
              type="linear"
              dataKey={s.key}
              stroke="transparent"
              strokeWidth={14}
              dot={false}
              activeDot={false}
              tooltipType="none"
              legendType="none"
              connectNulls={Boolean(s.connect)}
              isAnimationActive={false}
              onMouseEnter={() => onLineHover(groupOf(s))}
              onMouseLeave={() => onLineHover(null)}
            />
          ))}
        {title && <Customized component={<ChartUnitLabel text={title} horizontal />} />}
      </LineChart>
    </ResponsiveContainer>
  );
  if (panelHeight) {
    return (
      <div className="ls-panel" ref={ref} style={{ height: panelHeight }}>
        {plot}
      </div>
    );
  }
  return (
    <ChartRows plotRef={ref} legendItems={lineLegendItems(visible)} height={plotHeight(narrow)} legend={legend} keyContent={keyContent}>
      {plot}
    </ChartRows>
  );
}

/**
 * Bar chart in the same theme. Bars stack when `stacked`; with
 * `signColours` a single series is coloured by sign, with `cellColours`
 * (one per row) a single series is coloured by category, and
 * `legendItems` names the colours. Several series side by side are
 * grouped bars; `barGap` and `maxBarSize` set their spacing.
 */
export function HistoryBarChart({
  data,
  series,
  xKey = "year",
  xFormat = fyLabel,
  xLabel,
  yFormat = (v) => v,
  tooltipFormat = yFormat,
  showPlus = false,
  yLabel,
  yDomain,
  yTicks,
  stacked = false,
  signColours = null,
  legendItems,
  baseYear = BASE_YEAR,
  cellColours = null,
  barGap = 4,
  barCategoryGap = "20%",
  maxBarSize = 56,
  tooltipLabelFormat = null,
  legendNote = null,
  // { colours, from, to }: a light-to-dark key in place of the swatches
  ramp = null,
  // (seriesKey, row) => { label, value, colour? }: a tooltip for the one
  // bar hovered (its series dimmed others), in place of the year's list
  describeBar = null,
  // (row) => { title, items: [{ key, label, value, text, colour }] }: on
  // hovering a year, every group's value in a compact panel beside the
  // year's band (below the plot on a phone); in place of describeBar
  describeYear = null,
  // The x value of the header-selected year's category, shaded (SelectedYearShade)
  selectedX = null,
}) {
  const narrow = useNarrowViewport();
  const [hovered, setHovered] = useState(null);
  // The hovered year's index, to place the year panel beside its band
  const [activeIndex, setActiveIndex] = useState(null);
  const [ref, width] = useElementWidth();
  const yTickFormat = wholeTicks(yTicks, yFormat);
  const yWidth = tickWidth(yTicks, yTickFormat);
  const title = unitTitle(yLabel, yTicks, yTickFormat);
  const xTicks = xTicksFor({ width, data, xKey, yAxisWidth: yWidth, fiscal: xFormat === fyLabel, xFormat, base: baseYear });
  const items = legendItems ?? series.map((s) => ({ label: s.name, color: s.colour }));
  // The year panel's place: under the plot, so it never covers a bar,
  // starting at the hovered year's band and kept inside the card
  const yearPanelPosition = (index) => {
    const y = plotHeight(narrow) - 8;
    if (index == null || !width || !data.length) return { x: 0, y };
    const left = yWidth + MARGIN.left;
    const band = Math.max(0, width - left - MARGIN.right) / data.length;
    const start = left + Number(index) * band;
    return { x: Math.max(0, Math.min(start, width - YEAR_PANEL_WIDTH)), y };
  };

  return (
    <ChartRows plotRef={ref} legendItems={items} height={plotHeight(narrow)} legendNote={legendNote} ramp={ramp}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart
          data={data}
          margin={title ? MARGIN : { ...MARGIN, top: BARE_TOP_MARGIN }}
          barCategoryGap={barCategoryGap}
          barGap={barGap}
          onMouseMove={describeYear ? (state) => setActiveIndex(state?.activeTooltipIndex ?? null) : undefined}
          onMouseLeave={describeYear ? () => setActiveIndex(null) : undefined}
        >
          <CartesianGrid {...GRID_PROPS} />
          <XAxis
            dataKey={xKey}
            tick={TICK_STYLE}
            axisLine={AXIS_LINE}
            tickLine={false}
            {...xTicks}
            height={X_AXIS_HEIGHT + (xLabel ? X_TITLE_HEIGHT : 0)}
            label={xLabel ? { value: xLabel, position: "insideBottom", offset: 4, style: AXIS_TITLE_STYLE } : undefined}
          />
          <YAxis
            domain={yDomain}
            ticks={yTicks}
            tickFormatter={yTickFormat}
            tick={TICK_STYLE}
            axisLine={false}
            tickLine={false}
            width={yWidth}
            allowDecimals
          />
          {/* The header-selected year, shaded; nothing when it is not a category here */}
          {selectedX != null && <Customized component={<SelectedYearShade value={selectedX} />} />}
          <ReferenceLine y={0} stroke={CHART_COLOURS.zeroLine} strokeWidth={1} />
          {describeYear ? (
            // Under the plot on every width, so it never covers a bar
            <Tooltip
              {...TOOLTIP_PROPS}
              cursor={false}
              position={yearPanelPosition(activeIndex)}
              allowEscapeViewBox={{ x: false, y: true }}
              content={<YearPanel describe={describeYear} hoveredKey={hovered?.key} />}
            />
          ) : describeBar ? (
            // Beside the bar, never over the year's other bars
            <Tooltip
              {...TOOLTIP_PROPS}
              shared={false}
              cursor={false}
              offset={16}
              // On a phone, under the plot, so it never covers the bars
              {...(narrow ? { position: { x: 0, y: plotHeight(narrow) - 8 }, allowEscapeViewBox: { x: false, y: true } } : {})}
              content={<BarTooltip describe={describeBar} />}
            />
          ) : (
            <Tooltip
              {...TOOLTIP_PROPS}
              cursor={HOVER_CURSOR}
              content={<ChartTooltip format={tooltipFormat} labelFormat={tooltipLabelFormat ?? xFormat} grouped={false} showPlus={showPlus} />}
            />
          )}
          {series.map((s) => (
            <Bar
              key={s.key}
              dataKey={s.key}
              name={s.name}
              fill={s.colour}
              onMouseEnter={describeBar || describeYear ? (_, index) => setHovered({ key: s.key, index }) : undefined}
              onMouseLeave={describeBar || describeYear ? () => setHovered(null) : undefined}
              stackId={stacked ? "stack" : undefined}
              shape={barShape(stacked ? series.map((item) => item.key) : [s.key])}
              maxBarSize={maxBarSize}
              isAnimationActive={false}
            >
              {cellColours && data.map((d, i) => <Cell key={i} fill={cellColours[i]} />)}
              {/* The hovered bar stays full, every other bar dims */}
              {(describeBar || describeYear) &&
                !cellColours &&
                data.map((d, i) => (
                  <Cell key={i} fill={s.colour} fillOpacity={hovered && (hovered.key !== s.key || hovered.index !== i) ? 0.3 : 1} />
                ))}
              {signColours &&
                data.map((d, i) => (
                  <Cell key={i} fill={(d[s.key] ?? 0) < 0 ? signColours.negative : signColours.positive} />
                ))}
            </Bar>
          ))}
          {title && <Customized component={<ChartUnitLabel text={title} horizontal />} />}
        </BarChart>
      </ResponsiveContainer>
    </ChartRows>
  );
}
