import { staleText } from "../../utils/headline";
import { useRegistry } from "../../utils/registryContext";

/**
 * A card's foot (PLAN.md sections 2 and 4): "Data through … · Updated …",
 * and a grey note for any series not updated on time (no amber or red:
 * plan.yaml validation.staleness). "Updated" is the data job's last change
 * to any data file (the manifest's `updated`), the same date as the band.
 *
 * @param {Object} props
 * @param {string|null} props.text - "Data through …", from headline.dataThroughText
 * @param {Array<{series: {label: string}, source: Object}>} [props.stale]
 * @param {string|null} [props.updated] - In place of the registry's date (tests)
 */
export default function CardFoot({ text, stale = [], updated: given }) {
  const { updated: fromRun } = useRegistry();
  const updated = given === undefined ? fromRun : given;
  const line = [text, updated ? `Updated ${updated}` : null].filter(Boolean).join(" · ");
  if (!line && !stale.length) return null;
  return (
    <>
      {line && <p className="card-through">{line}</p>}
      {stale.map(({ series, source }) => (
        <p key={series.id ?? series.label} className="card-stale">
          {staleText(source)}
          {series.label ? `: ${series.label}` : ""}
        </p>
      ))}
    </>
  );
}
