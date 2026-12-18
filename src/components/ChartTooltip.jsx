import "./ChartTooltip.css";

/** A signed value with a true minus, for tooltips. */
export const signed = (text, value) => (value < 0 ? `−${text}` : text);

/**
 * One tooltip for every Recharts chart: dark text, a swatch per row, label
 * left and value right; an optional total row bold under a hairline.
 *
 * Use as <Tooltip content={<ChartTooltip format={…} … />} {...TOOLTIP_PROPS} />.
 *
 * @param {Object} props
 * @param {(value: number) => string} props.format - Absolute value text
 * @param {(label: any) => string} [props.labelFormat]
 * @param {string} [props.netKey] - dataKey of a total series, shown last
 * @param {string} [props.netLabel]
 * @param {{key: string, label: string, color: string}} [props.single] - Show
 *   one value from the hovered point instead of the series
 * @param {boolean} [props.showPlus] - Mark rises with "+" as well as falls
 *   with "−" (for changes)
 * @param {boolean} [props.showZero] - Keep rows whose value is zero (by
 *   default they are left out)
 * @param {(point: Object) => string|string[]|null} [props.note] - Lines
 *   under the rows from the hovered point
 */
function ChartTooltip({
  active,
  payload,
  label,
  format,
  labelFormat = (value) => value,
  netKey,
  netLabel = "Total",
  single,
  showPlus = false,
  showZero = false,
  note,
  // A line under the label even when the point has no values (a break: "No data…")
  labelNote = null,
}) {
  if (!active || (!payload?.length && !labelNote)) return null;
  payload = payload ?? [];
  const singleRows = single
    ? [
        {
          key: single.key,
          name: single.label,
          value: Number(payload[0].payload?.[single.key]),
          color: single.color,
        },
      ]
    : null;
  const rows =
    singleRows ??
    payload
      .filter((entry) => entry.dataKey !== netKey && entry.value !== null && entry.value !== undefined)
      .filter((entry) => showZero || Math.abs(Number(entry.value)) > 1e-9)
      .map((entry) => ({
        key: String(entry.dataKey),
        name: entry.name,
        value: Number(entry.value),
        text: entry.text,
        color: entry.color ?? entry.fill ?? entry.stroke,
      }));
  const net = netKey ? payload.find((entry) => entry.dataKey === netKey) : null;
  const noteLines = [].concat((note ? note(payload[0]?.payload) : null) ?? []).filter(Boolean);
  const valueText = (value) =>
    showPlus && value > 0 ? `+${format(value)}` : signed(format(Math.abs(value)), value);

  return (
    <div className="chart-tooltip">
      <p className="chart-tooltip-label">{labelFormat(label)}</p>
      {labelNote && <p className="chart-tooltip-note">{labelNote}</p>}
      <div className="chart-tooltip-section">
        {rows.map((row) => (
          <div key={row.key} className="chart-tooltip-row">
            <span className="chart-tooltip-swatch" style={{ background: row.color }} />
            <span className="chart-tooltip-name">{row.name}</span>
            <span className="chart-tooltip-value">{row.text ?? valueText(row.value)}</span>
          </div>
        ))}
      </div>
      {net && net.value !== null && net.value !== undefined && (
        <div className="chart-tooltip-row chart-tooltip-net">
          <span className="chart-tooltip-swatch chart-tooltip-swatch-line" />
          <span className="chart-tooltip-name">{netLabel}</span>
          <span className="chart-tooltip-value">{valueText(Number(net.value))}</span>
        </div>
      )}
      {noteLines.map((line) => (
        <p key={line} className="chart-tooltip-note">{line}</p>
      ))}
    </div>
  );
}

// On a touch screen (no hover) a chart's tooltip opens on a tap
const TOUCH =
  typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(hover: none)").matches;

/**
 * Placement shared by every chart: beside the hovered column (right by
 * default, flipped left near the right edge, as Recharts does), 12px away,
 * and kept inside the plot so it never covers the title or description.
 */
export const TOOLTIP_PROPS = {
  trigger: TOUCH ? "click" : "hover",
  offset: 12,
  allowEscapeViewBox: { x: false, y: false },
  isAnimationActive: false,
  wrapperStyle: { zIndex: 20, pointerEvents: "none" },
};

export default ChartTooltip;
