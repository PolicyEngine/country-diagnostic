import { useContext } from "react";
import TitleIcon from "../TitleIcon";
import { CardIconContext } from "../ChartCard";
import "./Placeholder.css";
import { Hourglass, LoaderCircle, TriangleAlert } from "lucide-react";

// The chip's status icon, in the chip's own grey (never amber)
const CHIP_ICONS = { "Coming soon": Hourglass, Loading: LoaderCircle, "Not loaded": TriangleAlert };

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
  const ChipIcon = CHIP_ICONS[chip] ?? Hourglass;
  const contextIcon = useContext(CardIconContext);
  const titleIcon = icon ?? contextIcon;
  return (
    <div className={`placeholder-card ${className}`.trim()} data-placeholder="">
      <span className="placeholder-chip">
        <ChipIcon size={14} aria-hidden="true" />
        {chip}
      </span>
      <h3>
        {titleIcon && <TitleIcon name={titleIcon} />}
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
