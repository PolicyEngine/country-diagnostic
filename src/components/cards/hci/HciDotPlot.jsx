import { useRef } from "react";
import { createLucideIcon } from "lucide-react";
import Tip from "../../Tip";
import TitleIcon from "../../TitleIcon";
import { CHART_COLOURS, DEVIATION_COLOURS } from "../../../utils/chartTheme";
import { mixHex } from "../../../utils/deviation";
import { useWidth } from "../../../utils/useWidth";
import { HCI_SECTIONS, extremes, formatPts } from "./hciData";

/**
 * A dot's colour by its group's difference from all households: a light
 * red where its prices rose faster (worse for it, as on the heat maps), a
 * light blue where slower (deeper the further, up to 0.5 points), a mid
 * grey level with it.
 */
export function dotColour(diff) {
  if (diff == null || Math.abs(diff) < 0.05) return CHART_COLOURS.noChange;
  const t = 0.45 + 0.45 * Math.min(1, Math.abs(diff) / 0.5);
  return mixHex(DEVIATION_COLOURS.mid, diff > 0 ? DEVIATION_COLOURS.worse : DEVIATION_COLOURS.better, t);
}

// Gaps are between the figures as shown, to 1 decimal place
const round1 = (v) => Math.round(v * 10) / 10;

const at = (v, [d0, d1]) => Math.max(0, Math.min(100, ((v - d0) / (d1 - d0 || 1)) * 100));

// The plot's measures in px (cards.css): the track's margins either side,
// a reference label's row, the room either side of the track a reference
// label may use (the name and value columns are empty on its rows), and
// a label's width from its text (12px figures, with its key)
const MARGIN = { left: 6, right: 18 };
const REF_ROW = 18;
const ROOM = { left: 100, right: 40 };
const textWidth = (text) => String(text).length * 7 + 6;
const KEY_WIDTH = 16;

/** How far [a0, a1] and [b0, b1] overlap, in px (0 when apart). */
const overlap = (a0, a1, b0, b1) => Math.max(0, Math.min(a1, b1) - Math.max(a0, b0));

/**
 * Where each reference label goes: on the side of its line away from the
 * other lines (the lower one ends at its line, the higher one starts at
 * it), on the fewest rows, so no label crosses another or a line. Every
 * choice of side and row is tried (there are one or two lines).
 *
 * @param {Array<{x: number, width: number}>} refs - x and width in px, in value order
 * @param {number} width - The track's width in px
 * @returns {Array<{side: "left"|"right", level: number}>}
 */
export function placeRefLabels(refs, width) {
  const n = refs.length;
  if (!n) return [];
  const choices = [];
  const walk = (i, acc) => {
    if (i === n) return choices.push(acc);
    for (const side of ["left", "right"]) for (let level = 0; level < n; level += 1) walk(i + 1, [...acc, { side, level }]);
  };
  walk(0, []);
  const span = (r, c) => (c.side === "right" ? [r.x + 4, r.x + 4 + r.width] : [r.x - 4 - r.width, r.x - 4]);
  const cost = (combo) => {
    let total = 0;
    combo.forEach((c, i) => {
      const [a0, a1] = span(refs[i], c);
      total += 10 * (Math.max(0, -MARGIN.left - ROOM.left - a0) + Math.max(0, a1 - width - MARGIN.right - ROOM.right));
      total += c.level;
      // Outward: the lowest line's label to its left, the others' to their right
      if ((n > 1 && i === 0) !== (c.side === "left")) total += 0.1;
      combo.forEach((d, j) => {
        if (j === i) return;
        if (d.level === c.level) total += 100 * overlap(a0, a1, ...span(refs[j], d));
        // A line runs up through the rows below its label
        if (d.level > c.level && refs[j].x > a0 - 2 && refs[j].x < a1 + 2) total += 100;
      });
    });
    return total;
  };
  return choices.reduce((best, combo) => (cost(combo) < cost(best) ? combo : best));
}

// A Lucide icon of an upright stroke, drawn upright in the page and in
// the downloaded image alike (a rotated icon would lie flat in the file)
const UprightLine = createLucideIcon("upright-line", [["path", { d: "M12 3v18", key: "line" }]]);

/**
 * A reference line's key: a short upright stroke drawn as the line is,
 * solid for all households (or the card's base), dashed for the others.
 */
function RefKey({ dashed }) {
  return (
    <UprightLine
      className="hci-dots-ref-key"
      size={14}
      strokeWidth={2.5}
      strokeDasharray={dashed ? "3 2.5" : undefined}
      aria-hidden="true"
      focusable="false"
    />
  );
}

/**
 * The latest rates by group: a panel per kind of group (income, housing,
 * retirement, children; or the US's price indexes and regions), all on one
 * scale fitted to the data. Each panel has its reference lines (all
 * households and CPI) labelled once at their own lines over its rows, and
 * its own axis under them. Groups in an order (income tenths) are joined
 * from first to last; the others end in a line for the gap between their
 * highest and lowest, in points ("No gap" when level). HTML, so the
 * downloads redraw it (exportDomAsSvg) and a screen reader reads each row.
 *
 * @param {Object} props
 * @param {Array} props.rows - The groups shown (groupRows' rows; `short` and `icon` optional)
 * @param {"rate"|"diff"} props.measure
 * @param {{domain: [number, number], ticks: number[]}} props.axis
 * @param {Array<{key: string, label: string, short?: string, value: number, text: string}>} props.refs - The labelled vertical lines
 * @param {(v: number) => string} props.fmt - A value as the measure shows it
 * @param {(v: number, last: boolean) => string} [props.tickFmt] - An axis tick (default fmt)
 * @param {string} props.period - "September 2026"
 * @param {boolean} props.provisional
 * @param {Array<{key: string, label: string, icon?: string, line?: boolean}>} [props.sections]
 * @param {string} [props.against] - What a group's difference is from, in words
 * @param {boolean} [props.marks] - Mark the highest and lowest groups shown
 */
export default function HciDotPlot({ rows, measure, axis, refs, fmt, tickFmt = fmt, period, provisional, sections: kinds = HCI_SECTIONS, against = "all households", marks = true }) {
  const trackRef = useRef(null);
  const track = useWidth(trackRef);
  const px = (v) => (at(v, axis.domain) / 100) * track;
  const key = measure === "diff" ? "diff" : "value";
  const { high, low } = extremes(rows, key);
  // No marks when every group shown has the same value
  const marked = marks && high != null && fmt(high) !== fmt(low);
  const base = refs.find((r) => r.key === "all")?.value ?? null;
  const sections = kinds.map((s) => ({ ...s, rows: rows.filter((r) => r.section === s.key) })).filter((s) => s.rows.length);
  const loose = rows.filter((r) => !r.section);
  if (loose.length) sections.push({ key: "other", label: "Other", rows: loose });

  // The reference labels: "All 3.9%", each beside its own line
  const sorted = [...refs].sort((a, b) => a.value - b.value).map((r) => ({ ...r, words: `${r.short ?? r.label} ${r.text}` }));
  const sides = placeRefLabels(
    sorted.map((r) => ({ x: px(r.value), width: textWidth(r.words) + KEY_WIDTH })),
    track,
  );
  const placed = sorted.map((r, i) => ({ ...r, x: at(r.value, axis.domain), ...sides[i] }));
  const levels = placed.length ? Math.max(...placed.map((r) => r.level)) + 1 : 0;
  // A label on every tick that has room for one (every other, and so on, on a narrow plot)
  const tickText = axis.ticks.map((t, n) => tickFmt(t, n === axis.ticks.length - 1));
  const tickRoom = track / Math.max(1, axis.ticks.length - 1);
  const tickEvery = Math.max(1, Math.ceil((Math.max(...tickText.map(textWidth)) + 6) / (tickRoom || 1)));
  // Two columns of panels on a wide screen: the first kind, then the rest
  const columns = sections.length > 1 ? [sections.slice(0, 1), sections.slice(1)] : [sections];

  const row = (r, joined) => {
    const v = r[key];
    const x = at(v, axis.domain);
    const from = base == null ? x : at(base, axis.domain);
    const mark = !marked ? null : fmt(v) === fmt(high) ? "highest" : fmt(v) === fmt(low) ? "lowest" : null;
    const words = `${r.label}: ${measure === "diff" ? formatPts(r.diff) : fmt(r.value)}${measure === "diff" ? "" : `, ${formatPts(r.diff)} against ${against}`}${mark ? `, ${mark} shown` : ""}`;
    return (
      <li key={r.key} className={`hci-dots-row${mark ? ` is-${mark}` : ""}`} aria-label={words} data-group={r.key}>
        <span className="row-name hci-dots-name">
          {r.icon && <TitleIcon name={r.icon} size={14} className="hci-dots-row-icon" />}
          <span className="row-name-text" title={r.group}>
            {r.short ?? r.label}
          </span>
        </span>
        <span className="hci-dots-track" aria-hidden="true">
          {!joined && <span className="hci-dots-stem" style={{ left: `${Math.min(from, x)}%`, width: `${Math.abs(x - from)}%` }} />}
          <span className="hci-dots-dot" style={{ left: `${x}%`, background: dotColour(r.diff) }} />
        </span>
        <span className="hci-dots-value" aria-hidden="true">
          {fmt(v)}
          {mark && <span className="hci-dots-mark"> · {mark}</span>}
        </span>
      </li>
    );
  };

  const panel = (s, first) => {
    const values = s.rows.map((r) => r[key]);
    const gap = !s.line && values.length > 1 ? { from: Math.min(...values), to: Math.max(...values) } : null;
    const x0 = gap && at(gap.from, axis.domain);
    const x1 = gap && at(gap.to, axis.domain);
    const size = gap && round1(gap.to) - round1(gap.from);
    // Level to the decimal place shown: no gap to draw
    const level = gap && Math.abs(size) < 0.05;
    const gapText = gap && (level ? "No gap" : formatPts(size, { plus: false }));
    return (
      <div key={s.key} className="hci-dots-section" role="group" aria-label={s.label}>
        <p className="hci-dots-section-label">
          {s.icon && <TitleIcon name={s.icon} size={15} className="hci-dots-section-icon" />}
          {s.label}
        </p>
        {levels > 0 && (
          <div className="hci-dots-refrow" aria-hidden="true">
            <span />
            <span className="hci-dots-refs" style={{ height: `${levels * REF_ROW}px` }}>
              {placed.map((r) => (
                <span key={r.key}>
                  <span className={`hci-dots-refline is-${r.key}`} style={{ left: `${r.x}%`, top: `${(levels - 1 - r.level) * REF_ROW}px` }} />
                  <span
                    className={`hci-dots-ref-label is-${r.side}`}
                    style={{ bottom: `${r.level * REF_ROW}px`, ...(r.side === "right" ? { left: `calc(${r.x}% + 4px)` } : { right: `calc(${100 - r.x}% + 4px)` }) }}
                  >
                    <RefKey dashed={r.key !== "all"} />
                    {r.words}
                  </span>
                </span>
              ))}
            </span>
            <span />
          </div>
        )}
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
          <p className={`hci-dots-row hci-dots-gap${level ? " is-level" : ""}`}>
            <span className="hci-dots-gap-name">Gap</span>
            <span className="hci-dots-track">
              {!level && <span className="hci-dots-gap-line" style={{ left: `${x0}%`, width: `${x1 - x0}%` }} aria-hidden="true" />}
            </span>
            <span className="hci-dots-gap-value">{gapText}</span>
          </p>
        )}
        <div className="hci-dots-axis" aria-hidden="true">
          <span />
          <span className="hci-dots-ticks" ref={first ? trackRef : undefined}>
            {axis.ticks.map((t, n) =>
              n % tickEvery ? null : (
                <span key={t} className="hci-dots-tick" style={{ left: `${at(t, axis.domain)}%` }}>
                  {tickText[n]}
                </span>
              ),
            )}
          </span>
          <span />
        </div>
      </div>
    );
  };

  return (
    <div className="chart-plot hci-plot">
      <p className="hci-dots-period">
        {period}
        {provisional && (
          <Tip content="Provisional: ONS may revise these figures in its next release.">
            <span className="row-badge" tabIndex={0} aria-label="Provisional">
              P
            </span>
          </Tip>
        )}
      </p>
      <div className={`hci-dots${columns.length > 1 ? " has-columns" : ""}`} data-measure={measure}>
        {columns.map((list, i) => (
          <div key={list[0]?.key ?? i} className="hci-dots-column">
            {list.map((s, j) => panel(s, i === 0 && j === 0))}
          </div>
        ))}
      </div>
    </div>
  );
}
