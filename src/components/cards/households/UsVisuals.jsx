import { DatabaseZap, Hourglass } from "lucide-react";
import { CartesianGrid, Line, LineChart, ReferenceArea, ResponsiveContainer, XAxis, YAxis } from "recharts";
import TitleIcon from "../../TitleIcon";
import { lineAxis } from "../../charts/HistoryChart";
import { AXIS_LINE, CHART_COLOURS, GRID_PROPS, TICK_STYLE, axisWidth } from "../../../utils/chartTheme";
import { formatPeriod } from "../../../utils/periods";
import "./UsVisuals.css";

/**
 * The US Households cards' own small visuals: paired bars for a COLA's
 * dollar amounts, the CPI-W line it is worked out from, and the card's
 * data tag where its dates are not a period ("Amounts for 2027").
 */

/**
 * A card's data tag in the shared date-tag style, its words as they are:
 * for a card whose data is not "through" a period, so no hidden "Data
 * through" goes before it. Its dates still go into About this chart.
 */
export function DataTag({ text }) {
  if (!text) return null;
  return (
    <div className="date-tags">
      <span className="date-tag is-data">
        <DatabaseZap size={13} aria-hidden="true" />
        {text}
      </span>
    </div>
  );
}

/** A quiet line on what is not known yet, with its hourglass. */
export function NotKnownYet({ title, children }) {
  return (
    <p className="us-not-known">
      <Hourglass size={14} aria-hidden="true" />
      <span>
        <strong>{title}</strong> {children}
      </span>
    </p>
  );
}

/**
 * Two amounts each, before and after, as zero-based bars on one scale
 * across every panel, the increase the most prominent figure.
 *
 * @param {Object} props
 * @param {Array<{key: string, icon?: string, label: string, from: number, to: number, fromText: string, toText: string, changeText: string, unit?: string}>} props.rows
 * @param {[string, string]} props.years
 */
export function PairedBars({ rows, years }) {
  const max = Math.max(1, ...rows.flatMap((r) => [r.from, r.to]));
  const width = (v) => `${Math.max(0, (v / max) * 100)}%`;
  return (
    <ul className="paired-bars">
      {rows.map((r) => (
        <li key={r.key}>
          <p className="paired-bars-head">
            <span className="paired-bars-name">
              {r.icon && <TitleIcon name={r.icon} size={16} className="paired-bars-icon" />}
              {r.label}
            </span>
            <span className="paired-bars-change">
              {r.changeText}
              {r.unit && <span className="paired-bars-unit"> {r.unit}</span>}
            </span>
          </p>
          <span className="paired-bars-pair">
            {[
              [years[0], r.from, r.fromText, "is-before"],
              [years[1], r.to, r.toText, "is-after"],
            ].map(([year, value, text, kind]) => (
              <span key={year} className={`paired-bars-row ${kind}`}>
                <span className="paired-bars-year">{year}</span>
                <span className="paired-bars-track" aria-hidden="true">
                  <span className="paired-bars-fill" style={{ width: width(value) }} />
                </span>
                <span className="paired-bars-value">{text}</span>
              </span>
            ))}
          </span>
        </li>
      ))}
    </ul>
  );
}

/**
 * Amounts' percentage changes as zero-based bars on one scale, each with
 * what it is and its two amounts.
 *
 * @param {Object} props
 * @param {Array<{key: string, icon?: string, label: string, sub?: React.ReactNode, pct: number|null, pctText: string}>} props.rows
 */
export function ChangeBars({ rows }) {
  const max = Math.max(0.1, ...rows.map((r) => Math.abs(r.pct ?? 0)));
  return (
    <ul className="change-bars">
      {rows.map((r) => (
        <li key={r.key}>
          {r.icon && <TitleIcon name={r.icon} size={18} className="change-bars-icon" />}
          <span className="change-bars-name">
            {r.label}
            {r.sub && <span className="change-bars-sub">{r.sub}</span>}
          </span>
          <span className="change-bars-mark">
            <span className="change-bars-track" aria-hidden="true">
              <span className="change-bars-fill" style={{ width: `${(Math.abs(r.pct ?? 0) / max) * 100}%` }} />
            </span>
            <span className="change-bars-value">{r.pctText}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}

const STRIP_HEIGHT = 132;
const index = (v) => v.toFixed(1);

/**
 * A slim line of a monthly index with the quarters a figure is worked out
 * from shaded and named (2px line, no markers).
 *
 * @param {Object} props
 * @param {Array<{period: string, value: number|null}>} props.points
 * @param {Array<{key: string, from: string, to: string, label: string}>} props.quarters
 * @param {string} props.label - The chart's text equivalent
 */
export function QuarterLine({ points, quarters, label }) {
  const axis = lineAxis(points.map((p) => p.value));
  const ticks = points.map((p) => p.period).filter((p) => /-(01|07)$/.test(p));
  return (
    <div className="quarter-line" role="img" aria-label={label}>
      <ResponsiveContainer width="100%" height={STRIP_HEIGHT}>
        <LineChart data={points} margin={{ top: 18, right: 12, left: 0, bottom: 0 }}>
          <CartesianGrid {...GRID_PROPS} />
          {quarters.map((q) => (
            <ReferenceArea
              key={q.key}
              x1={q.from}
              x2={q.to}
              fill={CHART_COLOURS.highlightBand}
              fillOpacity={1}
              ifOverflow="extendDomain"
              label={{ value: q.label, position: "insideTop", fontSize: 11, fontWeight: 600, fill: CHART_COLOURS.brandText, dy: -16 }}
            />
          ))}
          <XAxis dataKey="period" ticks={ticks} tickFormatter={(p) => formatPeriod(p, { short: true })} tick={TICK_STYLE} axisLine={AXIS_LINE} tickLine={false} interval={0} />
          <YAxis domain={axis.domain} ticks={axis.ticks} tickFormatter={index} tick={TICK_STYLE} axisLine={false} tickLine={false} width={axisWidth(axis.ticks, index, { title: false }) + 8} />
          <Line dataKey="value" stroke={CHART_COLOURS.brand} strokeWidth={2} dot={false} activeDot={false} isAnimationActive={false} connectNulls />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
