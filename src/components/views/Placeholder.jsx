import TitleIcon from "../TitleIcon";
import "./Placeholder.css";

/**
 * A placeholder card: where a heat map, dial or chart will go once its data
 * is in. Sentence case, neutral wording, no figures.
 *
 * @param {Object} props
 * @param {string} props.title - What will be shown
 * @param {string} [props.icon] - A TitleIcon name
 * @param {string} [props.line] - One line on what will be shown
 * @param {string[]} [props.items] - Its parts, listed under the line (a
 *   heat map's row groups)
 * @param {string} [props.itemsLabel] - What the parts are, for screen readers
 * @param {string} [props.className]
 * @param {string} [props.chip] - The chip's text ("Coming soon")
 */
export default function Placeholder({
  title,
  icon,
  line = "This chart will appear here once the data is in.",
  items,
  itemsLabel,
  className = "",
  chip = "Coming soon",
}) {
  return (
    <div className={`placeholder-card ${className}`.trim()} data-placeholder="">
      <span className="placeholder-chip">{chip}</span>
      <h3>
        {icon && <TitleIcon name={icon} />}
        <span className="title-text">{title}</span>
      </h3>
      <p>{line}</p>
      {items?.length > 0 && (
        <ul className="placeholder-items" aria-label={itemsLabel}>
          {items.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
