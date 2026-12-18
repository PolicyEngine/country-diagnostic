import { ArrowRight, CalendarClock, ChevronDown, Crown } from "lucide-react";
import Tip from "../../Tip";
import InfoTip from "../../InfoTip";
import TitleIcon from "../../TitleIcon";
import "./UkVisuals.css";

/**
 * The UK Households cards' pictures: a chip for an April not known yet,
 * money tiles, the Universal Credit staircase, the triple lock "race",
 * pension tickets and the family's net income waterfall. Each has a text
 * equivalent; colours are the app's tokens.
 */

/** "April 2028: not known yet" as a compact chip; the detail in its tooltip. */
export function NextChip({ title, detail }) {
  return (
    <Tip content={detail}>
      <span className="uk-next-chip" tabIndex={0}>
        <CalendarClock size={14} aria-hidden="true" />
        {title}
        <span className="policy-sr-only">. {detail}</span>
      </span>
    </Tip>
  );
}

/**
 * Amounts as tiles in a grid: an icon, what it is, the new amount large,
 * the old one beside it where the data has it, and the change as a tag.
 *
 * @param {{tiles: Array<{key: string, icon: string, label: string, unit: string, to: string, from?: string|null, change?: string|null, tag?: string|null, children?: React.ReactNode}>, years: [string, string]}} props
 */
export function MoneyTiles({ tiles, years }) {
  // The small tiles share one row on a wide screen (no empty column after them)
  const small = tiles.filter((t) => !t.children).length;
  return (
    <ul className="uk-tiles" style={small ? { "--uk-small-tiles": small } : undefined}>
      {tiles.map((t) => (
        <li key={t.key} className={`uk-tile${t.children ? " is-wide" : ""}`}>
          <p className="uk-tile-label">
            <TitleIcon name={t.icon} size={15} className="uk-tile-icon" />
            {t.label}
          </p>
          <p className="uk-tile-amounts">
            <span className="uk-tile-to">{t.to}</span>
            <span className="uk-tile-unit">{t.unit}</span>
            {t.change && <span className="uk-tile-change">{t.change}</span>}
          </p>
          <p className="uk-tile-from">
            {t.from ? (
              <>
                {years[1]}, from {t.from} in {years[0]}
              </>
            ) : (
              <>{years[1]} rate</>
            )}
            {t.tag && <span className="uk-tile-tag">{t.tag}</span>}
          </p>
          {t.children}
        </li>
      ))}
    </ul>
  );
}

/**
 * The Universal Credit standard allowance's rise as a staircase: the
 * amount before last year's uplift, raised by September CPI, then by this
 * year's uplift, each riser labelled with its cause; last year's rate as a
 * dashed line, so the whole rise shows against it. The y axis does not
 * start at zero (marked by the break at its foot).
 *
 * @param {{start: number, afterCpi: number, after: number, before: number, cpi: number, uplift: number, money: (v: number) => string, years: [string, string], why?: string|null}} props
 */
export function UcStaircase({ start, afterCpi, after, before, cpi, uplift, money, years, why = null }) {
  const W = 480;
  const H = 168;
  const top = 30;
  const foot = 24;
  const span = after - start;
  const lo = start - span * 0.55;
  const hi = after + span * 0.12;
  const y = (v) => top + (1 - (v - lo) / (hi - lo)) * (H - top - foot);
  const xs = [0, 150, 310, W];
  const words = `${money(start)} (${years[0]} before its uplift), raised ${cpi}% by September CPI to ${money(afterCpi)}, then ${uplift}% by the Universal Credit Act 2025 uplift to ${money(after)}, against ${money(before)} in ${years[0]}.`;
  const tread = (i, v) => <path d={`M${xs[i]},${y(v)} H${xs[i + 1]}`} className="uk-stair-tread" />;
  const riser = (i, from, to) => <path d={`M${xs[i]},${y(from)} V${y(to)}`} className="uk-stair-riser" />;
  const block = (i, v) => <rect x={xs[i]} y={y(v)} width={xs[i + 1] - xs[i]} height={H - foot - y(v)} className={`uk-stair-fill is-${i}`} />;
  return (
    <figure className="uk-stair">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={words}>
        {block(0, start)}
        {block(1, afterCpi)}
        {block(2, after)}
        <path d={`M0,${y(before)} H${W}`} className="uk-stair-before" />
        <text x={W - 4} y={y(before) - 5} textAnchor="end" className="uk-stair-note">
          {years[0]} rate {money(before)}
        </text>
        {tread(0, start)}
        {riser(1, start, afterCpi)}
        {tread(1, afterCpi)}
        {riser(2, afterCpi, after)}
        {tread(2, after)}
        <text x={xs[0] + 4} y={y(start) - 8} className="uk-stair-value">
          {money(start)}
        </text>
        <text x={xs[1] + 6} y={y(afterCpi) - 8} className="uk-stair-value">
          {money(afterCpi)}
        </text>
        <text x={xs[2] + 6} y={y(after) - 8} className="uk-stair-value is-end">
          {money(after)}
        </text>
        <text x={xs[1] + 8} y={y(afterCpi) + 30} className="uk-stair-cause">
          +{cpi}% CPI
        </text>
        <text x={xs[2] + 8} y={y(after) + 16} className="uk-stair-cause">
          +{uplift}% UC Act uplift
        </text>
        {/* The axis does not start at zero */}
        <path d={`M0,${H - foot + 4} l6,-5 l6,5 l6,-5`} className="uk-stair-break" />
        <path d={`M0,${H - foot} H${W}`} className="uk-stair-base" />
        <text x={xs[0] + 4} y={H - 6} className="uk-stair-axis">
          Start
        </text>
        <text x={xs[1] + 6} y={H - 6} className="uk-stair-axis">
          After CPI
        </text>
        <text x={xs[2] + 6} y={H - 6} className="uk-stair-axis">
          After the Act&apos;s uplift
        </text>
      </svg>
      <figcaption className="uk-stair-caption">
        <span className="uk-stair-pill">{money(start)}</span>
        <ArrowRight size={13} aria-hidden="true" />
        <span className="uk-stair-pill is-step">+{cpi}% CPI</span>
        <ArrowRight size={13} aria-hidden="true" />
        <span className="uk-stair-pill">{money(afterCpi)}</span>
        <ArrowRight size={13} aria-hidden="true" />
        <span className="uk-stair-pill is-step">+{uplift}% UC Act uplift</span>
        <ArrowRight size={13} aria-hidden="true" />
        <span className="uk-stair-pill is-end">{money(after)}</span>
        {why && <InfoTip label={`Why it starts at ${money(start)}`} content={why} />}
      </figcaption>
    </figure>
  );
}

/**
 * The triple lock as a race: a lane for each input on one scale from zero,
 * the one that sets the rise in teal with a crown, the others grey, and
 * the floor as a dashed line through every lane.
 *
 * @param {{inputs: Array<{key: string, icon: string, label: string, when?: string|null, value: number|null}>, setBy: string|null, floor: number|null, fmt: (v: number) => string}} props
 */
export function TripleRace({ inputs, setBy, floor, fmt }) {
  const shown = inputs.filter((i) => i.value != null);
  const max = Math.max(...shown.map((i) => i.value), floor ?? 0) * 1.08 || 1;
  const at = (v) => `${(Math.max(0, v) / max) * 100}%`;
  return (
    <ol className="uk-race" aria-label="The three inputs on one scale; the highest sets the rise">
      {shown.map((i) => {
        const wins = i.key === setBy;
        return (
          <li key={i.key} className={`uk-lane${wins ? " is-winner" : ""}`}>
            <span className="uk-lane-name">
              <TitleIcon name={i.icon} size={15} className="uk-lane-icon" />
              <span>
                {i.label}
                {i.when && <span className="uk-lane-when">{i.when}</span>}
              </span>
            </span>
            <span className="uk-lane-track" aria-hidden="true">
              <span className="uk-lane-bar" style={{ width: at(i.value) }} />
              {floor != null && <span className="uk-lane-floor" style={{ left: at(floor) }} />}
            </span>
            <span className="uk-lane-value">
              {fmt(i.value)}
              {wins && (
                <span className="uk-lane-wins">
                  <Crown size={13} aria-hidden="true" />
                  sets the rise
                </span>
              )}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

/**
 * A pension's rate as a ticket: the weekly rate before and after, large,
 * the change as a tag, and a year's worth as a quieter second line.
 *
 * @param {{icon: string, label: string, from: string, to: string, change: string, yearFrom: string, yearTo: string, yearNote: string, years: [string, string]}} props
 */
export function PensionTicket({ icon, label, from, to, change, yearFrom, yearTo, yearNote, years }) {
  return (
    <div className="uk-ticket">
      <p className="uk-ticket-label">
        <TitleIcon name={icon} size={15} className="uk-tile-icon" />
        {label}
        <span className="uk-tile-change">{change}</span>
      </p>
      <p className="uk-ticket-rates">
        <span className="uk-ticket-from">
          <span className="uk-ticket-year">{years[0]}</span>
          {from}
        </span>
        <ArrowRight size={16} aria-hidden="true" className="uk-ticket-arrow" />
        <span className="uk-ticket-to">
          <span className="uk-ticket-year">{years[1]}</span>
          <span>
            {to} <span className="uk-tile-unit">a week</span>
          </span>
        </span>
      </p>
      <p className="uk-ticket-year-line">
        {yearFrom} → {yearTo} a year
        <InfoTip label="A year's worth" content={yearNote} />
      </p>
    </div>
  );
}

/**
 * Net income from one year to the next as a horizontal waterfall: the
 * first year's total, each amount that changes (teal up, grey down)
 * starting where the last ended, and the next year's total. The scale
 * starts near the totals, not at zero (marked by a break on the total bars).
 *
 * @param {{start: {label: string, value: number}, end: {label: string, value: number}, steps: Array<{key: string, icon?: string, label: string, change: number}>, money: (v: number) => string, signed: (v: number) => string}} props
 */
export function NetWaterfall({ start, end, steps, money, signed }) {
  const placed = steps.reduce((out, s) => {
    const from = out.at(-1)?.to ?? start.value;
    return [...out, { ...s, from, to: from + s.change }];
  }, []);
  const values = [start.value, end.value, ...placed.flatMap((s) => [s.from, s.to])];
  const range = Math.max(1, Math.max(...values) - Math.min(...values));
  const lo = Math.min(...values) - range * 0.9;
  const hi = Math.max(...values) + range * 0.15;
  const pos = (v) => ((v - lo) / (hi - lo)) * 100;
  const bar = (a, b) => ({ left: `${pos(Math.min(a, b))}%`, width: `${Math.max(0.6, (Math.abs(b - a) / (hi - lo)) * 100)}%` });
  const total = (t, key) => (
    <li key={key} className="uk-fall-row is-total">
      <span className="uk-fall-name">
        <TitleIcon name="wallet" size={15} className="uk-tile-icon" />
        {t.label}
      </span>
      <span className="uk-fall-track" aria-hidden="true">
        <span className="uk-fall-bar" style={{ left: 0, width: `${pos(t.value)}%` }} />
        <span className="uk-fall-break" />
      </span>
      <span className="uk-fall-value">{money(t.value)}</span>
    </li>
  );
  return (
    <ol className="uk-fall" aria-label={`${start.label} ${money(start.value)}; ${placed.map((s) => `${s.label} ${signed(s.change)}`).join("; ")}; ${end.label} ${money(end.value)}`}>
      {total(start, "start")}
      {placed.map((s) => (
        <li key={s.key} className={`uk-fall-row ${s.change < 0 ? "is-down" : "is-up"}`}>
          <span className="uk-fall-name">
            {s.icon && <TitleIcon name={s.icon} size={15} className="uk-tile-icon" />}
            {s.label}
          </span>
          <span className="uk-fall-track" aria-hidden="true">
            <span className="uk-fall-link" style={{ left: `${pos(s.from)}%` }} />
            <span className="uk-fall-bar" style={bar(s.from, s.to)} />
          </span>
          <span className="uk-fall-value">{signed(s.change)}</span>
        </li>
      ))}
      {total(end, "end")}
    </ol>
  );
}

/**
 * Every amount in a year's net income as a compact two-column list with
 * icons, behind a "Show the full breakdown" disclosure.
 *
 * @param {{items: Array<{key: string, icon?: string, label: string, value: string, of?: boolean, total?: boolean}>, title: string}} props
 */
export function BreakdownDisclosure({ items, title }) {
  return (
    <details className="uk-breakdown">
      <summary>
        <ChevronDown size={15} aria-hidden="true" className="uk-breakdown-chevron" />
        Show the full breakdown
        <span className="uk-breakdown-note">{title}</span>
      </summary>
      <ul className="uk-breakdown-list">
        {items.map((i) => (
          <li key={i.key} className={`${i.of ? "is-part" : ""}${i.total ? " is-total" : ""}`}>
            <span className="uk-breakdown-name">
              {i.icon && <TitleIcon name={i.icon} size={14} className="uk-tile-icon" />}
              {i.label}
            </span>
            <span className="uk-breakdown-value">{i.value}</span>
          </li>
        ))}
      </ul>
    </details>
  );
}
