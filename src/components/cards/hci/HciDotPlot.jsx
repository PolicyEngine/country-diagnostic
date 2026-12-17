import Tip from "../../Tip";
import { CHART_COLOURS, DEVIATION_COLOURS } from "../../../utils/chartTheme";
import { mixHex } from "../../../utils/deviation";
import { HCI_SECTIONS, extremes, formatPts } from "./hciData";

/**
 * A dot's colour by its group's difference from all households: a light
 * red above, a light blue below (deeper the further, up to 0.5 points), a
 * mid grey level with it. Distance only, never good or bad.
 */
export function dotColour(diff) {
  if (diff == null || Math.abs(diff) < 0.05) return CHART_COLOURS.noChange;
  const t = 0.45 + 0.45 * Math.min(1, Math.abs(diff) / 0.5);
  return mixHex(DEVIATION_COLOURS.mid, diff > 0 ? DEVIATION_COLOURS.above : DEVIATION_COLOURS.below, t);
}

const at = (v, [d0, d1]) => Math.max(0, Math.min(100, ((v - d0) / (d1 - d0 || 1)) * 100));

/**
 * The latest view: one row per group in its section (Income tenth,
 * Housing, Retirement, Children), a dot and its value on a shared axis
 * fitted to the data, a stem from the all-households line, and labelled
 * vertical lines for all households and CPI. The highest and lowest
 * groups shown are marked. HTML, so the downloads redraw it (exportDomAsSvg)
 * and a screen reader reads each row.
 *
 * @param {Object} props
 * @param {Array} props.rows - The groups shown (groupRows' rows)
 * @param {"rate"|"diff"} props.measure
 * @param {{domain: [number, number], ticks: number[]}} props.axis
 * @param {Array<{key: string, label: string, value: number}>} props.refs - The labelled vertical lines
 * @param {(v: number) => string} props.fmt - A value as the measure shows it
 * @param {(v: number, last: boolean) => string} [props.tickFmt] - An axis tick (default fmt)
 * @param {string} props.period - "September 2026"
 * @param {boolean} props.provisional
 */
export default function HciDotPlot({ rows, measure, axis, refs, fmt, tickFmt = fmt, period, provisional }) {
  const key = measure === "diff" ? "diff" : "value";
  const { high, low } = extremes(rows, key);
  // No marks when every group shown has the same value
  const marked = high != null && fmt(high) !== fmt(low);
  const base = refs.find((r) => r.key === "all")?.value ?? null;
  const sections = HCI_SECTIONS.map((s) => ({ ...s, rows: rows.filter((r) => r.section === s.key) })).filter((s) => s.rows.length);
  const loose = rows.filter((r) => !r.section);
  if (loose.length) sections.push({ key: "other", label: "Other", rows: loose });
  // Reference labels closer than this share no line: the second drops a line
  const placed = [...refs].sort((a, b) => a.value - b.value).map((r, i, list) => ({
    ...r,
    x: at(r.value, axis.domain),
    level: i > 0 && Math.abs(at(r.value, axis.domain) - at(list[i - 1].value, axis.domain)) < 22 ? 1 : 0,
  }));
  return (
    <div className="chart-plot hci-dots" data-measure={measure}>
      <div className="hci-dots-head">
        <span className="hci-dots-period">
          {period}
          {provisional && (
            <Tip content="Provisional: ONS may revise these figures in its next release.">
              <span className="row-badge" tabIndex={0} aria-label="Provisional">
                P
              </span>
            </Tip>
          )}
        </span>
        <span className="hci-dots-refs" aria-hidden="true">
          {placed.map((r) => (
            <span key={r.key} className={`hci-dots-ref-label is-level-${r.level}${r.x > 70 ? " is-end" : r.x < 30 ? " is-start" : ""}`} style={{ left: `${r.x}%` }}>
              {r.label} {r.text}
            </span>
          ))}
        </span>
      </div>
      <div className="hci-dots-body">
        <div className="hci-dots-guides" aria-hidden="true">
          {axis.ticks.map((t) => (
            <span key={`g${t}`} className="hci-dots-grid" style={{ left: `${at(t, axis.domain)}%` }} />
          ))}
          {placed.map((r) => (
            <span key={`r${r.key}`} className={`hci-dots-refline is-${r.key}`} style={{ left: `${r.x}%` }} />
          ))}
        </div>
        {sections.map((s) => (
          <div key={s.key} className="hci-dots-section" role="group" aria-label={s.label}>
            <p className="hci-dots-section-label">{s.label}</p>
            <ul className="hci-dots-list">
              {s.rows.map((r) => {
                const v = r[key];
                const x = at(v, axis.domain);
                const from = base == null ? x : at(base, axis.domain);
                const mark = !marked ? null : fmt(v) === fmt(high) ? "highest" : fmt(v) === fmt(low) ? "lowest" : null;
                // The value on the side away from the all-households line, clear of the stem
                const left = x < from - 0.01;
                const words = `${r.label}: ${measure === "diff" ? formatPts(r.diff) : fmt(r.value)}${measure === "diff" ? "" : `, ${formatPts(r.diff)} against all households`}${mark ? `, ${mark} shown` : ""}`;
                return (
                  <li key={r.key} className={`hci-dots-row${mark ? ` is-${mark}` : ""}`} aria-label={words} data-group={r.key}>
                    <span className="row-name hci-dots-name">
                      <span className="row-name-text" title={r.group}>
                        {r.label}
                      </span>
                    </span>
                    <span className="hci-dots-track" aria-hidden="true">
                      <span className="hci-dots-stem" style={{ left: `${Math.min(from, x)}%`, width: `${Math.abs(x - from)}%` }} />
                      <span className="hci-dots-dot" style={{ left: `${x}%`, background: dotColour(r.diff) }} />
                      <span className={`hci-dots-value${left ? " is-left" : ""}`} style={left ? { right: `calc(${100 - x}% + 9px)` } : { left: `calc(${x}% + 9px)` }}>
                        {fmt(v)}
                        {mark && <span className="hci-dots-mark"> · {mark}</span>}
                      </span>
                    </span>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </div>
      <div className="hci-dots-axis" aria-hidden="true">
        <span />
        <span className="hci-dots-ticks">
          {axis.ticks.map((t, i) => (
            <span key={t} className="hci-dots-tick" style={{ left: `${at(t, axis.domain)}%` }}>
              {tickFmt(t, i === axis.ticks.length - 1)}
            </span>
          ))}
        </span>
      </div>
    </div>
  );
}
