import TitleIcon from "../TitleIcon";
import "./Figures.css";

/**
 * A row of plain figures at the top of a card, each with an icon, a label
 * that says what it is, the figure and a line under it: no boxes, a rule
 * between them.
 *
 * @param {{items: {key?: string, icon: string, label: React.ReactNode, value: React.ReactNode, note?: React.ReactNode}[], label?: string}} props
 */
export default function Figures({ items, label }) {
  return (
    <ul className="figures" aria-label={label}>
      {items.filter(Boolean).map((item) => (
        <li key={item.key ?? String(item.label)} className="figures-item">
          <TitleIcon name={item.icon} size={18} className="figures-icon" />
          <span className="figures-text">
            <span className="figures-label">{item.label}</span>
            <span className="figures-value">{item.value}</span>
            {item.note && <span className="figures-note">{item.note}</span>}
          </span>
        </li>
      ))}
    </ul>
  );
}
