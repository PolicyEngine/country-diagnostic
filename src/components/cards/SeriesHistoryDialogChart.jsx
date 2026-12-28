import { CartesianGrid, Line, LineChart, ReferenceArea, ReferenceDot, ReferenceLine, Tooltip, XAxis, YAxis } from "recharts";
import ChartTooltip, { TOOLTIP_PROPS } from "../ChartTooltip";
import MonthYearTick, { MONTH_YEAR_HEIGHT } from "../charts/MonthYearTick";
import useElementWidth from "../../hooks/useElementWidth";
import { ACTIVE_DOT, AXIS_LINE, CHART_COLOURS, LINE_STYLE, GRID_PROPS, REFERENCE_DASH, TICK_STYLE, axisWidth, tickTextWidth, useViewportMatch } from "../../utils/chartTheme";
import { tileTone } from "../../utils/deviation";
import { formatPeriod, monthFromOrdinal, periodOrdinal } from "../../utils/periods";
import { formatValue } from "../../utils/values";

// Round steps for the y axis: 1, 2 and 5 times a power of ten
const niceStep = (raw) => {
  const power = 10 ** Math.floor(Math.log10(raw));
  const m = raw / power;
  // The nearest round step, so the axis keeps about five ticks
  const step = m < 1.5 ? 1 : m < 3 ? 2 : m < 7 ? 5 : 10;
  return step * power;
};

/** The fewest decimals (up to 3) that print every tick exactly: "2%", "0.5%", never 2.5 as "3%". */
export function exactDecimals(ticks) {
  for (let d = 0; d < 3; d += 1) {
    if (ticks.every((t) => Math.abs(Number(t.toFixed(d)) - t) < 1e-9)) return d;
  }
  return 3;
}
const clean = (v) => Math.round(v * 1e9) / 1e9 || 0;

/**
 * A y axis fitted to the values (not from zero): round ticks, about five,
 * with the ends on the nearest half step. Returns { domain, ticks }.
 *
 * @param {number[]} values
 */
export function historyAxis(values) {
  const vals = values.filter((v) => v != null && Number.isFinite(v));
  if (!vals.length) return { domain: [0, 1], ticks: [0, 1] };
  let lo = Math.min(...vals);
  let hi = Math.max(...vals);
  if (hi - lo < 1e-9) {
    lo -= Math.abs(lo) * 0.1 || 1;
    hi += Math.abs(hi) * 0.1 || 1;
  }
  const step = niceStep((hi - lo) / 5);
  // The ends on half steps, so a value just past a tick adds half a step, not a whole one
  const grain = step / 2;
  const domain = [clean(Math.floor(lo / grain + 1e-9) * grain), clean(Math.ceil(hi / grain - 1e-9) * grain)];
  const ticks = [];
  for (let k = Math.ceil(domain[0] / step - 1e-9); k <= Math.floor(domain[1] / step + 1e-9); k += 1) ticks.push(clean(k * step));
  return { domain, ticks };
}

// Month steps the x axis may take, and the least px between two labels
const MONTH_STEPS = [1, 2, 3, 6, 12, 24, 36, 60, 120];
const MIN_TICK_GAP = 56;

/**
 * The x axis's ticks, as month ordinals (year × 12 + month − 1), from
 * `first` to `last`: every 1, 2, 3 or 6 months (a month on each, the year
 * where it changes), or each January of every 1, 2, 3, 5 or 10 years, as
 * many as fit `plotWidth`. `years` says the ticks are whole years.
 */
export function historyTicks(first, last, plotWidth) {
  const most = Math.max(2, Math.floor((plotWidth || 640) / MIN_TICK_GAP));
  const span = Math.max(1, last - first);
  const step = MONTH_STEPS.find((s) => span / s <= most) ?? 120;
  const ticks = [];
  for (let o = first; o <= last; o += 1) {
    if (step < 12 ? o % step === 0 : o % 12 === 0 && Math.floor(o / 12) % (step / 12) === 0) ticks.push(o);
  }
  return { ticks, years: step >= 12 };
}

/** A year-only tick, for a long range (each January). */
function YearTick({ x, y, payload }) {
  return (
    <g transform={`translate(${x},${y})`}>
      <text textAnchor="middle" dy={14} fontSize={12} fill={CHART_COLOURS.tick}>
        {Math.floor(payload.value / 12)}
      </text>
    </g>
  );
}

/** The latest value's label, left of its dot: "3.6% Oct 2026". */
function LatestLabel({ viewBox, text }) {
  if (!viewBox) return null;
  const cx = viewBox.x + viewBox.width / 2;
  const cy = viewBox.y + viewBox.height / 2;
  return (
    <text
      x={cx - 10}
      y={cy - 10}
      textAnchor="end"
      fontSize={12}
      fontWeight={600}
      fill={CHART_COLOURS.ink}
      stroke={CHART_COLOURS.surface}
      strokeWidth={4}
      paintOrder="stroke"
      className="history-latest-label"
    >
      {text}
    </text>
  );
}

/** The dialog's one label over its breaks: in the room above the plot, clear of the lines and the baseline's label. */
function DialogGapLabel({ viewBox, text, right }) {
  if (!viewBox) return null;
  const y = viewBox.y - 7;
  return (
    <g className="chart-gap-label">
      <line x1={viewBox.x} x2={viewBox.x} y1={y - 9} y2={viewBox.y + 6} stroke={CHART_COLOURS.tick} strokeDasharray="2 2" />
      <text x={right ? viewBox.x - 5 : viewBox.x + 5} y={y} textAnchor={right ? "end" : "start"} fontSize={12} fill={CHART_COLOURS.obrText}>
        {text}
      </text>
    </g>
  );
}

/**
 * The history dialog's chart: the series as straight segments in brand
 * teal, the 2016-19 years shaded and labelled "2016-19 baseline", the
 * 2016-19 average as a dashed line inside a faint ±1 SD band, the target
 * line where one exists, and a dot on the latest value in its tile colour
 * with "3.6% Oct 2026" beside it. The y unit is in the ticks; the x axis
 * has two-level month and year ticks (years alone on a long range).
 *
 * @param {Object} props
 * @param {Array<{x: number, period: string, value: number}>} props.rows
 * @param {string} props.unit
 * @param {number} props.decimals
 * @param {{mean: number, sd: number, low: number, high: number}|null} props.base
 * @param {{value: number, label: string}|null} props.target
 * @param {number|null} props.latestZ
 * @param {"higher"|"lower"|"neutral"|null} [props.good] - Which way is better, for the latest dot's colour
 * @param {string} [props.latestPeriod] - The latest period, short ("Oct 2026", "Aug-Oct 2026")
 * @param {(period: string) => string} [props.periodName] - A period in full, for the tooltip ("August to October 2026")
 * @param {string} props.name - The line's name, for the tooltip
 * @param {string} props.label - The plot's text equivalent
 * @param {{start: string, end: string}} props.baseline
 * @param {string} props.baselineText - "2016-19"
 * @param {boolean} [props.animate]
 */
export default function SeriesHistoryDialogChart({ rows, unit, decimals, base, target, latestZ, good = null, latestPeriod, periodName = formatPeriod, name, label, baseline, baselineText, animate = true, gaps = null }) {
  const [ref, measured] = useElementWidth();
  const phone = useViewportMatch("(max-width: 600px)");
  // jsdom measures nothing: lay out at a usual dialog width
  const width = measured || 720;
  const height = phone ? 260 : 340;
  const fmt = (v) => formatValue(v, unit, { decimals });
  const values = [...rows.map((r) => r.value), ...(base ? [base.low, base.high, base.mean] : []), ...(target ? [target.value] : [])];
  const y = historyAxis(values);
  const tickDp = exactDecimals(y.ticks);
  const yFormat = (v) => formatValue(v, unit, { decimals: tickDp });
  const yWidth = axisWidth(y.ticks, yFormat, { title: false }) + 12;
  const first = rows[0]?.x ?? 0;
  const last = rows.at(-1)?.x ?? 1;
  const margin = { top: 22, right: 20, left: 0, bottom: 0 };
  const plotWidth = Math.max(0, width - yWidth - margin.right);
  const x = historyTicks(first, last, plotWidth);
  const tickPeriods = x.ticks.map(monthFromOrdinal);
  const bandFrom = Math.max(first, periodOrdinal(baseline.start));
  const bandTo = Math.min(last, periodOrdinal(baseline.end));
  const latest = rows.findLast((r) => r.value != null);
  // Breaks (gaps): a tooltip note by x, and the one label at the latest
  const gapAt = new Map((gaps?.periods ?? []).map((p) => [periodOrdinal(p), p]));
  const lastGap = gaps?.periods?.length ? periodOrdinal(gaps.periods.at(-1)) : null;
  const gapRight = lastGap != null && last - lastGap < (last - first) * 0.4;
  // The short words where the full ones would run past the plot's left half
  const gapText = gaps?.label && tickTextWidth(gaps.label, 12) > plotWidth * 0.5 ? gaps.short : gaps?.label;
  const tone = tileTone(latestZ, good);

  return (
    <div ref={ref} className="history-chart" role="img" aria-label={label}>
      <LineChart width={width} height={height} data={rows} margin={margin} accessibilityLayer={false}>
        <CartesianGrid {...GRID_PROPS} />
        {/* The 2016-19 years, shaded and labelled */}
        {bandFrom < bandTo && (
          <ReferenceArea
            x1={bandFrom}
            x2={bandTo}
            fill={CHART_COLOURS.highlightBand}
            fillOpacity={1}
            stroke="none"
            ifOverflow="hidden"
            className="history-baseline-years"
            label={{ value: `${baselineText} baseline`, position: "insideTop", fontSize: 11, fill: CHART_COLOURS.axisTitle, offset: 6 }}
          />
        )}
        {/* The 2016-19 average ± 1 SD: a faint band, the average dashed */}
        {base && <ReferenceArea y1={base.low} y2={base.high} fill={CHART_COLOURS.reference} fillOpacity={0.1} stroke="none" ifOverflow="hidden" className="history-sd-band" />}
        {base && <ReferenceLine y={base.mean} stroke={CHART_COLOURS.reference} strokeWidth={1.5} strokeDasharray={REFERENCE_DASH} className="history-average" />}
        {target && <ReferenceLine y={target.value} stroke={CHART_COLOURS.ink} strokeWidth={1.25} className="history-target" />}
        <XAxis
          type="number"
          dataKey="x"
          domain={[first, last]}
          ticks={x.ticks}
          interval={0}
          height={x.years ? 26 : MONTH_YEAR_HEIGHT}
          tickLine={false}
          axisLine={AXIS_LINE}
          tick={x.years ? <YearTick /> : (props) => <MonthYearTick {...props} payload={{ ...props.payload, value: monthFromOrdinal(props.payload.value) }} ticks={tickPeriods} />}
          allowDataOverflow
        />
        <YAxis
          type="number"
          domain={y.domain}
          ticks={y.ticks}
          width={yWidth}
          tick={TICK_STYLE}
          tickFormatter={yFormat}
          tickLine={false}
          axisLine={false}
          allowDataOverflow
        />
        <Tooltip
          // A month without a value still says why; recharts hides the box otherwise
          filterNull={false}
          content={(props) => (
            <ChartTooltip
              {...props}
              // The value as the headline prints it: a change carries its own sign, and no change is a reading too
              payload={props.payload?.filter((p) => p.dataKey === "value" && p.value != null).map((p) => ({ ...p, text: fmt(p.value) }))}
              showZero
              format={(v) => fmt(v)}
              labelFormat={(v) => periodName(gapAt.get(v) ?? rows.find((r) => r.x === v)?.period ?? monthFromOrdinal(v))}
              labelNote={gapAt.has(props.label) ? gaps.note(gapAt.get(props.label)) : null}
            />
          )}
          {...TOOLTIP_PROPS}
        />
        <Line
          {...LINE_STYLE}
          dataKey="value"
          name={name}
          stroke={CHART_COLOURS.brand}
          activeDot={{ ...ACTIVE_DOT, fill: CHART_COLOURS.brand }}
          isAnimationActive={animate}
          className="history-line"
        />
        {(gaps?.bridges ?? []).map((key) => (
          <Line key={key} type="linear" dataKey={key} stroke={CHART_COLOURS.brand} strokeOpacity={0.6} strokeWidth={1.5} strokeDasharray="2 3" dot={false} activeDot={false} connectNulls isAnimationActive={false} className="chart-gap-bridge" />
        ))}
        {gaps?.label && <ReferenceLine x={lastGap} stroke="none" ifOverflow="hidden" label={<DialogGapLabel text={gapText} right={gapRight} />} />}
        {latest && (
          <ReferenceDot
            x={latest.x}
            y={latest.value}
            r={5.5}
            fill={tone?.background ?? CHART_COLOURS.brand}
            stroke={CHART_COLOURS.ink}
            strokeWidth={1.5}
            ifOverflow="visible"
            className="history-latest"
            label={<LatestLabel text={`${fmt(latest.value)} ${latestPeriod ?? formatPeriod(latest.period, { short: true })}`} />}
          />
        )}
      </LineChart>
    </div>
  );
}
