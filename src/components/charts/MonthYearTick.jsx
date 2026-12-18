import { monthYearLabel } from "../../utils/monthTicks";
import { CHART_COLOURS } from "../../utils/chartTheme";

/** An x axis's height for the two levels: the tick's own offset (up to 12px), the year's baseline at 26px and room under it. */
export const MONTH_YEAR_HEIGHT = 44;

/**
 * A Recharts XAxis tick in two levels: the month (12px) and, under it, the
 * year in small muted type only where it changes. Pass the axis's tick
 * values as `ticks` so each tick knows the one before it.
 *
 * Use: <XAxis tick={<MonthYearTick ticks={ticks} />} ticks={ticks} interval={0} height={MONTH_YEAR_HEIGHT} />
 */
export default function MonthYearTick({ x, y, payload, ticks = [] }) {
  const value = payload?.value;
  const index = ticks.indexOf(value);
  const { month, year } = monthYearLabel(value, index > 0 ? ticks[index - 1] : null);
  return (
    <g transform={`translate(${x},${y})`}>
      <text textAnchor="middle" dy={12} fontSize={12} fill={CHART_COLOURS.tick}>
        {month}
      </text>
      {year && (
        <text textAnchor="middle" dy={26} fontSize={10} fill={CHART_COLOURS.obrText}>
          {year}
        </text>
      )}
    </g>
  );
}
