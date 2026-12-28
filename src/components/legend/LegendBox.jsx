import { ArrowLeft, ArrowRight } from "lucide-react";
import { legendGradient } from "../../utils/deviation";
import { useCountry } from "../../utils/country";
import { usSpelling } from "../../utils/values";
import Tip from "../Tip";
import "./LegendBox.css";

/**
 * Every chart's legend: centred below the chart, above the card's foot,
 * with no box around it, holding labels only. What the colours or lines mean goes in About this chart
 * ("How to read this").
 *
 * Items are swatches with labels. A toggleable item (a line the reader
 * can show or hide) is a chip with aria-pressed: a filled swatch when on,
 * hollow and muted when off. Children add anything else (the colour
 * scale).
 *
 * @param {Object} props
 * @param {Array<{key: string, label: string, title?: string, colour?: string, kind?: "line"|"dash"|"dot"|"diamond"|"hollow"|"band"|"bar"|"tick", dash?: string, pressed?: boolean, onToggle?: () => void, disabled?: boolean}>} [props.items]
 * @param {string} [props.label] - Its accessible name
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
export function Swatch({ item }) {
  const colour = item.colour ?? "currentColor";
  const kind = item.kind ?? "line";
  const on = item.onToggle ? item.pressed : true;
  return (
    <svg className={`legend-swatch is-${kind}`} width="18" height="12" viewBox="0 0 18 12" aria-hidden="true">
      {kind === "band" && <rect x="1" y="2" width="16" height="8" rx="2" fill={colour} opacity="0.35" />}
      {kind === "bar" && <rect x="3" y="1" width="12" height="10" rx="2" fill={on ? colour : "none"} stroke={colour} strokeWidth="1.5" />}
      {kind === "dot" && <circle cx="9" cy="6" r="4" fill={on ? colour : "none"} stroke={colour} strokeWidth="1.5" />}
      {kind === "diamond" && <path d="M9 1 L14 6 L9 11 L4 6 Z" fill={on ? colour : "none"} stroke={colour} strokeWidth="1.5" strokeLinejoin="round" />}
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

// The scale's tick labels: distance from the average in SD, either side
const TICKS = ["3", "2", "1", "0", "1", "2", "3"];

/**
 * The colour scale of the heat maps, dials and history: a slim rounded bar
 * from blue (better than the 2016-19 average) through near-white to red
 * (worse), with "Better than the 2016-19 average" and "Worse" at its ends,
 * tick labels in SD under it, and a small key for the measures with no
 * better direction: teal above the average, grey below it.
 *
 * @param {Object} props
 * @param {string} [props.label] - The baseline's label, "2016-19"
 * @param {boolean} [props.compact] - Only the bars and their end labels (inline use)
 * @param {boolean} [props.neutral] - Show the neutral key (default true)
 */
export function DeviationScale({ label = "2016-19", compact = false, neutral = true }) {
  const { code } = useCountry();
  return (
    <div className={`deviation-legend${compact ? " is-compact" : ""}`}>
      <div
        className={`deviation-scale${compact ? " is-compact" : ""}`}
        aria-label={usSpelling(`Colour scale: blue where a measure is better than its ${label} average, red where it is worse, deeper further away, up to 3 standard deviations`, code)}
        role="img"
      >
        <span className="deviation-scale-end">
          <ArrowLeft size={12} aria-hidden="true" />
          Better than the {label} average
        </span>
        <span className="deviation-scale-track">
          <span className="deviation-scale-bar" style={{ "--legend-bar": legendGradient() }} />
          {!compact && (
            <span className="deviation-scale-ticks" aria-hidden="true">
              {TICKS.map((tick, i) => (
                <span key={i}>{tick}</span>
              ))}
            </span>
          )}
        </span>
        <span className="deviation-scale-end">
          Worse
          <ArrowRight size={12} aria-hidden="true" />
        </span>
      </div>
      {neutral && (
        <p className="deviation-neutral" role="img" aria-label={usSpelling(`Measures with neither direction better: teal above the ${label} average, grey below it`, code)}>
          <span>Neither better nor worse:</span>{" "}
          <span className="deviation-neutral-item">
            <span className="deviation-neutral-swatch is-high" aria-hidden="true" />
            above
          </span>{" "}
          <span aria-hidden="true">/</span>{" "}
          <span className="deviation-neutral-item">
            <span className="deviation-neutral-swatch is-low" aria-hidden="true" />
            below
          </span>
        </p>
      )}
    </div>
  );
}
