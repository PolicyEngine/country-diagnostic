import { ArrowLeft, ArrowRight } from "lucide-react";
import { legendGradient } from "../../utils/deviation";
import { useCountry } from "../../utils/country";
import { usSpelling } from "../../utils/values";
import Tip from "../Tip";
import "./LegendBox.css";

/**
 * Every chart's legend: a small centred box below the chart, above the
 * card's foot (hairline border, 8px corners, soft background), holding
 * labels only. What the colours or lines mean goes in About this chart
 * ("How to read this").
 *
 * Items are swatches with labels. A toggleable item (a line the reader
 * can show or hide) is a chip with aria-pressed: a filled swatch when on,
 * hollow and muted when off. Children add anything else (the colour
 * scale).
 *
 * @param {Object} props
 * @param {Array<{key: string, label: string, title?: string, colour?: string, kind?: "line"|"dash"|"dot"|"hollow"|"band"|"bar"|"tick", dash?: string, pressed?: boolean, onToggle?: () => void, disabled?: boolean}>} [props.items]
 * @param {string} [props.label] - The box's accessible name
 */
export default function LegendBox({ items = [], label = "Legend", children = null, className = "" }) {
  if (!items.length && !children) return null;
  return (
    <div className={`legend-box ${className}`.trim()} role="group" aria-label={label}>
      {items.length > 0 && (
        <ul className="legend-items">
          {items.map((item) => (
            <li key={item.key}>
              {item.onToggle ? (
                <Tip content="Show or hide this line">
                  <button
                    type="button"
                    className={`legend-chip${item.pressed ? " is-on" : " is-off"}`}
                    aria-pressed={Boolean(item.pressed)}
                    disabled={item.disabled}
                    onClick={item.onToggle}
                    title={item.title ?? item.label}
                  >
                    <Swatch item={item} />
                    <span className="legend-label">{item.label}</span>
                  </button>
                </Tip>
              ) : (
                <span className="legend-item" title={item.title && item.title !== item.label ? item.title : undefined}>
                  <Swatch item={item} />
                  <span className="legend-label">{item.label}</span>
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      {children}
    </div>
  );
}

/** A legend item's mark, drawn in SVG so it matches the chart's. */
function Swatch({ item }) {
  const colour = item.colour ?? "currentColor";
  const kind = item.kind ?? "line";
  const on = item.onToggle ? item.pressed : true;
  return (
    <svg className={`legend-swatch is-${kind}`} width="18" height="12" viewBox="0 0 18 12" aria-hidden="true">
      {kind === "band" && <rect x="1" y="2" width="16" height="8" rx="2" fill={colour} opacity="0.35" />}
      {kind === "bar" && <rect x="3" y="1" width="12" height="10" rx="2" fill={on ? colour : "none"} stroke={colour} strokeWidth="1.5" />}
      {kind === "dot" && <circle cx="9" cy="6" r="4" fill={on ? colour : "none"} stroke={colour} strokeWidth="1.5" />}
      {kind === "hollow" && <circle cx="9" cy="6" r="3.5" fill="none" stroke={colour} strokeWidth="1.75" />}
      {kind === "tick" && <line x1="9" y1="1" x2="9" y2="11" stroke={colour} strokeWidth="2" />}
      {(kind === "line" || kind === "dash") && (
        <line
          x1="1"
          y1="6"
          x2="17"
          y2="6"
          stroke={colour}
          strokeWidth={on ? 2.5 : 1.5}
          strokeDasharray={kind === "dash" ? item.dash ?? "4 3" : item.dash}
          strokeLinecap="round"
          opacity={on ? 1 : 0.5}
        />
      )}
    </svg>
  );
}

// The scale's tick labels, from 3 SD below to 3 SD above
const TICKS = ["−3", "−2", "−1", "0", "+1", "+2", "+3"];

/**
 * The colour scale of the heat maps, dials and history: a slim rounded bar
 * with tick labels in SD under it, and "Below the 2016-19 average" and
 * "Above it" at its ends with small arrows.
 *
 * @param {Object} props
 * @param {string} [props.label] - The baseline's label, "2016-19"
 * @param {boolean} [props.compact] - Only the bar and its end labels (inline use)
 */
export function DeviationScale({ label = "2016-19", compact = false }) {
  const { code } = useCountry();
  return (
    <div className={`deviation-scale${compact ? " is-compact" : ""}`} aria-label={usSpelling(`Colour scale: below the ${label} average in blue, above it in red, in standard deviations from −3 to +3`, code)} role="img">
      <span className="deviation-scale-end">
        <ArrowLeft size={12} aria-hidden="true" />
        Below the {label} average
      </span>
      <span className="deviation-scale-track">
        <span className="deviation-scale-bar" style={{ "--legend-bar": legendGradient() }} />
        {!compact && (
          <span className="deviation-scale-ticks" aria-hidden="true">
            {TICKS.map((tick) => (
              <span key={tick}>{tick}</span>
            ))}
          </span>
        )}
      </span>
      <span className="deviation-scale-end">
        Above it
        <ArrowRight size={12} aria-hidden="true" />
      </span>
    </div>
  );
}
