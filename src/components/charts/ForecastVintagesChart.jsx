import { useEffect, useId, useMemo, useState } from "react";
import { CartesianGrid, Customized, Line, LineChart, ResponsiveContainer, XAxis, YAxis } from "recharts";
import ChartCard from "../ChartCard";
import ControlBar from "../ControlBar";
import { markedItem } from "../InfoSections";
import ViewToggle from "../ViewToggle";
import CardState from "../cards/CardState";
import VintageSlider from "./VintageSlider";
import { ChartRows, lineAxis, tickWidth } from "./HistoryChart";
import { Tooltip } from "../ViewportTooltip";
import { TOOLTIP_PROPS } from "../ChartTooltip";
import ChartUnitLabel, { UNIT_LABEL_TOP_MARGIN } from "../../utils/ChartUnitLabel";
import useDataFile from "../../hooks/useDataFile";
import useElementWidth from "../../hooks/useElementWidth";
import { FILES, PARSE, asIndex } from "../../utils/dataContract";
import { buildChartCsv } from "../../utils/chartCsv";
import { AXIS_LINE, CHART_COLOURS, GRID_PROPS, TICK_STYLE, tickDecimals, useNarrowViewport, ACTIVE_DOT, LINE_STYLE, LINE_WIDTH } from "../../utils/chartTheme";
import { useReleases } from "../../utils/releases";
import { useCountry } from "../../utils/country";
import {
  FIRST_RELEASE_SOURCE,
  OUTTURN_BASES,
  OUTTURN_SERIES,
  SO_FAR_SERIES,
  VINTAGE_RANGES,
  asFirstRelease,
  hasFirstRelease,
  levelHeadline,
  parseVintages,
  soFarAsIndex,
  vintageRows,
  vintageStarts,
  vintagesHeadline,
  vintagesInRange,
  vintagesMethod,
  yearSoFar,
} from "../../utils/vintages";
import { formatValue, unitWords } from "../../utils/values";
import { formatPeriod } from "../../utils/periods";
import "./ForecastVintagesChart.css";

// Room for the index's base above the plot; none for a unit the ticks carry
/** Whether a unit is money (£ or $ billion): its axis starts at zero, its values have no decimals. */
const isMoney = (unit) => unit === "gbp_bn" || unit === "usd_bn";

const MARGIN = { top: UNIT_LABEL_TOP_MARGIN, right: 24, left: 0, bottom: 0 };
const BARE_MARGIN = { ...MARGIN, top: 14 };

// The data's licence: the OBR's and ONS's figures are all Open Government Licence
const LICENCE = "OGL-UK-3.0";

/** The outturn note: the file's own, else a neutral line. */
export function outturnSubtitle(file, measure) {
  if (file?.outturn_note) return file.outturn_note;
  return `Outturn is the latest ONS estimate of ${measure}, which can differ from the figures available when each forecast was made.`;
}

// The measure in the headline, by variable: "OBR forecasts of next year's unemployment…"
const HEADLINE_NOUN = { cpi: "CPI inflation", unemployment: "unemployment", gdp: "GDP growth", psnb: "borrowing" };

/** The measure as the headline names it ("unemployment"), from the card. */
export const headlineNoun = (card) => HEADLINE_NOUN[card.variable] ?? String(card.measure ?? "").replace(/^the\s+/i, "");

// How the year so far is worked out, by variable (SO_FAR_SERIES)
const SO_FAR_HOW = {
  cpi: "the change in the average CPI index over the months so far on the same months a year earlier",
  unemployment: "the average of the calendar quarters so far",
  gdp: "real GDP over the quarters so far on the same quarters a year earlier",
  gdp_level: "real GDP over the quarters so far, at an annual rate",
};

// The chosen forecast's dash: long and short, so it differs from the
// latest (solid) and the earlier ones (short grey dashes) by more than shade
export const CHOSEN_DASH = "9 3 2 3";
export const EARLIER_DASH = "4 3";

// The pandemic years, whose swings would set the scale for every other year
const PANDEMIC = { calendar: ["2020", "2021"], fiscal: ["2020-21", "2021-22"] };
// Clip them when they stretch the scale by more than this
const CLIP_STRETCH = 1.4;

/**
 * The y axis with and without the pandemic years: `clips` when those years
 * stretch the scale by more than CLIP_STRETCH, so the other years' lines
 * would be flattened; `trimmed` is the axis fitted to the other years.
 * Fitted to the values with round ticks (lineAxis), from zero only with
 * `zero` (borrowing, where the sign matters).
 */
export function vintagesAxis(rows, keys, fiscal, { zero = false } = {}) {
  const pandemic = new Set(fiscal ? PANDEMIC.fiscal : PANDEMIC.calendar);
  const valuesOf = (list) => list.flatMap((r) => keys.map((k) => r[k])).filter((v) => v != null && Number.isFinite(v));
  const all = valuesOf(rows);
  const rest = valuesOf(rows.filter((r) => !pandemic.has(String(r.period))));
  const full = lineAxis(all, { zero });
  const trimmed = rest.length ? lineAxis(rest, { zero }) : full;
  const span = ([lo, hi]) => hi - lo;
  const clips = rest.length > 0 && span(full.domain) > CLIP_STRETCH * span(trimmed.domain);
  return { full, trimmed, clips };
}

/**
 * A level's y axis: fitted to the values with round ticks, not from zero
 * (an index of 80 to 110 from zero would flatten every forecast's path).
 */
export const levelAxis = (values) => lineAxis(values);

/**
 * The periods where a line runs off a clipped scale, and which way, with
 * the value its label gives: the outturn's where that is off the scale,
 * else the furthest off of the other lines (`key` says whose).
 */
export function clippedPoints(rows, keys, [lo, hi]) {
  const marks = [];
  for (const r of rows) {
    const off = keys.filter((k) => r[k] != null && Number.isFinite(r[k]));
    for (const dir of ["up", "down"]) {
      const beyond = off.filter((k) => (dir === "up" ? r[k] > hi : r[k] < lo));
      if (!beyond.length) continue;
      const outturn = beyond.includes("outturn") ? r.outturn : null;
      const key = outturn != null ? "outturn" : beyond.reduce((a, b) => ((dir === "up" ? r[b] > r[a] : r[b] < r[a]) ? b : a));
      marks.push({ period: r.period, dir, outturn, key, value: r[key] });
    }
  }
  return marks;
}

/** "A", "A and B", "A, B and C". */
const listWords = (items) => (items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`);

/**
 * A clipped point's label at the plot's edge, from the data: the outturn's
 * value ("2020-21: £311bn"), else the furthest-off forecast's, named
 * ("2021-22: £250bn, March 2021 forecast").
 *
 * @param {{period: string, key: string, value: number}} mark
 * @param {{fmt: (v: number) => string, periodLabel: (p: string) => string, lineLabel?: (key: string) => string|null}} words
 */
export function clipLabel(mark, { fmt, periodLabel, lineLabel = () => null }) {
  const head = `${periodLabel(mark.period)}: ${fmt(mark.value)}`;
  if (mark.key === "outturn") return head;
  const whose = mark.key === "soFar" ? "so far" : lineLabel(mark.key);
  return whose ? `${head}, ${whose}` : head;
}

/**
 * The one line beside the "in full" button: which years are cut, at what,
 * and why ("Pandemic year 2020-21 cut at £200bn so the rest stays readable").
 * Built from the clipped points and the axis, so it follows the data.
 *
 * @param {Array<{period: string, dir: "up"|"down"}>} marks
 * @param {[number, number]} domain
 * @param {{fmt: (v: number) => string, periodLabel: (p: string) => string}} words
 * @returns {string|null}
 */
export function clipNote(marks, [lo, hi], { fmt, periodLabel }) {
  if (!marks?.length) return null;
  const periods = [...new Set(marks.map((m) => String(m.period)))];
  const pandemic = new Set([...PANDEMIC.calendar, ...PANDEMIC.fiscal]);
  const lead = periods.every((p) => pandemic.has(p)) ? `Pandemic year${periods.length > 1 ? "s" : ""} ` : "";
  const up = marks.some((m) => m.dir === "up");
  const down = marks.some((m) => m.dir === "down");
  const at = up && down ? `${fmt(lo)} and ${fmt(hi)}` : up ? fmt(hi) : fmt(lo);
  return `${lead}${listWords(periods.map(periodLabel))} cut at ${at} so the rest stays readable`;
}

// A clip label's text: 11px, about 6.2px a character
const LABEL_CHAR = 6.2;
const LABEL_GAP = 10;
const LABEL_ROW = 14;

/**
 * Where each clipped point's label goes on its edge: beside its triangle,
 * left of it for all but the last of several (so neighbours point apart),
 * flipped or slid to stay inside the plot, and moved a row in from the edge
 * where it would touch the axis break, a triangle or a label already placed.
 *
 * @param {Array<{x: number, dir: "up"|"down", text: string}>} items
 * @param {{left: number, right: number, reserve?: number}} plot - `reserve`: px kept clear at the left on the first row (the axis break)
 * @returns {Array<{x: number, row: number}>} each label's left end and row, in the items' order
 */
export function layoutClipLabels(items, { left, right, reserve = 0 }) {
  const out = new Array(items.length);
  for (const dir of ["up", "down"]) {
    const onEdge = items.map((item, i) => ({ ...item, i })).filter((item) => item.dir === dir).sort((a, b) => a.x - b.x);
    // The break and the triangles sit on the first row
    const placed = [...(reserve ? [{ x0: left, x1: left + reserve, row: 0 }] : []), ...onEdge.map((item) => ({ x0: item.x - 7, x1: item.x + 7, row: 0, own: item.i }))];
    onEdge.forEach((item, n) => {
      const w = item.text.length * LABEL_CHAR;
      let anchor = onEdge.length > 1 && n === onEdge.length - 1 ? "start" : "end";
      if (anchor === "end" && item.x - LABEL_GAP - w < left) anchor = "start";
      else if (anchor === "start" && item.x + LABEL_GAP + w > right) anchor = "end";
      const x0 = Math.max(left + 2, Math.min(right - w - 2, anchor === "end" ? item.x - LABEL_GAP - w : item.x + LABEL_GAP));
      const x1 = x0 + w;
      let row = 0;
      // (its own triangle only where the label was slid over it)
      const pad = (p) => (p.own === item.i ? 0 : 4);
      while (placed.some((p) => p.row === row && x0 < p.x1 + pad(p) && p.x0 < x1 + pad(p))) row += 1;
      placed.push({ x0, x1, row });
      out[item.i] = { x: x0, row };
    });
  }
  return out;
}

/** "2009-10" -> "09-10": a financial year's short label on a crowded axis. */
export const shortFiscal = (period) => String(period).replace(/^\d{2}(\d{2})-(\d{2})$/, "$1-$2");

// Room a year label needs: "2031", "2031-32", "31-32"
const YEAR_TICK = 36;
const FISCAL_TICK = 58;
const SHORT_FISCAL_TICK = 40;

/**
 * The x ticks of a vintages chart at a plot width: every year where the
 * labels fit, else every 2nd, 5th or 10th; financial years in full
 * ("2009-10") where they fit, else short ("09-10"), thinned the same way.
 * The tooltip always gives the full year.
 *
 * @param {string[]} periods
 * @param {number} plotWidth - 0 before the plot is measured
 * @param {boolean} fiscal
 * @returns {{ticks: string[], short: boolean}}
 */
export function yearTicks(periods, plotWidth, fiscal) {
  if (!plotWidth || periods.length < 2) return { ticks: periods, short: false };
  const per = plotWidth / periods.length;
  if (fiscal && per >= FISCAL_TICK) return { ticks: periods, short: false };
  const need = fiscal ? SHORT_FISCAL_TICK : YEAR_TICK;
  const every = [1, 2, 5, 10, 20].find((n) => per * n >= need) ?? 20;
  const ticks = periods.filter((p) => Number(String(p).slice(0, 4)) % every === 0);
  return { ticks: ticks.length >= 2 ? ticks : [periods[0], periods.at(-1)], short: fiscal };
}

// How far in from the edge a clipped line fades out, in px
const FADE = 56;
// The axis break: a zigzag this wide and tall, its teeth this far apart
const BREAK_W = 16;
const BREAK_H = 3.5;
const BREAK_GAP = 4;

/** One zigzag's points across the axis from (x, y), `w` wide. */
const zigPoints = (x, y, w) => [
  [x, y],
  [x + w / 4, y - BREAK_H],
  [x + (3 * w) / 4, y + BREAK_H],
  [x + w, y],
];
const pathOf = (points) => points.map(([px, py], i) => `${i ? "L" : "M"}${px},${py}`).join(" ");

/**
 * What a clipped scale draws (decoration only; the note and tooltips say
 * it in words): a zigzag break at the cut end of the y axis; each clipped
 * line fading into that edge (the surface colour over the lines, from clear
 * to solid, only around the clipped years so the other years' lines are
 * untouched); and at each clipped year a triangle on the edge with the
 * value from the data beside it ("2020-21: £311bn"), kept inside the plot.
 */
function ClipMarks({ xAxisMap, offset, marks, label }) {
  const uid = useId().replace(/[^A-Za-z0-9_-]/g, "");
  const xAxis = xAxisMap && Object.values(xAxisMap)[0];
  if (!xAxis?.scale || !offset) return null;
  const band = xAxis.scale.bandwidth ? xAxis.scale.bandwidth() / 2 : 0;
  const domain = xAxis.scale.domain?.() ?? [];
  const step = xAxis.scale.step ? xAxis.scale.step() : offset.width / Math.max(1, domain.length - 1);
  const left = offset.left;
  const right = offset.left + offset.width;
  const edgeOf = (dir) => (dir === "up" ? offset.top : offset.top + offset.height);
  const items = marks
    .map((m) => ({ ...m, x: xAxis.scale(m.period) + band, text: label(m) }))
    .filter((m) => Number.isFinite(m.x));
  const layout = layoutClipLabels(items, { left, right, reserve: BREAK_W + 2 });
  const edges = ["up", "down"].filter((dir) => items.some((m) => m.dir === dir));
  const surface = CHART_COLOURS.surface;
  return (
    <g className="vintages-clip-marks" aria-hidden="true">
      <defs>
        {edges.map((dir) => (
          <linearGradient key={dir} id={`${uid}-fade-${dir}`} x1="0" y1={dir === "up" ? "0" : "1"} x2="0" y2={dir === "up" ? "1" : "0"}>
            <stop offset="0" stopColor={surface} stopOpacity={1} />
            <stop offset="0.45" stopColor={surface} stopOpacity={0.8} />
            <stop offset="1" stopColor={surface} stopOpacity={0} />
          </linearGradient>
        ))}
      </defs>
      {items.map((m) => {
        const x0 = Math.max(left, m.x - step * 0.85);
        const x1 = Math.min(right, m.x + step * 0.85);
        const y = m.dir === "up" ? edgeOf("up") : edgeOf("down") - FADE;
        return <rect key={`fade-${m.period}-${m.dir}`} className="vintages-clip-fade" x={x0} y={y} width={Math.max(0, x1 - x0)} height={FADE} fill={`url(#${uid}-fade-${m.dir})`} />;
      })}
      {edges.map((dir) => {
        const y = edgeOf(dir);
        const top = zigPoints(left + 1, y - BREAK_GAP / 2, BREAK_W);
        const bottom = zigPoints(left + 1, y + BREAK_GAP / 2, BREAK_W);
        // Two zigzags with the surface between: the axis broken at the cut
        return (
          <g key={`break-${dir}`} className="vintages-axis-break">
            <path d={`${pathOf([...top, ...[...bottom].reverse()])} Z`} fill={surface} stroke="none" />
            <path d={pathOf(top)} fill="none" stroke={CHART_COLOURS.ink} strokeWidth={1.25} strokeLinejoin="round" />
            <path d={pathOf(bottom)} fill="none" stroke={CHART_COLOURS.ink} strokeWidth={1.25} strokeLinejoin="round" />
          </g>
        );
      })}
      {items.map((m, i) => {
        const up = m.dir === "up";
        const y = edgeOf(m.dir);
        const tip = up ? y - 1 : y + 1;
        const base = up ? y + 8 : y - 8;
        const { x: textX, row } = layout[i];
        const textY = up ? y + 8 + row * LABEL_ROW : y - 2 - row * LABEL_ROW;
        return (
          <g key={`${m.period}-${m.dir}`}>
            <path d={`M${m.x - 6},${base} L${m.x + 6},${base} L${m.x},${tip} Z`} fill={CHART_COLOURS.ink} />
            <text x={textX} y={textY} textAnchor="start" fontSize={11} fill={CHART_COLOURS.ink} stroke={surface} strokeWidth={3} paintOrder="stroke">
              {m.text}
            </text>
          </g>
        );
      })}
    </g>
  );
}

/** The outturn, the year so far and the hovered or selected forecast at one period. */
function VintageTooltip({ active, payload, label, focus, vintages, fmt, soFar, starts, periodLabel, outturnLabel }) {
  if (!active || !payload?.length) return null;
  const row = payload[0].payload;
  const vintage = vintages.find((v) => v.id === focus);
  const start = vintage && starts.get(vintage.id);
  const isStart = start && start.period === row.period;
  return (
    <div className="chart-tooltip">
      <p className="chart-tooltip-label">{periodLabel(label)}</p>
      {row.outturn != null && (
        <div className="chart-tooltip-row">
          <span className="chart-tooltip-swatch" style={{ background: CHART_COLOURS.ink }} />
          <span>
            {outturnLabel}: {fmt(row.outturn)}
          </span>
        </div>
      )}
      {soFar && row.period === soFar.period && (
        <div className="chart-tooltip-row">
          <span className="chart-tooltip-swatch" style={{ background: CHART_COLOURS.ink }} />
          <span>
            {soFar.label}: {fmt(soFar.value)}
          </span>
        </div>
      )}
      {vintage && row[vintage.id] != null && (
        <div className="chart-tooltip-row">
          <span className="chart-tooltip-swatch" style={{ background: CHART_COLOURS.highlight }} />
          <span>
            {vintage.label} forecast{isStart ? ", starting point" : ""}: {fmt(row[vintage.id])}
          </span>
        </div>
      )}
    </div>
  );
}

/**
 * A row of pill buttons, one pressed: the Level / Growth and £bn / Index
 * switches on a level-and-growth card, and which outturn a card compares with.
 */
export function PillSwitch({ label, value, options, onChange }) {
  return (
    <div className="vintages-switch" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" aria-pressed={o.value === value} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

/**
 * The forecast vintages card (PLAN.md section 8): the outturn as a solid
 * dark line, each forecast as a thin dashed grey line leaving the outturn
 * line from the year before its first forecast year, the latest in teal
 * and the chosen one (VintageSlider, or a hovered line) in dark teal, and
 * the year so far as a hollow point. A card with a `levelVariable` (real
 * GDP) opens on the level each forecast implied, as an index (2019 = 100)
 * or in £ billion, with a switch to growth; any other shows its one
 * variable. Growth whose file has the first published figures (UK GDP) also
 * has a switch from the latest estimate to those. The headline is one
 * sentence on how far forecasts of the next year have been from the outturn
 * shown; the rest is in About this chart.
 *
 * @param {Object} props
 * @param {Object} props.card - views.js spec: { id, title, variable, measure, line, levelVariable?, levelMeasure? }
 */
export default function ForecastVintagesChart({ card }) {
  const [measure, setMeasure] = useState(card.levelVariable ? "level" : "growth");
  const [levelUnit, setLevelUnit] = useState("index");
  const [basis, setBasis] = useState("latest");
  const country = useCountry();
  // A card with `forecasters` (the US) offers a choice of forecaster: the
  // first (CBO) by default, the other's files under "<variable>_<choice>",
  // kept in the address as ?forecaster= so a shared link opens on it
  const choices = card.forecasters?.length > 1 && country.forecasters ? card.forecasters.filter((f) => country.forecasters[f]) : [];
  const [who, setWhoState] = useState(choices[0] ?? null);
  // The address's choice, read after hydration (the prerendered page is the default's)
  const choiceKey = choices.join(",");
  useEffect(() => {
    if (!choiceKey) return;
    const asked = new URLSearchParams(window.location.search).get("forecaster");
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the address is only known in the browser
    if (asked && choiceKey.split(",").includes(asked)) setWhoState(asked);
  }, [choiceKey]);
  const setWho = (value) => {
    setWhoState(value);
    if (typeof window === "undefined") return;
    const url = new URL(window.location.href);
    if (value === choices[0]) url.searchParams.delete("forecaster");
    else url.searchParams.set("forecaster", value);
    window.history.replaceState(window.history.state, "", url);
  };
  const suffix = who && who !== choices[0] ? `_${who}` : "";
  const forecaster = who ? country.forecasters[who] : country.forecaster;
  // Both files load at once, so switching never unmounts the switches; a
  // missing or failed level file leaves the card on growth alone
  const growthFile = useDataFile(FILES.vintages(`${card.variable}${suffix}`), parseVintages);
  const levelFile = useDataFile(card.levelVariable ? FILES.vintages(`${card.levelVariable}${suffix}`) : null, parseVintages);
  // The year so far comes from the monthly or quarterly series (the UK's;
  // US series files hold index levels, so the US cards leave it out); a
  // missing file only leaves the point out
  const soFarId = country.code === "uk" ? SO_FAR_SERIES[card.variable] ?? null : null;
  const soFarFile = useDataFile(soFarId ? FILES.series(soFarId) : null, PARSE.series);
  const soFarSeries = soFarFile.status === "ready" ? soFarFile.rows : null;
  const hasLevel = levelFile.status === "ready" && levelFile.rows?.vintages?.length > 0;
  const levelPending = Boolean(card.levelVariable) && levelFile.status === "loading";
  const isLevel = measure === "level" && hasLevel;
  const showsGrowth = !isLevel && !(measure === "level" && levelPending);
  const firstRows = useMemo(() => asFirstRelease(growthFile.rows), [growthFile.rows]);
  const file = !showsGrowth ? levelFile : basis === "first" ? { ...growthFile, rows: firstRows } : growthFile;
  // Only for growth, and only where the file has both outturns
  const basisSwitch =
    showsGrowth && hasFirstRelease(growthFile.rows) ? <PillSwitch label="Outturn" value={basis} onChange={setBasis} options={OUTTURN_BASES} /> : null;
  const whoSwitch = choices.length ? (
    <PillSwitch
      label="Forecaster"
      value={who}
      onChange={setWho}
      options={choices.map((c) => ({ value: c, label: country.forecasters[c].label ?? country.forecasters[c].short }))}
    />
  ) : null;
  const switches = hasLevel ? (
    <>
      {whoSwitch}
      <PillSwitch
        label="Measure"
        value={measure}
        onChange={setMeasure}
        options={[
          { value: "level", label: "Level" },
          { value: "growth", label: "Growth" },
        ]}
      />
      {isLevel && (
        <PillSwitch
          label="Level in"
          value={levelUnit}
          onChange={setLevelUnit}
          options={[
            { value: "index", label: `Index (${levelFile.rows?.index_base ?? "2019"} = 100)` },
            { value: "gbp", label: country.currencyBillion ?? "£ billion" },
          ]}
        />
      )}
      {basisSwitch}
    </>
  ) : (
    <>
      {whoSwitch}
      {basisSwitch}
    </>
  );
  return <VintagesView key={who ?? "one"} card={card} file={file} level={isLevel ? levelUnit : null} switches={switches} soFarSeries={soFarSeries} forecaster={forecaster} />;
}

function VintagesView({ card, file, level, switches, soFarSeries, forecaster: chosen = null }) {
  const [range, setRange] = useState("since2010");
  const [view, setView] = useState("chart");
  const [picked, setPicked] = useState(null);
  const [hovered, setHovered] = useState(null);
  const [inFull, setInFull] = useState(false);
  const narrow = useNarrowViewport();
  const [plotRef, width] = useElementWidth();
  const { notes } = useReleases();
  // The forecaster (OBR, CBO or the professional forecasters) and its
  // words: the card's choice, else the page's country's
  const { forecaster: countryForecaster, currencyBillion = "£ billion" } = useCountry();
  const forecaster = chosen ?? countryForecaster;
  const ranges = useMemo(() => VINTAGE_RANGES.map((r) => (r.value === "all" ? { ...r, description: forecaster.rangeAllDescription } : r)), [forecaster]);
  const data = useMemo(() => (level === "index" ? asIndex(file.rows) : file.rows), [file.rows, level]);
  const shown = useMemo(() => (data ? vintagesInRange(data.vintages, range, forecaster) : []), [data, range, forecaster]);
  const soFar = useMemo(() => {
    const raw = yearSoFar(file.rows, soFarSeries);
    return level === "index" ? soFarAsIndex(raw, file.rows) : raw;
  }, [file.rows, soFarSeries, level]);
  const rows = useMemo(() => (data ? vintageRows(data, shown, { soFar }) : []), [data, shown, soFar]);
  const starts = useMemo(() => vintageStarts(data, shown), [data, shown]);

  if (file.status !== "ready" || !data || !shown.length || !rows.length) {
    return <CardState title={card.title} icon={card.icon ?? "calendar"} status={file.status === "ready" ? "missing" : file.status} line={card.line} />;
  }

  const fiscal = data.period_type === "fiscal_year";
  // US federal fiscal years, plotted as the year they end in, labelled FY2026
  const usFiscal = data.period_type === "fiscal_year_us";
  const moneyUnit = isMoney(data.unit);
  const unit = data.unit;
  const variable = file.rows?.variable ?? card.variable;
  const soFarSource = soFar ? soFarSeries?.source ?? null : null;
  const fmt = (v) => formatValue(v, unit);
  const latest = shown.at(-1);
  const selected = shown.find((v) => v.id === picked) ?? latest;
  const focus = hovered ?? selected.id;
  const keys = ["outturn", "soFar", ...shown.map((v) => v.id)];
  const scale = vintagesAxis(rows, keys, fiscal, { zero: moneyUnit && !level });
  // A level runs smoothly through 2020: only growth needs the clip, and a
  // level's axis is fitted to its values, not drawn from zero
  const clips = scale.clips && !level;
  const clipped = clips && !inFull;
  const axis = level ? levelAxis(rows.flatMap((r) => keys.map((k) => r[k]))) : clipped ? scale.trimmed : scale.full;
  const marks = clipped ? clippedPoints(rows, keys, axis.domain) : [];
  const pandemicWords = fiscal ? "2020-21 and 2021-22" : usFiscal ? "FY2020 and FY2021" : "2020 and 2021";
  // The unit in the ticks ("2%", "£50bn"), no decimals where every tick is whole
  const tickFmt = (v) => formatValue(v, unit, { decimals: tickDecimals(axis.ticks) });
  const yWidth = tickWidth(axis.ticks, tickFmt);
  const headline = level
    ? levelHeadline(data, { measure: card.levelMeasure ?? card.measure, range, forecaster })
    : vintagesHeadline(data, { measure: headlineNoun(card), range, forecaster });
  // Only an index needs a title above the plot: its base
  const unitTitle = level === "index" ? `Index, ${data.index_base ?? "2019"} = 100` : null;
  const csvUnits = level === "index" ? `Index, ${data.index_base ?? "2019"} = 100` : level === "gbp" ? data.unit_label ?? "£ billion" : unitWords(unit) || unit;
  const periods = rows.map((r) => r.period);
  const periodLabel = (p) => (fiscal ? String(p) : usFiscal ? `FY${p}` : formatPeriod(p));
  const x = yearTicks(periods, Math.max(0, width - yWidth - MARGIN.right - 16), fiscal);
  const lastOutturn = [...(data.outturn ?? [])].filter((o) => o.value != null).at(-1);
  // The clipped years' labels and note, in the data's own figures ("2020-21: £311bn")
  const clipWords = { fmt: (v) => formatValue(v, unit, { decimals: moneyUnit ? 0 : 1 }), periodLabel, lineLabel: (key) => {
      const line = shown.find((v) => v.id === key);
      return line?.label ? `${line.label} forecast` : null;
    },
  };
  const markLabel = (m) => clipLabel(m, clipWords);
  const note = clipped ? clipNote(marks, axis.domain, { fmt: tickFmt, periodLabel }) : null;

  // The first published figures in place of today's (the UK's GDP growth)
  const first = data.outturn_basis === "first";
  const outturnLabel = first ? "Outturn, as first published" : "Outturn";

  // Where the lines start: the forecaster's own estimate, or today's
  const from = new Set([...starts.values()].map((s) => s.from));
  const beforeWords = first ? "the first published figure" : "today's estimate";
  const startWords = level
    ? "Each line starts from today's estimate of GDP in the year before its forecast."
    : from.has("base") && from.has("outturn")
      ? `Lines start from the forecaster's own estimate of the year before each forecast, where published, otherwise from ${beforeWords}.`
      : from.has("base")
        ? "Lines start from the forecaster's own estimate of the year before each forecast."
        : `Lines start from ${beforeWords} of the year before each forecast.`;
  const obrNote = forecaster.short === "OBR" ? (notes ?? []).find((n) => /budget responsibility|\bOBR\b/i.test(`${n.publisher ?? ""} ${n.label ?? ""}`))?.note ?? null : null;
  const soFarWords = soFar ? `${soFar.label}: ${SO_FAR_HOW[variable] ?? "the months so far"}.` : null;
  // The outturn note, less the method it repeats (a level file's)
  const outturnNote = data.method_note ? outturnSubtitle(data, card.measure).replace(data.method_note, "").trim() : outturnSubtitle(data, card.measure);
  const firstWords =
    first && lastOutturn
      ? `The first published figures run to ${lastOutturn.period}. A later year is added once ONS's real-time database has its fourth quarter; the year so far is shown with the latest estimate.`
      : null;
  const throughText = soFar ? `Data through ${soFar.months.split(" to ").pop()} ${soFar.period}` : lastOutturn ? `Data through ${periodLabel(lastOutturn.period)}` : null;

  const csv = () =>
    buildChartCsv({
      title: `${card.title}${level === "index" ? ", index" : level === "gbp" ? `, ${currencyBillion}` : first ? ", against the outturn as first published" : ""}`,
      units: csvUnits,
      source: `${forecaster.csvSource}${soFarSource?.series_id ? `; ONS ${soFarSource.series_id} (year so far)` : ""}`,
      licence: data.licence ?? forecaster.licence ?? LICENCE,
      columns: [{ key: "vintage", label: "Forecast" }, ...periods.map((p) => ({ key: p, label: p, decimals: 2 }))],
      rows: [
        { vintage: first ? "Outturn (as first published)" : "Outturn (latest estimate)", ...Object.fromEntries(rows.map((r) => [r.period, r.outturn])) },
        ...(soFar ? [{ vintage: soFar.label, [soFar.period]: soFar.value }] : []),
        ...shown.map((v) => ({ vintage: `${v.label} (${v.publisher ?? forecaster.short})`, ...Object.fromEntries(rows.map((r) => [r.period, r[v.id]])) })),
      ],
      notes: [startWords, soFarWords, firstWords, outturnSubtitle(data, card.measure)].filter(Boolean),
    });

  // Drawn last on top: the earlier forecasts, then the latest, then the chosen or hovered one
  const focused = shown.find((v) => v.id === focus);
  const lines = [...shown.filter((v) => v.id !== focus && v.id !== latest.id), ...(latest.id !== focus ? [latest] : []), ...(focused ? [focused] : [])];

  const legendItems = [
    { key: "outturn", label: outturnLabel, colour: CHART_COLOURS.ink, kind: "line" },
    ...(soFar ? [{ key: "so-far", label: `${soFar.period} so far`, title: soFar.label, colour: CHART_COLOURS.ink, kind: "hollow" }] : []),
    { key: "latest", label: `Latest forecast, ${latest.label}`, colour: CHART_COLOURS.after, kind: "line" },
    ...(selected.id !== latest.id ? [{ key: "chosen", label: `${selected.label} forecast`, colour: CHART_COLOURS.highlight, kind: "dash", dash: CHOSEN_DASH }] : []),
    { key: "earlier", label: "Earlier forecasts", colour: CHART_COLOURS.before, kind: "dash", dash: EARLIER_DASH },
  ];
  // The downloads' legend (exportChartAsSvg) takes the older shape
  const downloadLegend = legendItems.map((item) => ({ label: item.kind === "hollow" ? `${item.label}, hollow point` : item.label, color: item.colour, type: "line", dash: item.dash }));

  return (
    <ChartCard
      id={card.id}
      title={card.title}
      icon={card.icon}
      summary={headline}
      viewToggle={<ViewToggle value={view} onChange={setView} name={card.title} />}
      controls={
        <ControlBar
          name={card.title}
          options={[
            {
              label: "Forecasts",
              value: range,
              onChange: (value) => {
                setRange(value);
                setPicked(null);
              },
              options: ranges,
            },
          ]}
        >
          {switches}
          <VintageSlider vintages={shown} value={selected.id} onChange={setPicked} />
          {clips && view === "chart" && (
            <span className="vintages-clip">
              <button type="button" className="vintages-full-toggle" aria-pressed={inFull} onClick={() => setInFull((was) => !was)}>
                Show {pandemicWords} in full
              </button>
              {note && <span className="vintages-clip-note">{note}</span>}
            </span>
          )}
        </ControlBar>
      }
      download={{ filename: card.id, csv, legendItems: downloadLegend }}
      dates={{ text: throughText, series: [OUTTURN_SERIES[variable] ?? OUTTURN_SERIES[card.variable]].filter(Boolean) }}
      info={{
        shows: `${card.line} Each dashed line is one forecast; the latest, ${latest.label}, is in teal.`,
        read: [
          markedItem({ kind: "line", colour: CHART_COLOURS.ink }, first ? "Dark line: the outturn, the figure ONS first published for each year." : "Dark line: the outturn, today's estimate for each year."),
          soFar ? markedItem({ kind: "hollow", colour: CHART_COLOURS.ink }, `Hollow point: ${soFar.label}.`) : null,
          markedItem({ kind: "line", colour: CHART_COLOURS.brand }, `Teal line: the latest forecast, ${latest.label}. Grey dashed lines: earlier forecasts; the slider highlights one.`),
          startWords,
          clipped ? `The scale leaves out the extremes of ${pandemicWords}: a zigzag on the axis marks the cut, and a triangle on the edge, with its value beside it, marks each line that runs off it. The tooltip gives every value in full.` : null,
        ].filter(Boolean),
        how: [
          vintagesMethod(file.rows, { range, level: Boolean(level), forecaster }),
          level ? data.method_note ?? "Each line applies that forecast's growth rates to today's estimate of GDP in the year before it." : null,
          soFarWords,
          firstWords,
          range === "all" ? forecaster.allRangeNote : null,
        ].filter(Boolean),
        caveats: [
          level === "gbp" && data.unit_label && forecaster.short === "OBR" ? `In ${data.unit_label}: the OBR's own level tables use a different price base, so the £ billion lines differ from them by that base; the index does not.` : null,
          level && forecaster.short !== "OBR" ? "Past forecasts are rescaled to today's 2019 level, so the gaps show growth errors, not data revisions." : null,
          usFiscal && variable?.startsWith("deficit")
            ? "These totals leave out Fannie Mae and Freddie Mac, as eval-projections does; the CBO baseline changes card counts them, so its FY2026 deficit differs by that line."
            : null,
          data.coverage_note && forecaster.short === "CBO" && !usFiscal ? data.coverage_note : null,
        ].filter(Boolean),
        sources: [
          {
            label: forecaster.sourceLabel,
            href: forecaster.sourceHref,
            note: obrNote ?? undefined,
          },
          first ? { label: `Outturn: ${FIRST_RELEASE_SOURCE.label}`, href: FIRST_RELEASE_SOURCE.href, note: outturnNote } : { label: "Outturn", note: outturnNote },
          ...(soFarSource
            ? [{ label: `Year so far: ${[soFarSource.publisher, soFarSource.dataset, soFarSource.series_id].filter(Boolean).join(", ")}`, href: soFarSource.url && /^https?:/.test(soFarSource.url) ? soFarSource.url : undefined }]
            : []),
          ...(data.source_files ?? []).map((f) => ({ label: f.name, note: f.sha256 ? `sha256 ${String(f.sha256).slice(0, 12)}…` : undefined })),
        ],
      }}
    >
      {view === "table" ? (
        <div className="chart-plot ls-table-wrapper">
          <table className="ls-table vintages-table">
            <caption className="policy-sr-only">{card.title}: one row per forecast, one column per year</caption>
            <thead>
              <tr>
                <th scope="col">Forecast</th>
                {periods.map((p) => (
                  <th key={p} scope="col">
                    {periodLabel(p)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              <tr className="is-outturn">
                <th scope="row">{outturnLabel}</th>
                {rows.map((r) => (
                  <td key={r.period}>{r.outturn != null ? fmt(r.outturn) : soFar && r.period === soFar.period ? `${fmt(soFar.value)} so far` : "—"}</td>
                ))}
              </tr>
              {[...shown].reverse().map((v) => {
                const start = starts.get(v.id);
                return (
                  <tr key={v.id} className={v.id === selected.id ? "is-selected" : undefined}>
                    <th scope="row">{v.label}</th>
                    {rows.map((r) => {
                      const isStart = start && start.period === r.period;
                      return (
                        <td key={r.period} className={isStart ? "is-start" : undefined} title={isStart ? "Starting point" : undefined}>
                          {r[v.id] == null ? "—" : fmt(r[v.id])}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <ChartRows plotRef={plotRef} height={narrow ? 280 : 420} legendItems={legendItems}>
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={rows} margin={unitTitle ? MARGIN : BARE_MARGIN} onMouseLeave={() => setHovered(null)}>
              <CartesianGrid {...GRID_PROPS} />
              <XAxis
                dataKey="period"
                tick={TICK_STYLE}
                axisLine={AXIS_LINE}
                tickLine={false}
                ticks={x.ticks}
                interval={0}
                tickFormatter={(p) => (x.short ? shortFiscal(p) : String(p))}
                padding={{ left: 8, right: 8 }}
                tickMargin={6}
              />
              <YAxis domain={axis.domain} allowDataOverflow={clipped} ticks={axis.ticks} tickFormatter={tickFmt} tick={TICK_STYLE} axisLine={false} tickLine={false} width={yWidth} />
              <Tooltip {...TOOLTIP_PROPS} content={(props) => <VintageTooltip {...props} focus={focus} vintages={shown} fmt={fmt} soFar={soFar} starts={starts} periodLabel={periodLabel} outturnLabel={outturnLabel} />} />
              {lines.map((v) => {
                const isFocus = v.id === focus;
                const isLatest = v.id === latest.id;
                return (
                  <Line
                    key={v.id}
                    type="linear"
                    dataKey={v.id}
                    name={`${v.label} forecast`}
                    stroke={isFocus && !isLatest ? CHART_COLOURS.highlight : isLatest ? CHART_COLOURS.after : CHART_COLOURS.before}
                    strokeWidth={isFocus ? LINE_WIDTH + 0.5 : isLatest ? LINE_WIDTH : 1.25}
                    strokeLinecap="round"
                    strokeDasharray={isLatest ? undefined : isFocus ? CHOSEN_DASH : EARLIER_DASH}
                    dot={false}
                    activeDot={isFocus ? { r: 4 } : false}
                    connectNulls={false}
                    isAnimationActive={false}
                    onMouseEnter={() => setHovered(v.id)}
                  />
                );
              })}
              {soFar && (
                <Line
                  type="linear"
                  dataKey="soFar"
                  name={soFar.label}
                  stroke={CHART_COLOURS.ink}
                  strokeWidth={LINE_WIDTH}
                  strokeLinecap="round"
                  // Hollow at the year so far; the last outturn keeps its own dot
                  dot={(props) =>
                    props.payload?.period === soFar.period && Number.isFinite(props.cx) && Number.isFinite(props.cy) ? (
                      <circle key="so-far" className="vintages-so-far" cx={props.cx} cy={props.cy} r={4.5} fill={CHART_COLOURS.surface} stroke={CHART_COLOURS.ink} strokeWidth={2} />
                    ) : (
                      <g key={`so-far-${props.index}`} />
                    )
                  }
                  activeDot={false}
                  connectNulls={false}
                  isAnimationActive={false}
                />
              )}
              <Line {...LINE_STYLE} dataKey="outturn" name={outturnLabel} stroke={CHART_COLOURS.ink} activeDot={ACTIVE_DOT} connectNulls={false} />
              {marks.length > 0 && <Customized component={<ClipMarks marks={marks} label={markLabel} />} />}
              {unitTitle && <Customized component={<ChartUnitLabel text={unitTitle} horizontal />} />}
            </LineChart>
          </ResponsiveContainer>
        </ChartRows>
      )}
    </ChartCard>
  );
}
