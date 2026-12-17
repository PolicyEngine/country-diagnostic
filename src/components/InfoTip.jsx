import { Info } from "lucide-react";
import Tip from "./Tip";
import "./InfoTip.css";

/**
 * A small info icon after a short name: hover, focus or tap shows the full
 * detail (definition, unit, source, baseline, provisional, lag, next
 * release) in a tooltip. Rows and card subtitles stay one line.
 *
 * @param {Object} props
 * @param {string} props.label - What it is about, for its accessible name ("CPI, 12-month rate")
 * @param {Array<[string, string|null|undefined]>|import("react").ReactNode} props.content
 *   - [term, value] rows, or any node
 */
export default function InfoTip({ label, content, size = 14 }) {
  const rows = Array.isArray(content) ? content.filter(([, value]) => value) : null;
  const body = rows ? (
    <dl className="info-tip-rows">
      {rows.map(([term, value]) => (
        <div key={term}>
          <dt>{term}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  ) : (
    content
  );
  const text = rows ? rows.map(([term, value]) => `${term}: ${value}`).join(". ") : null;
  return (
    <Tip content={body} wide>
      <button type="button" className="info-tip" aria-label={text ? `About ${label}. ${text}` : `About ${label}`}>
        <Info size={size} aria-hidden="true" />
      </button>
    </Tip>
  );
}
