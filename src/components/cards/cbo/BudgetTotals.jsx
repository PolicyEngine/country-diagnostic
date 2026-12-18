import { Area, Bar, CartesianGrid, ComposedChart, Line, ReferenceLine, ResponsiveContainer, XAxis, YAxis } from "recharts";
import { Tooltip } from "../../ViewportTooltip";
import { TOOLTIP_PROPS } from "../../ChartTooltip";
import LegendBox from "../../legend/LegendBox";
import { lineAxis, tickWidth } from "../../charts/HistoryChart";
import { AXIS_LINE, CHART_COLOURS, GRID_PROPS, LINE_STYLE, SERIES_COLOURS, TICK_STYLE, tickDecimals, useNarrowViewport } from "../../../utils/chartTheme";
import { formatValue } from "../../../utils/values";

/** The measures the budget totals chart can show, and their series in cbo_baseline_changes.json. */
export const BUDGET_MEASURES = [
  { value: "deficit", label: "Deficit", ids: ["deficit_total"] },
  { value: "revenue", label: "Revenue", ids: ["revenue_total"] },
  { value: "outlays", label: "Outlays", ids: ["outlays_total"] },
  { value: "both", label: "Revenue and outlays", ids: ["revenue_total", "outlays_total"] },
];

/** Its units: $ billion, or the change between the baselines. (CBO's file gives no GDP, so no share of GDP.) */
export const BUDGET_UNITS = [
  { value: "level", label: "$ billion" },
  { value: "change", label: "Change between baselines" },
];

const NOUNS = { deficit_total: "deficits", revenue_total: "revenue", outlays_total: "outlays" };
const bn = (v, opts = {}) => formatValue(v, "usd_bn", { decimals: 0, ...opts });
const fy = (p) => `FY${p}`;
// "Feb 2026": a baseline's month, to label its line
const shortMonth = (label) => String(label).replace(/^(\w{3})\w*\s/, "$1 ");

/** The chosen measure's series, in its order. */
export const measureSeries = (file, measure) => {
  const m = BUDGET_MEASURES.find((x) => x.value === measure) ?? BUDGET_MEASURES[0];
  return m.ids.map((id) => file.series.find((s) => s.id === id)).filter(Boolean);
};

/** Each series' change summed over the years both baselines cover, and how many years. */
export function cumulativeChange(series) {
  const both = series.change.filter((c) => c.abs != null);
  const old = Object.fromEntries(series.old.map((p) => [p.period, p.value]));
  const sum = both.reduce((a, c) => a + c.abs, 0);
  const base = both.reduce((a, c) => a + (old[c.period] ?? 0), 0);
  return { sum, pct: base ? (sum / base) * 100 : null, from: both[0]?.period ?? null, to: both.at(-1)?.period ?? null };
}

/** The chart's sentence: the summed dollar change first. */
export function budgetSentence(file, list) {
  const parts = list.map((s) => {
    const c = cumulativeChange(s);
    const way = c.sum >= 0 ? "more" : "less";
    return { s, c, text: `${bn(Math.abs(c.sum))} ${way} in ${NOUNS[s.id] ?? s.label.toLowerCase()}` };
  });
  if (!parts.length || parts[0].c.from == null) return null;
  const span = `${fy(parts[0].c.from)}–${fy(parts[0].c.to)}`;
  const pctText = (c) => (c.pct == null ? "" : ` (${formatValue(c.pct, "percent", { decimals: 1, plus: true })} on the ${span} total)`);
  return `Summed over ${span}, CBO's ${file.new.label} baseline projects ${parts.map((p) => `${p.text}${pctText(p.c)}`).join(" and ")} than its ${file.old.label} baseline.`;
}

/** Rows by year: each series' two baselines, their range (for the shading) and the change. */
export function budgetRows(list) {
  const years = [...new Set(list.flatMap((s) => [...s.old, ...s.new].map((p) => p.period)))].sort();
  return years.map((period) => {
    const row = { period };
    for (const s of list) {
      const o = s.old.find((p) => p.period === period)?.value ?? null;
      const n = s.new.find((p) => p.period === period)?.value ?? null;
      row[`${s.id}_old`] = o;
      row[`${s.id}_new`] = n;
      row[`${s.id}_gap`] = o != null && n != null ? [Math.min(o, n), Math.max(o, n)] : null;
      row[`${s.id}_change`] = s.change.find((c) => c.period === period)?.abs ?? null;
    }
    return row;
  });
}

/** A line's label at its last point: the baseline's month, beside the line's end. */
function EndLabel({ x, y, index, last, text, colour, below }) {
  if (index !== last || x == null || y == null) return null;
  return (
    <text x={x + 6} y={y + (below ? 12 : -6)} fontSize={11} fill={colour} stroke={CHART_COLOURS.surface} strokeWidth={3} paintOrder="stroke">
      {text}
    </text>
  );
}

function BudgetTooltip({ active, payload, label, list, unit, file }) {
  if (!active || !payload?.length) return null;
  const row = payload[0].payload;
  return (
    <div className="chart-tooltip">
      <p className="chart-tooltip-label">{fy(label)}</p>
      {list.map((s) => (
        <div key={s.id} className="chart-tooltip-section">
          {list.length > 1 && <p className="chart-tooltip-note">{s.label}</p>}
          {unit === "level" && row[`${s.id}_new`] != null && (
            <div className="chart-tooltip-row">
              <span className="chart-tooltip-name">{file.new.label}</span>
              <span className="chart-tooltip-value">{bn(row[`${s.id}_new`])}</span>
            </div>
          )}
          {unit === "level" && row[`${s.id}_old`] != null && (
            <div className="chart-tooltip-row">
              <span className="chart-tooltip-name">{file.old.label}</span>
              <span className="chart-tooltip-value">{bn(row[`${s.id}_old`])}</span>
            </div>
          )}
          {row[`${s.id}_change`] != null && (
            <div className="chart-tooltip-row">
              <span className="chart-tooltip-name">Change</span>
              <span className="chart-tooltip-value">{bn(row[`${s.id}_change`], { plus: true })}</span>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

/**
 * CBO's budget totals in both baselines, as one chart with options: a
 * measure (deficit, revenue, outlays, or revenue and outlays) and a unit
 * ($ billion, or the change between baselines as bars around zero). The
 * newer baseline solid, the older dashed, the gap between them shaded, each
 * labelled at its end with the baseline's month. Years on even ticks.
 */
export default function BudgetTotals({ file, measure, unit }) {
  const narrow = useNarrowViewport();
  const list = measureSeries(file, measure);
  const rows = budgetRows(list);
  const colours = list.length > 1 ? [SERIES_COLOURS[0], SERIES_COLOURS[1]] : [CHART_COLOURS.after];
  const keys = unit === "change" ? list.map((s) => `${s.id}_change`) : list.flatMap((s) => [`${s.id}_old`, `${s.id}_new`]);
  const axis = lineAxis(rows.flatMap((r) => keys.map((k) => r[k])).filter((v) => v != null), { zero: unit === "change" });
  const tickFmt = (v) => bn(v, { decimals: tickDecimals(axis.ticks) });
  // Even years; every fourth on a phone
  const ticks = rows.map((r) => r.period).filter((p) => Number(p) % (narrow ? 4 : 2) === 0);
  const last = (key) => rows.findLastIndex((r) => r[key] != null);
  const legend =
    unit === "change"
      ? list.map((s, i) => ({ key: s.id, label: `${s.label}: ${file.new.label} less ${file.old.label}`, colour: colours[i], kind: "band" }))
      : list.flatMap((s, i) => [
          { key: `${s.id}_new`, label: `${list.length > 1 ? `${s.label}, ` : ""}${file.new.label}`, colour: colours[i], kind: "line" },
          { key: `${s.id}_old`, label: `${list.length > 1 ? `${s.label}, ` : ""}${file.old.label}`, colour: colours[i], kind: "dash", dash: "5 4" },
        ]);
  return (
    <figure className="cbo-budget">
      <figcaption className="cbo-budget-sentence">{budgetSentence(file, list)}</figcaption>
      <div className="cbo-budget-plot" role="img" aria-label={`${list.map((s) => s.label).join(" and ")}: ${file.old.label} and ${file.new.label} baselines`}>
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={rows} margin={{ top: 12, right: narrow ? 56 : 72, left: 0, bottom: 0 }}>
            <CartesianGrid {...GRID_PROPS} />
            <XAxis dataKey="period" tick={TICK_STYLE} axisLine={AXIS_LINE} tickLine={false} ticks={ticks} interval={0} padding={{ left: 8, right: 8 }} />
            <YAxis domain={axis.domain} ticks={axis.ticks} tickFormatter={tickFmt} tick={TICK_STYLE} axisLine={false} tickLine={false} width={tickWidth(axis.ticks, tickFmt)} />
            <Tooltip {...TOOLTIP_PROPS} content={(props) => <BudgetTooltip {...props} list={list} unit={unit} file={file} />} />
            {unit === "change" && <ReferenceLine y={0} stroke={CHART_COLOURS.zeroLine} strokeWidth={1} />}
            {unit === "change" &&
              list.map((s, i) => <Bar key={s.id} dataKey={`${s.id}_change`} name={s.label} fill={colours[i]} fillOpacity={0.8} isAnimationActive={false} maxBarSize={22} />)}
            {unit === "level" &&
              list.map((s, i) => (
                <Area key={`${s.id}-gap`} type="linear" dataKey={`${s.id}_gap`} stroke="none" fill={colours[i]} fillOpacity={0.14} isAnimationActive={false} activeDot={false} tooltipType="none" connectNulls={false} />
              ))}
            {unit === "level" &&
              list.flatMap((s, i) => {
                const lastNew = rows.at(last(`${s.id}_new`));
                const lastOld = rows.at(last(`${s.id}_old`));
                const oldBelow = lastOld && lastNew && lastOld[`${s.id}_old`] < (rows.find((r) => r.period === lastOld.period)?.[`${s.id}_new`] ?? -Infinity);
                return [
                  <Line
                    key={`${s.id}-old`}
                    {...LINE_STYLE}
                    dataKey={`${s.id}_old`}
                    name={file.old.label}
                    stroke={colours[i]}
                    strokeOpacity={0.75}
                    strokeDasharray="5 4"
                    activeDot={false}
                    connectNulls={false}
                    label={<EndLabel last={last(`${s.id}_old`)} text={shortMonth(file.old.label)} colour={colours[i]} below={oldBelow} />}
                  />,
                  <Line
                    key={`${s.id}-new`}
                    {...LINE_STYLE}
                    dataKey={`${s.id}_new`}
                    name={file.new.label}
                    stroke={colours[i]}
                    activeDot={false}
                    connectNulls={false}
                    label={<EndLabel last={last(`${s.id}_new`)} text={shortMonth(file.new.label)} colour={colours[i]} />}
                  />,
                ];
              })}
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      <LegendBox items={legend} label="Budget totals legend" />
    </figure>
  );
}
