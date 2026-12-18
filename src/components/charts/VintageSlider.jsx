import { useId } from "react";
import { Highlighter } from "lucide-react";

/**
 * Choose one forecast to highlight on the vintages chart (adapted from the
 * template's YearSlider, without its play button): a range input over the
 * forecasts shown, oldest to latest, so the arrow keys, Home and End step
 * through them. Its value reads as the forecast's date ("October 2026").
 *
 * @param {Object} props
 * @param {Array<{id: string, label: string}>} props.vintages - Oldest first
 * @param {string} props.value - The chosen vintage's id
 * @param {(id: string) => void} props.onChange
 */
export default function VintageSlider({ vintages, value, onChange }) {
  const id = useId();
  const index = Math.max(0, vintages.findIndex((v) => v.id === value));
  if (vintages.length < 2) return null;
  return (
    <div className="vintage-slider">
      <label htmlFor={id} className="vintage-slider-label">
        <Highlighter size={14} aria-hidden="true" />
        Highlight a forecast
      </label>
      <input
        id={id}
        type="range"
        min={0}
        max={vintages.length - 1}
        step={1}
        value={index}
        aria-valuetext={`${vintages[index].label} forecast`}
        onChange={(event) => onChange(vintages[Number(event.target.value)].id)}
      />
      <output htmlFor={id} className="vintage-slider-value">
        {vintages[index].label}
      </output>
    </div>
  );
}
