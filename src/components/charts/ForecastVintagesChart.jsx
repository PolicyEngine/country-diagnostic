import { useMemo, useState } from "react";
import { CartesianGrid, Customized, Line, LineChart, ResponsiveContainer, XAxis, YAxis } from "recharts";
import ChartCard from "../ChartCard";
import ControlBar from "../ControlBar";
import ViewToggle from "../ViewToggle";
import CardState from "../cards/CardState";
import CardFoot from "../cards/CardFoot";
import VintageSlider from "./VintageSlider";
import { ChartRows } from "./HistoryChart";
import { Tooltip } from "../ViewportTooltip";
import { TOOLTIP_PROPS } from "../ChartTooltip";
import ChartUnitLabel, { UNIT_LABEL_TOP_MARGIN } from "../../utils/ChartUnitLabel";
import useDataFile from "../../hooks/useDataFile";
import useElementWidth from "../../hooks/useElementWidth";
import { FILES, PARSE } from "../../utils/dataContract";
import { buildChartCsv } from "../../utils/chartCsv";
import { AXIS_LINE, CHART_COLOURS, GRID_PROPS, TICK_STYLE, axisWidth, fittedAxis, useNarrowViewport } from "../../utils/chartTheme";
import { VINTAGE_RANGES, vintageRows, vintagesHeadline, vintagesInRange } from "../../utils/vintages";
import { formatValue, unitWords } from "../../utils/values";
import { formatPeriod } from "../../utils/periods";
import "./ForecastVintagesChart.css";

const MARGIN = { top: UNIT_LABEL_TOP_MARGIN, right: 24, left: 0, bottom: 0 };

/** The subtitle naming which outturn the chart compares against (PLAN.md section 8): the file's own note. */
export function outturnSubtitle(file, measure) {
  if (file?.outturn_note) return file.outturn_note;
  return `Outturn is the latest ONS estimate of ${measure}, which can differ from the figures available when each forecast was made.`;
}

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
 */
export function vintagesAxis(rows, keys, fiscal) {
  const pandemic = new Set(fiscal ? PANDEMIC.fiscal : PANDEMIC.calendar);
  const valuesOf = (list) => list.flatMap((r) => keys.map((k) => r[k])).filter((v) => v != null && Number.isFinite(v));
  const all = valuesOf(rows);
  const rest = valuesOf(rows.filter((r) => !pandemic.has(String(r.period))));
  const full = fittedAxis(all);
  const trimmed = rest.length ? fittedAxis(rest) : full;
  const span = ([lo, hi]) => hi - lo;
  const clips = rest.length > 0 && span(full.domain) > CLIP_STRETCH * span(trimmed.domain);
  return { full, trimmed, clips };
}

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

/** Triangles on the plot's edge where a line runs off a clipped scale, with the outturn's value when it is the one off. */
function ClipMarks({ xAxisMap, offset, marks, fmt }) {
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
        return (
          <g key={`${m.period}-${m.dir}`}>
            <path d={`M${x - 6},${base} L${x + 6},${base} L${x},${tip} Z`} fill={CHART_COLOURS.ink} />
            {m.outturn != null && (
              <text x={x} y={up ? y + 22 : y - 14} textAnchor="middle" fontSize={12} fill={CHART_COLOURS.ink} stroke={CHART_COLOURS.surface} strokeWidth={3} paintOrder="stroke">
                {fmt(m.outturn)}
              </text>
            )}
          </g>
        );
      })}
    </g>
  );
}

/** The hovered or selected vintage's line and the outturn at one period. */
function VintageTooltip({ active, payload, label, focus, vintages, fmt }) {
  if (!active || !payload?.length) return null;
  const row = payload[0].payload;
  const vintage = vintages.find((v) => v.id === focus);
  return (
    <div className="chart-tooltip">
      <p className="chart-tooltip-label">{label}</p>
      <div className="chart-tooltip-row">
        <span className="chart-tooltip-swatch" style={{ background: CHART_COLOURS.ink }} />
        <span>Outturn: {fmt(row.outturn)}</span>
      </div>
      {vintage && (
        <div className="chart-tooltip-row">
          <span className="chart-tooltip-swatch" style={{ background: CHART_COLOURS.highlight }} />
          <span>
            {vintage.label} forecast: {fmt(row[vintage.id])}
          </span>
        </div>
      )}
    </div>
  );
}

/**
 * The forecast vintages chart (PLAN.md section 8): the outturn as a solid
 * dark line, each forecast as a thin dashed grey line starting in the year
 * it was published, the latest in teal and the chosen one (VintageSlider,
 * or a hovered line) in dark teal. Ranges: since 2010 (OBR forecasts, the
 * default), the last 10, or all (including Treasury forecasts before
 * 2010). The table view has one row per forecast and one column per year.
 * The headline states how far forecasts for the following year differed
 * from the latest estimate, as a fact.
 *
 * @param {Object} props
 * @param {Object} props.card - views.js spec: { id, title, variable, measure, line }
 */
export default function ForecastVintagesChart({ card }) {
  const file = useDataFile(FILES.vintages(card.variable), PARSE.vintages);
  const [range, setRange] = useState("since2010");
  const [view, setView] = useState("chart");
  const [picked, setPicked] = useState(null);
  const [hovered, setHovered] = useState(null);
  const [inFull, setInFull] = useState(false);
  const narrow = useNarrowViewport();
  const [plotRef, width] = useElementWidth();
  const data = file.rows;
  const shown = useMemo(() => (data ? vintagesInRange(data.vintages, range) : []), [data, range]);
  const rows = useMemo(() => (data ? vintageRows(data, shown) : []), [data, shown]);

  if (file.status !== "ready" || !data || !shown.length) {
    return <CardState title={card.title} icon={card.icon ?? "calendar"} status={file.status === "ready" ? "missing" : file.status} line={card.line} />;
  }

  const fiscal = data.period_type === "fiscal_year";
  const unit = data.unit;
  const fmt = (v) => formatValue(v, unit);
  const latest = shown.at(-1);
  const selected = shown.find((v) => v.id === picked) ?? latest;
  const focus = hovered ?? selected.id;
  const keys = ["outturn", ...shown.map((v) => v.id)];
  const scale = vintagesAxis(rows, keys, fiscal);
  const clipped = scale.clips && !inFull;
  const axis = clipped ? scale.trimmed : scale.full;
  const marks = clipped ? clippedPoints(rows, keys, axis.domain) : [];
  const pandemicWords = fiscal ? "2020-21 and 2021-22" : "2020 and 2021";
  const clipNote = clipped
    ? `The scale leaves out the extremes of ${pandemicWords}: a triangle on the edge marks a line that runs off it.`
    : null;
  const yWidth = axisWidth(axis.ticks, fmt, { title: false }) + 12;
  const headline = vintagesHeadline(data, { measure: card.measure, range });
  const periods = rows.map((r) => r.period);
  const xLabel = (p) => (fiscal ? p : formatPeriod(p));
  // Label every nth year so labels never touch (about 44px a calendar year, 60px a fiscal one)
  const tickEvery = width ? Math.max(1, Math.ceil((periods.length * (fiscal ? 60 : 44)) / Math.max(1, width - yWidth - 40))) : 1;

  const csv = () =>
    buildChartCsv({
      title: card.title,
      units: unitWords(unit) || unit,
      columns: [{ key: "vintage", label: "Forecast" }, ...periods.map((p) => ({ key: p, label: p, decimals: 2 }))],
      rows: [
        { vintage: "Outturn (latest estimate)", ...Object.fromEntries(rows.map((r) => [r.period, r.outturn])) },
        ...shown.map((v) => ({ vintage: `${v.label} (${v.publisher ?? "OBR"})`, ...Object.fromEntries(rows.map((r) => [r.period, r[v.id]])) })),
      ],
      notes: [outturnSubtitle(data, card.measure)],
    });

  // Drawn last on top: the earlier forecasts, then the latest, then the chosen or hovered one
  const focused = shown.find((v) => v.id === focus);
  const lines = [...shown.filter((v) => v.id !== focus && v.id !== latest.id), ...(latest.id !== focus ? [latest] : []), ...(focused ? [focused] : [])];

  const lastOutturn = [...(data.outturn ?? [])].filter((o) => o.value != null).at(-1);

  return (
    <ChartCard
      id={card.id}
      title={card.title}
      icon={card.icon}
      subtitle={[outturnSubtitle(data, card.measure), clipNote].filter(Boolean).join(" ")}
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
              options: VINTAGE_RANGES,
            },
          ]}
        >
          <VintageSlider vintages={shown} value={selected.id} onChange={setPicked} />
          {scale.clips && view === "chart" && (
            <button type="button" className="vintages-full-toggle" aria-pressed={inFull} onClick={() => setInFull((was) => !was)}>
              Show {fiscal ? "2020-21 and 2021-22" : "2020-21"} in full
            </button>
          )}
        </ControlBar>
      }
      download={{
        filename: card.id,
        csv,
        legendItems: [
          { label: "Outturn", color: CHART_COLOURS.ink, type: "line" },
          { label: `Latest forecast (${latest.label})`, color: CHART_COLOURS.after, type: "line" },
          ...(selected.id !== latest.id ? [{ label: `${selected.label} forecast`, color: CHART_COLOURS.highlight, type: "line", dash: CHOSEN_DASH }] : []),
          { label: "Earlier forecasts", color: CHART_COLOURS.before, type: "line", dash: EARLIER_DASH },
        ],
      }}
      foot={<CardFoot text={`${lastOutturn ? `Data through ${xLabel(lastOutturn.period)}` : "No outturn yet"}; latest forecast ${latest.label}`} />}
      info={{
        shows: `${card.line} Each dashed line is one forecast, starting in the year it was published.`,
        how: [
          "The headline compares each forecast for the year after it was published with the latest estimate for that year, and averages the size of the differences.",
          `${fiscal ? "2020-21 and 2021-22" : "2020 and 2021"}, the pandemic years, are left out of the average.`,
        ],
        caveats: [
          outturnSubtitle(data, card.measure),
          range === "all" ? "Forecasts before June 2010 are HM Treasury's; the OBR has forecast since June 2010." : null,
        ].filter(Boolean),
        sources: [
          { label: "Office for Budget Responsibility, historical official forecasts database and Economic and fiscal outlook tables (Open Government Licence v3)", href: "https://obr.uk/data/" },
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
                    {xLabel(p)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              <tr className="is-outturn">
                <th scope="row">Outturn</th>
                {rows.map((r) => (
                  <td key={r.period}>{r.outturn == null ? "—" : fmt(r.outturn)}</td>
                ))}
              </tr>
              {[...shown].reverse().map((v) => (
                <tr key={v.id} className={v.id === selected.id ? "is-selected" : undefined}>
                  <th scope="row">{v.label}</th>
                  {rows.map((r) => (
                    <td key={r.period}>{r[v.id] == null ? "—" : fmt(r[v.id])}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <ChartRows
          plotRef={plotRef}
          height={narrow ? 280 : 420}
          legendItems={[
            { label: "Outturn", color: CHART_COLOURS.ink, type: "line" },
            { label: `Latest forecast (${latest.label})`, color: CHART_COLOURS.after, type: "line" },
            ...(selected.id !== latest.id ? [{ label: `${selected.label} forecast`, color: CHART_COLOURS.highlight, type: "line", dash: CHOSEN_DASH }] : []),
            { label: "Earlier forecasts", color: CHART_COLOURS.before, type: "line", dash: EARLIER_DASH },
          ]}
        >
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={rows} margin={MARGIN} onMouseLeave={() => setHovered(null)}>
              <CartesianGrid {...GRID_PROPS} />
              <XAxis dataKey="period" tick={TICK_STYLE} axisLine={AXIS_LINE} tickLine={false} tickFormatter={(p) => (fiscal ? p : String(p))} interval={tickEvery - 1} padding={{ left: 8, right: 4 }} tickMargin={6} />
              <YAxis domain={axis.domain} allowDataOverflow={clipped} ticks={axis.ticks} tickFormatter={fmt} tick={TICK_STYLE} axisLine={false} tickLine={false} width={yWidth} />
              <Tooltip {...TOOLTIP_PROPS} content={(props) => <VintageTooltip {...props} focus={focus} vintages={shown} fmt={fmt} />} />
              {lines.map((v) => {
                const isFocus = v.id === focus;
                const isLatest = v.id === latest.id;
                return (
                  <Line
                    key={v.id}
                    dataKey={v.id}
                    name={`${v.label} forecast`}
                    stroke={isFocus && !isLatest ? CHART_COLOURS.highlight : isLatest ? CHART_COLOURS.after : CHART_COLOURS.before}
                    strokeWidth={isFocus ? 2.5 : isLatest ? 2 : 1.25}
                    strokeDasharray={isLatest ? undefined : isFocus ? CHOSEN_DASH : EARLIER_DASH}
                    dot={false}
                    activeDot={isFocus ? { r: 4 } : false}
                    connectNulls={false}
                    isAnimationActive={false}
                    onMouseEnter={() => setHovered(v.id)}
                  />
                );
              })}
              <Line dataKey="outturn" name="Outturn" stroke={CHART_COLOURS.ink} strokeWidth={2.5} dot={{ r: 2.5, fill: CHART_COLOURS.ink }} activeDot={{ r: 4 }} connectNulls={false} isAnimationActive={false} />
              {marks.length > 0 && <Customized component={<ClipMarks marks={marks} fmt={fmt} />} />}
              <Customized component={<ChartUnitLabel text={unitWords(unit) || undefined} horizontal />} />
            </LineChart>
          </ResponsiveContainer>
        </ChartRows>
      )}
    </ChartCard>
  );
}
