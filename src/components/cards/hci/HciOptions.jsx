import { RotateCcw } from "lucide-react";

/**
 * A multi-select row of chips (aria-pressed), for a ControlBar group with
 * `control` and `multi`: each chip shows or hides one section. The last
 * chip left on cannot be turned off, so the chart is never empty.
 *
 * @param {Object} props
 * @param {Array<{value: string, label: string, note?: string}>} props.options
 * @param {string[]} props.value - The chosen values
 * @param {(next: string[]) => void} props.onChange
 */
export function ChipSelect({ options, value, onChange }) {
  const toggle = (key) => {
    const on = value.includes(key);
    if (on && value.length === 1) return;
    onChange(on ? value.filter((v) => v !== key) : options.map((o) => o.value).filter((v) => v === key || value.includes(v)));
  };
  return (
    <div className="hci-chips">
      {options.map((o) => {
        const on = value.includes(o.value);
        return (
          <button
            key={o.value}
            type="button"
            className={`hci-chip${on ? " is-on" : ""}`}
            aria-pressed={on}
            disabled={on && value.length === 1}
            onClick={() => toggle(o.value)}
          >
            {o.label}
            {o.note && <span className="hci-chip-note">{o.note}</span>}
          </button>
        );
      })}
    </div>
  );
}

/** Back to the card's defaults; greyed out when already there. */
export function ResetButton({ onReset, isDefault }) {
  return (
    <button type="button" className="hci-reset" onClick={onReset} disabled={isDefault}>
      <RotateCcw size={14} strokeWidth={1.75} aria-hidden="true" />
      Reset
    </button>
  );
}
