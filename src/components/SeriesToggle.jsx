import { useRef } from "react";
import LegendBox from "./legend/LegendBox";
import "./SeriesToggle.css";

/**
 * A multi-line chart's legend, whose items show or hide their lines: one
 * compact LegendBox chip per line (aria-pressed; a filled swatch when on,
 * hollow and muted when off; tooltip "Show or hide this line"), centred
 * below the chart. Labels are short (pass `label` from displayLabel());
 * the full name is the chip's `title` and goes in About this chart. A
 * long label ends in an ellipsis; the chips wrap inside the box, never
 * wider than the card. Several can be on at once; the last one on stays
 * on. Hovering or focusing a chip brings its line forward (`onHover`).
 *
 *   const [shown, setShown] = useState(series.map((s) => s.key));
 *   <SeriesToggle series={series} shown={shown} onChange={setShown} onHover={setHovered} />
 *
 * @param {Object} props
 * @param {Array<{key: string, label: string, title?: string, colour: string, dash?: string, short?: string, shape?: "line"|"block", disabled?: boolean}>} props.series
 *   (`shape: "block"` for a filled layer: a square swatch; `disabled` for one with nothing to draw)
 * @param {string[]} props.shown - The keys of the lines drawn
 * @param {(keys: string[]) => void} props.onChange - The next keys drawn, in `series` order
 * @param {(key: string|null) => void} [props.onHover]
 * @param {string} [props.label] - What the chips are, for screen readers ("Lines")
 * @param {boolean} [props.narrow] - Short labels (`short`) where given
 * @param {Array<{key: string, label: string, fill: string}>} [props.extras] - Key
 *   items that are not lines (a shaded band), after the chips, not buttons
 */
export default function SeriesToggle({ series, shown, onChange, onHover, label = "Lines", narrow = false, extras = [] }) {
  const ref = useRef(null);
  const off = new Set(series.filter((s) => s.disabled).map((s) => s.key));
  const on = new Set(shown.filter((key) => !off.has(key)));
  const toggle = (key) => {
    if (off.has(key)) return;
    const next = new Set(on);
    if (next.has(key)) {
      // The last line on stays on: a chart with none says nothing
      if (next.size === 1) return;
      next.delete(key);
    } else {
      next.add(key);
    }
    onChange(series.map((s) => s.key).filter((k) => next.has(k)));
  };
  const items = [
    ...series.map((s) => {
      const pressed = on.has(s.key);
      const full = s.title ?? s.label;
      return {
        key: s.key,
        label: narrow && s.short ? s.short : s.label,
        title: pressed && on.size === 1 ? `${full}: at least one line stays on` : full,
        colour: s.colour,
        kind: s.shape === "block" ? "bar" : s.dash ? "dash" : "line",
        dash: s.dash,
        pressed,
        disabled: s.disabled,
        onToggle: () => toggle(s.key),
      };
    }),
    ...extras.map((item) => ({ key: item.key, label: item.label, colour: item.fill, kind: "band" })),
  ];
  // The hovered or focused chip's line, by its place among the chips
  const lineAt = (target) => {
    const chip = target?.closest?.("button.legend-chip");
    if (!chip || !ref.current) return null;
    const index = [...ref.current.querySelectorAll("button.legend-chip")].indexOf(chip);
    const s = series[index];
    return s && on.has(s.key) ? s.key : null;
  };
  const hover = onHover ? (event) => onHover(lineAt(event.target)) : undefined;
  const leave = onHover ? () => onHover(null) : undefined;
  return (
    <div ref={ref} className="series-toggle" onMouseOver={hover} onMouseLeave={leave} onFocus={hover} onBlur={leave}>
      <LegendBox items={items} label={`${label}: show or hide`} className="series-toggle-box" />
    </div>
  );
}
