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
 * @param {Array<{key: string, icon?: string, label: string, sub?: React.ReactNode, from: number, to: number, fromText: string, toText: string, changeText: string, unit?: string, foot?: React.ReactNode}>} props.rows - `sub` under the name; `foot` under the bars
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
          {r.sub && <p className="paired-bars-sub">{r.sub}</p>}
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
          {r.foot && <p className="paired-bars-foot">{r.foot}</p>}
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

/**
 * Column bars over household sizes, one group per size, the chosen size
 * on a band; every panel drawn with it shares the same columns, so the
 * sizes line up down the card. Zero-based, scaled to the panel's largest.
 *
 * @param {Object} props
 * @param {number[]} props.sizes
 * @param {number} props.chosen
 * @param {(size: number) => void} props.onChoose
 * @param {Array<{key: string, kind: string, values: Map<number, number|null>}>} props.series - Bars in each group, left to right
 * @param {string} props.label - The panel's text equivalent
 */
export function SizeColumns({ sizes, chosen, onChoose, series, label }) {
  const max = Math.max(1, ...series.flatMap((s) => sizes.map((n) => s.values.get(n) ?? 0)));
  return (
    <div className="size-cols" role="img" aria-label={label} style={{ "--size-count": sizes.length }}>
      {sizes.map((n) => (
        // A mouse shortcut: the size buttons under the panels are the control
        <span key={n} className={`size-col${n === chosen ? " is-chosen" : ""}`} data-size={n} onClick={() => onChoose(n)}>
          {series.map((s) => {
            const v = s.values.get(n);
            return <span key={s.key} className={`size-bar is-${s.kind}`} style={{ height: `${v == null ? 0 : (v / max) * 100}%` }} />;
          })}
        </span>
      ))}
    </div>
  );
}

/** The household sizes as the panels' shared axis: one button each, in the columns' places. */
export function SizeAxis({ sizes, value, onChange, label = "People in the household" }) {
  const labelId = "household-size-label";
  const move = (event) => {
    const step = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    const next = sizes[(sizes.indexOf(value) + step + sizes.length) % sizes.length];
    onChange(next);
    event.currentTarget.querySelector(`[data-size="${next}"]`)?.focus();
  };
  return (
    <div className="size-axis">
      <span className="size-axis-options" role="radiogroup" aria-labelledby={labelId} onKeyDown={move} style={{ "--size-count": sizes.length }}>
        {sizes.map((n) => (
          <button key={n} type="button" role="radio" data-size={n} aria-checked={n === value} tabIndex={n === value ? 0 : -1} onClick={() => onChange(n)}>
            {n}
          </button>
        ))}
      </span>
      <span id={labelId} className="size-axis-label">
        {label}
      </span>
    </div>
  );
}

/** A small key: a swatch and its words each. */
export function SwatchKey({ items }) {
  return (
    <span className="swatch-key">
      {items.map((i) => (
        <span key={i.key} className="swatch-key-item">
          <span className={`swatch-key-swatch is-${i.kind}`} aria-hidden="true" />
          {i.label}
        </span>
      ))}
    </span>
  );
}

/**
 * A waterfall of changes from zero: each step's bar starts where the last
 * ended, up to the right or down to the left, on one zero-based scale; the
 * last row is their total, from zero.
 *
 * @param {Object} props
 * @param {Array<{key: string, icon?: string, label: string, change: number}>} props.steps
 * @param {{label: string, change: number}} props.total
 * @param {(v: number) => string} props.signed
 */
export function Waterfall({ steps, total, signed }) {
  const placed = steps.reduce((out, s) => {
    const from = out.at(-1)?.to ?? 0;
    return [...out, { ...s, from, to: from + s.change }];
  }, []);
  const ends = [0, total.change, ...placed.flatMap((s) => [s.from, s.to])];
  const lo = Math.min(...ends);
  const span = Math.max(1, Math.max(...ends) - lo);
  const left = (v) => ((v - lo) / span) * 100;
  const bar = (from, to) => ({ left: `${left(Math.min(from, to))}%`, width: `${(Math.abs(to - from) / span) * 100}%` });
  return (
    <ol className="waterfall">
      {placed.map((s) => (
        <li key={s.key} className={s.change < 0 ? "is-down" : "is-up"}>
          <span className="waterfall-name">
            {s.icon && <TitleIcon name={s.icon} size={15} className="waterfall-icon" />}
            {s.label}
          </span>
          <span className="waterfall-track" aria-hidden="true">
            <span className="waterfall-zero" style={{ left: `${left(0)}%` }} />
            <span className="waterfall-bar" style={bar(s.from, s.to)} />
          </span>
          <span className="waterfall-value">{signed(s.change)}</span>
        </li>
      ))}
      <li className="is-total">
        <span className="waterfall-name">{total.label}</span>
        <span className="waterfall-track" aria-hidden="true">
          <span className="waterfall-zero" style={{ left: `${left(0)}%` }} />
          <span className="waterfall-bar" style={bar(0, total.change)} />
        </span>
        <span className="waterfall-value">{signed(total.change)}</span>
      </li>
    </ol>
  );
}

const SHADES = 5;

/**
 * What a total is made of, as one zero-based bar: the amounts received
 * side by side, the amounts paid faded over their end, and the total
 * marked where they leave it; a key under it with each amount.
 *
 * @param {Object} props
 * @param {Array<{key: string, label: string, value: number}>} props.parts - Received positive, paid negative
 * @param {{label: string, value: number}} props.total
 * @param {(v: number) => string} props.money
 * @param {string} props.label - The bar's text equivalent
 */
export function AddsUpBar({ parts, total, money, label }) {
  const received = parts.filter((p) => p.value > 0);
  const paid = parts.filter((p) => p.value < 0);
  const gross = received.reduce((sum, p) => sum + p.value, 0);
  const scale = Math.max(1, gross, total.value);
  const share = (v) => `${(Math.abs(v) / scale) * 100}%`;
  const paidTotal = paid.reduce((sum, p) => sum - p.value, 0);
  return (
    <div className="adds-up">
      <div className="adds-up-bar" role="img" aria-label={label}>
        {received.map((p, i) => (
          <span key={p.key} className={`adds-up-part is-shade-${i % SHADES}`} style={{ width: share(p.value) }} />
        ))}
        {paidTotal > 0 && <span className="adds-up-paid" style={{ left: share(gross - paidTotal), width: share(paidTotal) }} />}
        <span className="adds-up-total" style={{ left: share(total.value) }} />
      </div>
      <ul className="adds-up-key">
        {received.map((p, i) => (
          <li key={p.key}>
            <span className={`adds-up-swatch is-shade-${i % SHADES}`} aria-hidden="true" />
            {p.label} <strong>{money(p.value)}</strong>
          </li>
        ))}
        {paid.map((p) => (
          <li key={p.key}>
            <span className="adds-up-swatch is-paid" aria-hidden="true" />
            {p.label} <strong>−{money(-p.value)}</strong>
          </li>
        ))}
        <li className="is-total">
          <span className="adds-up-swatch is-total" aria-hidden="true" />
          {total.label} <strong>{money(total.value)}</strong>
        </li>
      </ul>
    </div>
  );
}

/**
 * Amounts the law fixed in dollars, one bar each: the full bar is what the
 * amount would be had it kept up with prices, the filled part what the law
 * still sets (the value left). The columns are named once, above the
 * first group; every group shares them.
 *
 * @param {Object} props
 * @param {Array<{key: string, title?: React.ReactNode, rows: Array<{key: string, icon?: string, name: string, since: React.ReactNode, law: string, kept: string, left: number, lostText: string}>}>} props.groups
 * @param {{name: string, law: string, kept: string, lost: string, lostShort?: string}} props.headings - `lostShort` on a phone
 */
export function FrozenBars({ groups, headings }) {
  return (
    <div className="frozen-bars">
      <div className="frozen-bars-row is-head" aria-hidden="true">
        <span className="frozen-bars-name">{headings.name}</span>
        <span className="frozen-bars-law">{headings.law}</span>
        <span className="frozen-bars-kept">{headings.kept}</span>
        <span className="frozen-bars-lost">
          <span className="frozen-bars-wide">{headings.lost}</span>
          <span className="frozen-bars-narrow">{headings.lostShort ?? headings.lost}</span>
        </span>
      </div>
      {groups.map((g) => (
        <section key={g.key} className="frozen-bars-group">
          {g.title}
          <ul>
            {g.rows.map((r) => (
              <li key={r.key} className="frozen-bars-row">
                {r.icon && <TitleIcon name={r.icon} size={16} className="frozen-bars-icon" />}
                <span className="frozen-bars-name">
                  {r.name} <span className="frozen-bars-since">since {r.since}</span>
                </span>
                <span className="frozen-bars-law">
                  <span className="policy-sr-only">{headings.law}: </span>
                  {r.law}
                </span>
                <span className="frozen-bars-kept">
                  <span className="policy-sr-only">{headings.kept}: </span>
                  {r.kept}
                </span>
                <span className="frozen-bars-track" aria-hidden="true">
                  <span className="frozen-bars-fill" style={{ width: `${Math.max(0, Math.min(100, r.left))}%` }} />
                </span>
                <span className="frozen-bars-lost">{r.lostText}</span>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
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
