import Tip from "../../Tip";
import TitleIcon from "../../TitleIcon";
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

// Gaps are between the figures as shown, to 1 decimal place
const round1 = (v) => Math.round(v * 10) / 10;

const at = (v, [d0, d1]) => Math.max(0, Math.min(100, ((v - d0) / (d1 - d0 || 1)) * 100));

/**
 * The latest rates by group: a panel per kind of group (income, housing,
 * retirement, children; or the US's price indexes and regions), all on one
 * scale fitted to the data, with the reference lines (all households and
 * CPI) labelled over each column of panels. Groups in an order (income
 * tenths) are joined from first to last; the others end in a line for the
 * gap between their highest and lowest, in points. HTML, so the downloads
 * redraw it (exportDomAsSvg) and a screen reader reads each row.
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
 * @param {Array<{key: string, label: string, icon?: string, line?: boolean}>} [props.sections]
 * @param {string} [props.against] - What a group's difference is from, in words
 * @param {boolean} [props.marks] - Mark the highest and lowest groups shown
 */
export default function HciDotPlot({ rows, measure, axis, refs, fmt, tickFmt = fmt, period, provisional, sections: kinds = HCI_SECTIONS, against = "all households", marks = true }) {
  const key = measure === "diff" ? "diff" : "value";
  const { high, low } = extremes(rows, key);
  // No marks when every group shown has the same value
  const marked = marks && high != null && fmt(high) !== fmt(low);
  const base = refs.find((r) => r.key === "all")?.value ?? null;
  const sections = kinds.map((s) => ({ ...s, rows: rows.filter((r) => r.section === s.key) })).filter((s) => s.rows.length);
  const loose = rows.filter((r) => !r.section);
  if (loose.length) sections.push({ key: "other", label: "Other", rows: loose });
  // Reference labels closer than this share no line: the second drops a line
  const placed = [...refs].sort((a, b) => a.value - b.value).map((r, i, list) => ({
    ...r,
    x: at(r.value, axis.domain),
    level: i > 0 && Math.abs(at(r.value, axis.domain) - at(list[i - 1].value, axis.domain)) < 36 ? 1 : 0,
  }));
  // Two columns of panels on a wide screen: the first kind, then the rest
  const columns = sections.length > 1 ? [sections.slice(0, 1), sections.slice(1)] : [sections];

  const row = (r, joined) => {
    const v = r[key];
    const x = at(v, axis.domain);
    const from = base == null ? x : at(base, axis.domain);
    const mark = !marked ? null : fmt(v) === fmt(high) ? "highest" : fmt(v) === fmt(low) ? "lowest" : null;
    // The value on the side away from the all-households line, clear of the stem
    const left = x < from - 0.01;
    const words = `${r.label}: ${measure === "diff" ? formatPts(r.diff) : fmt(r.value)}${measure === "diff" ? "" : `, ${formatPts(r.diff)} against ${against}`}${mark ? `, ${mark} shown` : ""}`;
    return (
      <li key={r.key} className={`hci-dots-row${mark ? ` is-${mark}` : ""}`} aria-label={words} data-group={r.key}>
        <span className="row-name hci-dots-name">
          <span className="row-name-text" title={r.group}>
            {r.label}
          </span>
        </span>
        <span className="hci-dots-track" aria-hidden="true">
          {!joined && <span className="hci-dots-stem" style={{ left: `${Math.min(from, x)}%`, width: `${Math.abs(x - from)}%` }} />}
          <span className="hci-dots-dot" style={{ left: `${x}%`, background: dotColour(r.diff) }} />
          <span className={`hci-dots-value${left ? " is-left" : ""}`} style={left ? { right: `calc(${100 - x}% + 9px)` } : { left: `calc(${x}% + 9px)` }}>
            {fmt(v)}
            {mark && <span className="hci-dots-mark"> · {mark}</span>}
          </span>
        </span>
      </li>
    );
  };

  const panel = (s) => {
    const values = s.rows.map((r) => r[key]);
    const gap = !s.line && values.length > 1 ? { from: Math.min(...values), to: Math.max(...values) } : null;
    const x0 = gap && at(gap.from, axis.domain);
    const x1 = gap && at(gap.to, axis.domain);
    return (
      <div key={s.key} className="hci-dots-section" role="group" aria-label={s.label}>
        <p className="hci-dots-section-label">
          {s.icon && <TitleIcon name={s.icon} size={15} className="hci-dots-section-icon" />}
          {s.label}
        </p>
        <div className="hci-dots-body">
          <div className="hci-dots-guides" aria-hidden="true">
            {axis.ticks.map((t) => (
              <span key={`g${t}`} className="hci-dots-grid" style={{ left: `${at(t, axis.domain)}%` }} />
            ))}
            {placed.map((r) => (
              <span key={`r${r.key}`} className={`hci-dots-refline is-${r.key}`} style={{ left: `${r.x}%` }} />
            ))}
            {s.line && s.rows.length > 1 && (
              <svg className="hci-dots-join" viewBox={`0 0 100 ${s.rows.length}`} preserveAspectRatio="none">
                <polyline
                  points={s.rows.map((r, i) => `${at(r[key], axis.domain)},${i + 0.5}`).join(" ")}
                  fill="none"
                  stroke={CHART_COLOURS.noChange}
                  strokeWidth="2"
                  vectorEffect="non-scaling-stroke"
                />
              </svg>
            )}
          </div>
          <ul className="hci-dots-list">{s.rows.map((r) => row(r, s.line))}</ul>
        </div>
        {gap && (
          <p className="hci-dots-row hci-dots-gap">
            <span className="hci-dots-gap-name">Gap</span>
            <span className="hci-dots-track">
              <span className="hci-dots-gap-line" style={{ left: `${x0}%`, width: `${x1 - x0}%` }} aria-hidden="true" />
              <span className="hci-dots-gap-value" style={{ left: `calc(${x1}% + 9px)` }}>
                {formatPts(round1(gap.to) - round1(gap.from), { plus: false })}
              </span>
            </span>
          </p>
        )}
      </div>
    );
  };

  return (
    <div className="chart-plot hci-plot">
    <div className={`hci-dots${columns.length > 1 ? " has-columns" : ""}`} data-measure={measure}>
      {columns.map((list, i) => (
        <div key={list[0]?.key ?? i} className="hci-dots-column">
          <div className="hci-dots-head">
            <span className="hci-dots-period">
              {i === 0 && period}
              {i === 0 && provisional && (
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
          {list.map(panel)}
          <div className="hci-dots-axis" aria-hidden="true">
            <span />
            <span className="hci-dots-ticks">
              {axis.ticks.map((t, n) => (
                <span key={t} className="hci-dots-tick" style={{ left: `${at(t, axis.domain)}%` }}>
                  {tickFmt(t, n === axis.ticks.length - 1)}
                </span>
              ))}
            </span>
          </div>
        </div>
      ))}
    </div>
    </div>
  );
}
