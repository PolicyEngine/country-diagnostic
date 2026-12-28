import { useMemo, useState } from "react";
import { Area, CartesianGrid, ComposedChart, Customized, Line, LineChart, ReferenceArea, ReferenceDot, ReferenceLine, ResponsiveContainer, XAxis, YAxis } from "recharts";
import ChartCard from "../ChartCard";
import ControlBar from "../ControlBar";
import ViewToggle from "../ViewToggle";
import LegendBox from "../legend/LegendBox";
import CardState from "./CardState";
import { Tooltip } from "../ViewportTooltip";
import ChartTooltip, { TOOLTIP_PROPS } from "../ChartTooltip";
import MonthYearTick, { MONTH_YEAR_HEIGHT } from "../charts/MonthYearTick";
import { ChartRows, lineAxis, monthAxisTicks, tickWidth } from "../charts/HistoryChart";
import { HISTORY_RANGES, mergeRows, sourceEntry } from "./SeriesCard";
import { useDataFiles } from "../../hooks/useDataFile";
import useElementWidth from "../../hooks/useElementWidth";
import { FILES, PARSE } from "../../utils/dataContract";
import { buildChartCsv } from "../../utils/chartCsv";
import { ACTIVE_DOT, AXIS_LINE, CHART_COLOURS, GRID_PROPS, LINE_STYLE, SERIES_COLOURS, TICK_STYLE, useNarrowViewport } from "../../utils/chartTheme";
import { fillPeriods } from "../../utils/gaps";
import { formatPeriod, periodOrdinal } from "../../utils/periods";
import { formatValue } from "../../utils/values";
import { dataThroughText } from "../../utils/headline";
import { levelLabel } from "../../utils/displayLabels";
import { NBER_RECESSIONS, NBER_SOURCE } from "../../config/nberRecessions";
import "./cards.css";

/** The ranges: the history cards' own, and all the data back to the 2-year yield's start. */
export const GAP_RANGES = [...HISTORY_RANGES, { value: "all", label: "All" }];

const pct = (v) => formatValue(v, "percent", { decimals: 2 });
const pp = (v) => `${v < 0 ? "−" : v > 0 ? "+" : ""}${Math.abs(v).toFixed(2)} pts`;
const ppTick = (v) => (v === 0 ? "0" : `${v < 0 ? "−" : "+"}${Math.abs(v)}`);
const pctTick = (v) => `${v}%`;
const MARGIN = { top: 12, right: 30, left: 0, bottom: 0 };

/**
 * The yields' rows: every month from the first with both yields, the gap
 * (long less short, in percentage points) and its parts above and below
 * zero for the shading.
 */
export function gapRows(seriesList, { short, long }) {
  const rows = fillPeriods(mergeRows(seriesList));
  const first = rows.findIndex((r) => r[short] != null && r[long] != null);
  return rows.slice(Math.max(0, first)).map((r) => {
    const gap = r[short] != null && r[long] != null ? Math.round((r[long] - r[short]) * 100) / 100 : null;
    return { ...r, gap, above: gap == null ? null : Math.max(0, gap), below: gap == null ? null : Math.min(0, gap) };
  });
}

/** The rows a range keeps, counted back from the latest month. */
function inRange(rows, range) {
  if (range === "all" || !rows.length) return rows;
  const spec = HISTORY_RANGES.find((r) => r.value === range) ?? HISTORY_RANGES[0];
  const last = periodOrdinal(rows.at(-1).period);
  const from = spec.from ? periodOrdinal(spec.from) : last - spec.months + 1;
  return rows.filter((r) => periodOrdinal(r.period) >= from);
}

/** The headline: the latest gap, with its date. No forecast is drawn from it. */
export function gapHeadline(rows, names) {
  const latest = rows.findLast((r) => r.gap != null);
  if (!latest) return null;
  const when = formatPeriod(latest.period);
  if (Math.abs(latest.gap) < 0.005) return `In ${when} the ${names.long} and ${names.short} yields were the same.`;
  const way = latest.gap > 0 ? "above" : "below";
  return `In ${when} the ${names.long} yield was ${Math.abs(latest.gap).toFixed(2)} percentage points ${way} the ${names.short} yield.`;
}

/** Hatching for the months the 2-year yield was above the 10-year. */
function Hatch({ id }) {
  return (
    <defs>
      <pattern id={id} width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
        <rect width="5" height="5" fill={CHART_COLOURS.mutedFill} />
        <line x1="0" y1="0" x2="0" y2="5" stroke={CHART_COLOURS.hatchLine} strokeWidth="2" />
      </pattern>
    </defs>
  );
}

/** The hatched area's label, in it, kept inside the plot. */
function InvertedLabel({ viewBox, text }) {
  if (!viewBox) return null;
  const x = viewBox.x + (viewBox.width ?? 0) / 2;
  const y = viewBox.y + (viewBox.height ?? 0) / 2;
  return (
    <text x={x} y={y} dy={4} textAnchor={x < 140 ? "start" : "middle"} fontSize={12} fontWeight={600} fill={CHART_COLOURS.text} stroke={CHART_COLOURS.surface} strokeWidth={4} paintOrder="stroke">
      {text}
    </text>
  );
}

/**
 * The gap between the long and short government bond yields, as two
 * panels on one time axis: the yields (and the policy rate) as lines
 * above, the gap below as an area around a zero line, the months the
 * short yield was above the long one hatched and labelled. US cards shade
 * NBER's recessions in both panels.
 *
 * card: { title, icon, line, series: [policy, short, long], names: { short, long }, recessions?: boolean }
 */
export default function YieldGapCard({ card }) {
  const narrow = useNarrowViewport();
  const [range, setRange] = useState("10y");
  const [view, setView] = useState("chart");
  const [ref, width] = useElementWidth();
  const [policy, short, long] = card.series;
  const names = card.names ?? { short: "2-year", long: "10-year" };
  const loaded = useDataFiles(useMemo(() => card.series.map(FILES.series), [card.series]), PARSE.series);
  // The card draws the rates themselves, where their files' labels name the heat map's change
  const seriesList = card.series
    .map((id) => loaded.files[FILES.series(id)])
    .filter(Boolean)
    .map((s) => ({ ...s, label: levelLabel(s) }));
  const all = useMemo(() => (seriesList.length === card.series.length ? gapRows(seriesList, { short, long }) : []), [seriesList, card.series.length, short, long]);
  if (loaded.status !== "ready" || !all.length) {
    return <CardState title={card.title} icon={card.icon} status={loaded.status} line={card.line} />;
  }
  const byId = Object.fromEntries(seriesList.map((s) => [s.id, s]));
  const rows = inRange(all, range);
  const lines = [
    { key: long, name: byId[long].short_label ?? `${names.long} yield`, colour: SERIES_COLOURS[0] },
    { key: short, name: byId[short].short_label ?? `${names.short} yield`, colour: SERIES_COLOURS[1] },
    { key: policy, name: byId[policy].short_label ?? "Policy rate", colour: SERIES_COLOURS[4], dash: "6 3" },
  ];
  const first = rows[0].period;
  const last = rows.at(-1).period;
  const recessions = card.recessions
    ? NBER_RECESSIONS.filter((r) => r.trough >= first && r.peak <= last).map((r) => ({ from: r.peak < first ? first : r.peak, to: r.trough > last ? last : r.trough }))
    : [];
  const top = lineAxis(rows.flatMap((r) => lines.map((l) => r[l.key])).filter((v) => v != null), { zero: true });
  const bottom = lineAxis(rows.map((r) => r.gap).filter((v) => v != null), { zero: true });
  const yWidth = Math.max(tickWidth(top.ticks, pctTick), tickWidth(bottom.ticks, ppTick));
  const ticks = monthAxisTicks(rows.map((r) => r.period), Math.max(0, width - yWidth - MARGIN.right - 16));
  const xTicks = ticks?.twoLevel
    ? { ticks: ticks.ticks, interval: 0, tick: <MonthYearTick ticks={ticks.ticks} />, height: MONTH_YEAR_HEIGHT }
    : { ticks: ticks?.ticks, interval: 0, tickFormatter: (p) => String(p).slice(0, 4), height: 26 };
  const deepest = rows.reduce((low, r) => (r.gap != null && r.gap < 0 && (!low || r.gap < low.gap) ? r : low), null);
  const topHeight = narrow ? 170 : 210;
  const bottomHeight = (narrow ? 130 : 150) + (ticks?.twoLevel ? MONTH_YEAR_HEIGHT : 26);
  const xFormat = (p) => formatPeriod(p, { short: true });
  const hatch = `yield-gap-hatch-${card.id}`;
  const recessionBands = (keyPrefix) =>
    recessions.map((r) => <ReferenceArea key={`${keyPrefix}-${r.from}`} x1={r.from} x2={r.to} fill={CHART_COLOURS.axis} fillOpacity={0.45} stroke="none" ifOverflow="hidden" />);
  const legendItems = [
    ...lines.map((l) => ({ key: l.key, label: l.name, colour: l.colour, kind: l.dash ? "dash" : "line", dash: l.dash })),
    { key: "gap", label: `Gap, ${names.long} less ${names.short}`, colour: CHART_COLOURS.brand, kind: "band" },
    { key: "inverted", label: `${names.short[0].toUpperCase()}${names.short.slice(1)} above ${names.long}`, colour: CHART_COLOURS.hatchLine, kind: "band" },
    ...(recessions.length ? [{ key: "recession", label: "Recession (NBER)", colour: CHART_COLOURS.axis, kind: "band" }] : []),
  ];
  const csv = () =>
    buildChartCsv({
      title: card.title,
      units: "Percent; gap in percentage points",
      source: seriesList.map((s) => [s.source?.publisher, s.source?.series_id].filter(Boolean).join(" ")).join("; "),
      licence: byId[long].source?.licence ?? null,
      columns: [
        { key: "period", label: "Month" },
        ...lines.map((l) => ({ key: l.key, label: byId[l.key].label, decimals: 2 })),
        { key: "gap", label: `${names.long} less ${names.short}, percentage points`, decimals: 2 },
        ...(card.recessions ? [{ key: "recession", label: "NBER recession" }] : []),
      ],
      rows: rows.map((r) => ({ ...r, recession: NBER_RECESSIONS.some((x) => r.period >= x.peak && r.period <= x.trough) ? "yes" : "" })),
      notes: card.recessions ? [`Recessions: ${NBER_SOURCE.label}, peak month to trough month.`] : [],
    });
  const controls = <ControlBar name={card.title} options={[{ label: "Range", value: range, onChange: setRange, options: GAP_RANGES.map(({ value, label }) => ({ value, label })) }]} />;
  const tooltip = (format, only) => (
    <Tooltip
      {...TOOLTIP_PROPS}
      content={(props) => <ChartTooltip {...props} payload={props.payload?.filter((p) => only.includes(p.dataKey))} format={format} labelFormat={xFormat} showZero />}
    />
  );

  return (
    <ChartCard
      id={card.id}
      title={card.title}
      icon={card.icon}
      summary={gapHeadline(all, names)}
      controls={controls}
      viewToggle={<ViewToggle value={view} onChange={setView} name={card.title} />}
      download={{ filename: card.id, csv, legendItems: legendItems.map((i) => ({ label: i.label, color: i.colour, type: i.kind === "band" ? "rect" : "line", dash: i.dash })), html: true }}
      dates={{ text: dataThroughText(seriesList), series: card.series }}
      info={{
        shows: card.line,
        read: [
          `The top panel shows the yields and the policy rate; the bottom panel the gap between the ${names.long} and ${names.short} yields, in percentage points, on the same months.`,
          `Hatched months are those when the ${names.short} yield was above the ${names.long} yield.`,
          recessions.length || card.recessions ? "Grey bands are recessions as NBER dates them, from the peak month to the trough month." : null,
        ].filter(Boolean),
        how: [`The gap is the ${names.long} yield less the ${names.short} yield, as published for each month, to two decimal places.`, card.how].filter(Boolean),
        caveats: [card.caveat].filter(Boolean),
        sources: [...seriesList.map(sourceEntry), ...(card.recessions ? [{ label: NBER_SOURCE.label, href: NBER_SOURCE.href }] : [])],
      }}
    >
      {view === "table" ? (
        <div className="chart-plot ls-table-wrapper">
          <table className="ls-table">
            <thead>
              <tr>
                <th>Month</th>
                {lines.map((l) => (
                  <th key={l.key}>{l.name}</th>
                ))}
                <th>Gap</th>
              </tr>
            </thead>
            <tbody>
              {[...rows].reverse().map((r) => (
                <tr key={r.period}>
                  <td>{xFormat(r.period)}</td>
                  {lines.map((l) => (
                    <td key={l.key}>{r[l.key] == null ? "–" : pct(r[l.key])}</td>
                  ))}
                  <td>{r.gap == null ? "–" : pp(r.gap)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <>
          <ChartRows plotRef={ref} height={topHeight + bottomHeight} legend={false}>
            <div className="ls-panels">
              <div className="ls-panel" style={{ height: topHeight }}>
                <p className="yield-gap-panel-title">Yields</p>
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={rows} margin={{ ...MARGIN, top: 30 }} syncId={hatch}>
                    <CartesianGrid {...GRID_PROPS} />
                    {recessionBands("top")}
                    <XAxis dataKey="period" axisLine={AXIS_LINE} tickLine={false} tick={false} height={4} padding={{ left: 4, right: 4 }} {...(ticks ? { ticks: ticks.ticks, interval: 0 } : {})} />
                    <YAxis domain={top.domain} ticks={top.ticks} tickFormatter={pctTick} tick={TICK_STYLE} axisLine={false} tickLine={false} width={yWidth} />
                    {tooltip(pct, lines.map((l) => l.key))}
                    {lines.map((l) => (
                      <Line key={l.key} {...LINE_STYLE} dataKey={l.key} name={l.name} stroke={l.colour} strokeDasharray={l.dash} activeDot={ACTIVE_DOT} connectNulls={false} />
                    ))}
                  </LineChart>
                </ResponsiveContainer>
              </div>
              <div className="ls-panel" style={{ height: bottomHeight }}>
                <p className="yield-gap-panel-title">
                  Gap, {names.long} less {names.short} (percentage points)
                </p>
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={rows} margin={{ ...MARGIN, top: 30 }} syncId={hatch}>
                    <Customized component={() => <Hatch id={hatch} />} />
                    <CartesianGrid {...GRID_PROPS} />
                    {recessionBands("bottom")}
                    <XAxis dataKey="period" axisLine={AXIS_LINE} tickLine={false} padding={{ left: 4, right: 4 }} {...xTicks} tick={xTicks.tick ?? TICK_STYLE} />
                    <YAxis domain={bottom.domain} ticks={bottom.ticks} tickFormatter={ppTick} tick={TICK_STYLE} axisLine={false} tickLine={false} width={yWidth} />
                    {tooltip(pp, ["gap"])}
                    <Area type="linear" dataKey="above" baseValue={0} stroke="none" fill={CHART_COLOURS.brand} fillOpacity={0.22} isAnimationActive={false} activeDot={false} tooltipType="none" connectNulls={false} />
                    <Area type="linear" dataKey="below" baseValue={0} stroke="none" fill={`url(#${hatch})`} fillOpacity={1} isAnimationActive={false} activeDot={false} tooltipType="none" connectNulls={false} />
                    <ReferenceLine y={0} stroke={CHART_COLOURS.zeroLine} strokeWidth={1} />
                    <Line {...LINE_STYLE} dataKey="gap" name={`${names.long} less ${names.short}`} stroke={CHART_COLOURS.brand} activeDot={ACTIVE_DOT} connectNulls={false} />
                    {deepest && (
                      <ReferenceDot
                        x={deepest.period}
                        y={deepest.gap / 2}
                        r={0}
                        ifOverflow="visible"
                        label={<InvertedLabel text={`${names.short[0].toUpperCase()}${names.short.slice(1)} above ${names.long}`} />}
                      />
                    )}
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            </div>
          </ChartRows>
          <LegendBox items={legendItems} label={`${card.title} legend`} />
        </>
      )}
    </ChartCard>
  );
}
