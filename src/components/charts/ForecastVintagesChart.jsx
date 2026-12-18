import { useEffect, useMemo, useState } from "react";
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
  OUTTURN_SERIES,
  SO_FAR_SERIES,
  VINTAGE_RANGES,
  levelHeadline,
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

/** The periods where a line runs off a clipped scale, and which way. */
export function clippedPoints(rows, keys, [lo, hi]) {
  const marks = [];
  for (const r of rows) {
    const vals = keys.map((k) => r[k]).filter((v) => v != null && Number.isFinite(v));
    if (vals.some((v) => v > hi)) marks.push({ period: r.period, dir: "up", outturn: r.outturn != null && r.outturn > hi ? r.outturn : null });
    if (vals.some((v) => v < lo)) marks.push({ period: r.period, dir: "down", outturn: r.outturn != null && r.outturn < lo ? r.outturn : null });
  }
  return marks;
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

/**
 * Triangles on the plot's edge where a line runs off a clipped scale, and
 * the outturn's value beside it, level with it and clear of the spike, when
 * that is the line off ("2020-21: £311bn"), kept inside the plot.
 */
function ClipMarks({ xAxisMap, offset, marks, label }) {
  const xAxis = xAxisMap && Object.values(xAxisMap)[0];
  if (!xAxis?.scale || !offset) return null;
  const band = xAxis.scale.bandwidth ? xAxis.scale.bandwidth() / 2 : 0;
  return (
    <g className="vintages-clip-marks" aria-hidden="true">
      {marks.map((m) => {
        const x = xAxis.scale(m.period) + band;
        if (!Number.isFinite(x)) return null;
        const up = m.dir === "up";
        const y = up ? offset.top : offset.top + offset.height;
        const tip = up ? y - 1 : y + 1;
        const base = up ? y + 8 : y - 8;
        // The value sits beside its triangle on the edge, on the side away
        // from the spike's neighbours: left of it, unless that leaves the plot
        const anchor = x - offset.left < 110 ? "start" : "end";
        const textX = anchor === "start" ? x + 10 : x - 10;
        return (
          <g key={`${m.period}-${m.dir}`}>
            <path d={`M${x - 6},${base} L${x + 6},${base} L${x},${tip} Z`} fill={CHART_COLOURS.ink} />
            {m.outturn != null && (
              <text x={textX} y={up ? y + 8 : y - 2} textAnchor={anchor} fontSize={11} fill={CHART_COLOURS.ink} stroke={CHART_COLOURS.surface} strokeWidth={3} paintOrder="stroke">
                {label(m)}
              </text>
            )}
          </g>
        );
      })}
    </g>
  );
}

/** The outturn, the year so far and the hovered or selected forecast at one period. */
function VintageTooltip({ active, payload, label, focus, vintages, fmt, soFar, starts, periodLabel }) {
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
          <span>Outturn: {fmt(row.outturn)}</span>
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
 * switches on a level-and-growth card.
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
 * variable. The headline is one sentence on how far forecasts of the next
 * year have been from the latest estimate; the rest is in About this chart.
 *
 * @param {Object} props
 * @param {Object} props.card - views.js spec: { id, title, variable, measure, line, levelVariable?, levelMeasure? }
 */
export default function ForecastVintagesChart({ card }) {
  const [measure, setMeasure] = useState(card.levelVariable ? "level" : "growth");
  const [levelUnit, setLevelUnit] = useState("index");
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
  const growthFile = useDataFile(FILES.vintages(`${card.variable}${suffix}`), PARSE.vintages);
  const levelFile = useDataFile(card.levelVariable ? FILES.vintages(`${card.levelVariable}${suffix}`) : null, PARSE.vintages);
  // The year so far comes from the monthly or quarterly series (the UK's;
  // US series files hold index levels, so the US cards leave it out); a
  // missing file only leaves the point out
  const soFarId = country.code === "uk" ? SO_FAR_SERIES[card.variable] ?? null : null;
  const soFarFile = useDataFile(soFarId ? FILES.series(soFarId) : null, PARSE.series);
  const soFarSeries = soFarFile.status === "ready" ? soFarFile.rows : null;
  const hasLevel = levelFile.status === "ready" && levelFile.rows?.vintages?.length > 0;
  const levelPending = Boolean(card.levelVariable) && levelFile.status === "loading";
  const isLevel = measure === "level" && hasLevel;
  const file = measure === "level" && levelPending ? levelFile : isLevel ? levelFile : growthFile;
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
    </>
  ) : whoSwitch;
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
  const clipLabel = (m) => `${periodLabel(m.period)}: ${formatValue(m.outturn, unit, { decimals: moneyUnit ? 0 : 1 })}`;

  // Where the lines start: the forecaster's own estimate, or today's
  const from = new Set([...starts.values()].map((s) => s.from));
  const startWords = level
    ? "Each line starts from today's estimate of GDP in the year before its forecast."
    : from.has("base") && from.has("outturn")
      ? "Lines start from the forecaster's own estimate of the year before each forecast, where published, otherwise from today's estimate."
      : from.has("base")
        ? "Lines start from the forecaster's own estimate of the year before each forecast."
        : "Lines start from today's estimate of the year before each forecast.";
  const obrNote = forecaster.short === "OBR" ? (notes ?? []).find((n) => /budget responsibility|\bOBR\b/i.test(`${n.publisher ?? ""} ${n.label ?? ""}`))?.note ?? null : null;
  const soFarWords = soFar ? `${soFar.label}: ${SO_FAR_HOW[variable] ?? "the months so far"}.` : null;
  // The outturn note, less the method it repeats (a level file's)
  const outturnNote = data.method_note ? outturnSubtitle(data, card.measure).replace(data.method_note, "").trim() : outturnSubtitle(data, card.measure);
  const throughText = soFar ? `Data through ${soFar.months.split(" to ").pop()} ${soFar.period}` : lastOutturn ? `Data through ${periodLabel(lastOutturn.period)}` : null;

  const csv = () =>
    buildChartCsv({
      title: `${card.title}${level === "index" ? ", index" : level === "gbp" ? `, ${currencyBillion}` : ""}`,
      units: csvUnits,
      source: `${forecaster.csvSource}${soFarSource?.series_id ? `; ONS ${soFarSource.series_id} (year so far)` : ""}`,
      licence: data.licence ?? forecaster.licence ?? LICENCE,
      columns: [{ key: "vintage", label: "Forecast" }, ...periods.map((p) => ({ key: p, label: p, decimals: 2 }))],
      rows: [
        { vintage: "Outturn (latest estimate)", ...Object.fromEntries(rows.map((r) => [r.period, r.outturn])) },
        ...(soFar ? [{ vintage: soFar.label, [soFar.period]: soFar.value }] : []),
        ...shown.map((v) => ({ vintage: `${v.label} (${v.publisher ?? forecaster.short})`, ...Object.fromEntries(rows.map((r) => [r.period, r[v.id]])) })),
      ],
      notes: [startWords, soFarWords, outturnSubtitle(data, card.measure)].filter(Boolean),
    });

  // Drawn last on top: the earlier forecasts, then the latest, then the chosen or hovered one
  const focused = shown.find((v) => v.id === focus);
  const lines = [...shown.filter((v) => v.id !== focus && v.id !== latest.id), ...(latest.id !== focus ? [latest] : []), ...(focused ? [focused] : [])];

  const legendItems = [
    { key: "outturn", label: "Outturn", colour: CHART_COLOURS.ink, kind: "line" },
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
            <button type="button" className="vintages-full-toggle" aria-pressed={inFull} onClick={() => setInFull((was) => !was)}>
              Show {pandemicWords} in full
            </button>
          )}
        </ControlBar>
      }
      download={{ filename: card.id, csv, legendItems: downloadLegend }}
      dates={{ text: throughText, series: [OUTTURN_SERIES[variable] ?? OUTTURN_SERIES[card.variable]].filter(Boolean) }}
      info={{
        shows: `${card.line} Each dashed line is one forecast; the latest, ${latest.label}, is in teal.`,
        read: [
          markedItem({ kind: "line", colour: CHART_COLOURS.ink }, "Dark line: the outturn, today's estimate for each year."),
          soFar ? markedItem({ kind: "hollow", colour: CHART_COLOURS.ink }, `Hollow point: ${soFar.label}.`) : null,
          markedItem({ kind: "line", colour: CHART_COLOURS.brand }, `Teal line: the latest forecast, ${latest.label}. Grey dashed lines: earlier forecasts; the slider highlights one.`),
          startWords,
          clipped ? `The scale leaves out the extremes of ${pandemicWords}: a triangle on the edge marks a line that runs off it.` : null,
        ].filter(Boolean),
        how: [
          vintagesMethod(file.rows, { range, level: Boolean(level), forecaster }),
          level ? data.method_note ?? "Each line applies that forecast's growth rates to today's estimate of GDP in the year before it." : null,
          soFarWords,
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
          { label: "Outturn", note: outturnNote },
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
                <th scope="row">Outturn</th>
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
              <Tooltip {...TOOLTIP_PROPS} content={(props) => <VintageTooltip {...props} focus={focus} vintages={shown} fmt={fmt} soFar={soFar} starts={starts} periodLabel={periodLabel} />} />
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
              <Line {...LINE_STYLE} dataKey="outturn" name="Outturn" stroke={CHART_COLOURS.ink} activeDot={ACTIVE_DOT} connectNulls={false} />
              {marks.length > 0 && <Customized component={<ClipMarks marks={marks} label={clipLabel} />} />}
              {unitTitle && <Customized component={<ChartUnitLabel text={unitTitle} horizontal />} />}
            </LineChart>
          </ResponsiveContainer>
        </ChartRows>
      )}
    </ChartCard>
  );
}
