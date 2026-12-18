import { ArrowRight, BadgeCheck, CircleDashed, ExternalLink, Hourglass, Sigma } from "lucide-react";
import TitleIcon from "../../TitleIcon";
import "./Answer.css";

/**
 * The Households cards' shared parts, in their order: the answer (one
 * large figure in words, with its status), how it is worked out, what it
 * means in money, and what is not known yet. No boxes: a small heading
 * and a rule between the parts.
 */

const STATUS_ICONS = { done: BadgeCheck, computed: Sigma, projected: CircleDashed, waiting: Hourglass };

/**
 * A figure's status in words: published or announced ("done"), worked out
 * from published data ("computed"), projected, or not known yet. With `href`, a link to where it was
 * published.
 *
 * @param {{kind: "done"|"computed"|"projected"|"waiting", href?: string, children: React.ReactNode}} props
 */
export function StatusTag({ kind, href, children }) {
  const Icon = STATUS_ICONS[kind] ?? BadgeCheck;
  const body = (
    <>
      <Icon size={13} aria-hidden="true" />
      {children}
    </>
  );
  if (!href) return <span className={`status-tag is-${kind}`}>{body}</span>;
  return (
    <a className={`status-tag is-${kind}`} href={href} target="_blank" rel="noreferrer">
      {body}
      <ExternalLink size={12} aria-hidden="true" />
      <span className="policy-sr-only"> (opens the source in a new tab)</span>
    </a>
  );
}

/** The card's answer: a large figure, what it is, and its status. */
export function Answer({ value, children, status }) {
  return (
    <div className="answer">
      <p className="answer-line">
        <span className="answer-value">{value}</span>{" "}
        {/* The sentence runs the card's width; its tag goes below it */}
        <span className="answer-body">
          <span className="answer-text">{children}</span>
          {status && <StatusTag kind={status.kind} href={status.href}>{status.text}</StatusTag>}
        </span>
      </p>
    </div>
  );
}

/** A part of the card under its answer, with a small heading. */
export function Part({ title, icon, note, children }) {
  return (
    <section className="answer-part">
      <h4 className="answer-part-title">
        {icon && <TitleIcon name={icon} size={15} className="answer-part-icon" />}
        {title}
        {note && <span className="answer-part-note">{note}</span>}
      </h4>
      {children}
    </section>
  );
}

/**
 * How the answer is worked out: each input and its value, then the result,
 * joined by arrows.
 *
 * @param {{steps: Array<{key: string, icon: string, label: string, value: string, result?: boolean}>}} props
 */
export function Steps({ steps }) {
  return (
    <ol className="steps">
      {steps.map((s, i) => (
        <li key={s.key} className={s.result ? "is-result" : undefined}>
          {i > 0 && <ArrowRight className="steps-arrow" size={18} aria-hidden="true" />}
          <TitleIcon name={s.icon} size={16} className="steps-icon" />
          <span className="steps-text">
            <span className="steps-label">{s.label}</span>
            <span className="steps-value">{s.value}</span>
          </span>
        </li>
      ))}
    </ol>
  );
}

/**
 * Amounts before and after, one to a row: an icon, what it is, the old and
 * new amounts, and the change.
 *
 * @param {Object} props
 * @param {Array<{key: string, icon?: string, label: string, sub?: React.ReactNode, from: string, to: string, change: string, tag?: {kind: string, text: string}}>} props.rows
 * @param {[string, string]} props.years - What the two amounts are for ("2026", "2027")
 */
export function MoneyRows({ rows, years }) {
  return (
    <ul className="money-rows">
      {rows.map((r) => (
        <li key={r.key}>
          {r.icon && <TitleIcon name={r.icon} size={18} className="money-rows-icon" />}
          <span className="money-rows-name">
            {r.label}
            {r.sub && <span className="money-rows-sub">{r.sub}</span>}
          </span>
          <span className="money-rows-amounts">
            <span className="money-rows-amount">
              <span className="money-rows-year">{years[0]}</span> {r.from}
            </span>
            <ArrowRight size={14} aria-hidden="true" className="money-rows-arrow" />
            <span className="money-rows-amount is-new">
              <span className="money-rows-year">{years[1]}</span> {r.to}
            </span>
          </span>
          <span className="change-chip">{r.change}</span>
        </li>
      ))}
    </ul>
  );
}

/** What comes next and is not known yet: a quiet strip with its own tag. */
export function NextStrip({ title, status = { kind: "waiting", text: "Not known yet" }, children }) {
  return (
    <div className="next-strip">
      <p className="next-strip-title">
        {title}
        <StatusTag kind={status.kind}>{status.text}</StatusTag>
      </p>
      <p className="next-strip-text">{children}</p>
    </div>
  );
}

/** One quiet line where a chart will be, once its data is published. */
export function QuietNote({ id, title, children }) {
  return (
    <div id={id} className="quiet-note" data-placeholder="true">
      <Hourglass size={14} aria-hidden="true" />
      <p>
        {title && <strong>{title}. </strong>}
        {children}
      </p>
    </div>
  );
}

/**
 * A family's net income, line by line: each amount as the family receives
 * it (positive) or pays it (negative), the parts of an amount nested under
 * it, and the net income they add up to; each change with a bar to the
 * left (down) or right (up) of a centre line, on one scale.
 *
 * @param {Object} props
 * @param {Array<{key: string, icon?: string, label: string, from: number, to: number, of?: boolean, total?: boolean, tip?: React.ReactNode}>} props.rows
 * @param {string[]} props.years
 * @param {(v: number) => string} props.money
 * @param {(v: number) => string} props.signed
 * @param {string} props.unit - "$ a year"
 */
export function Breakdown({ rows, years, money, signed, unit }) {
  const extent = Math.max(1, ...rows.map((r) => Math.abs(r.to - r.from)));
  return (
    <div className="ls-table-wrapper">
      <table className="data-table breakdown">
        <thead>
          <tr>
            <th scope="col">{unit}</th>
            {years.map((y) => (
              <th key={y} scope="col">
                {y}
              </th>
            ))}
            <th scope="col">Change</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const diff = r.to - r.from;
            const width = Math.round(Math.abs(diff)) === 0 ? 0 : (Math.abs(diff) / extent) * 50;
            return (
              <tr key={r.key} className={`${r.of ? "is-of" : ""}${r.total ? " is-total" : ""}`.trim() || undefined}>
                <th scope="row">
                  <span className="breakdown-name">
                    {!r.of && r.icon && <TitleIcon name={r.icon} size={15} className="breakdown-icon" />}
                    <span>
                      {r.of && <span className="policy-sr-only">of which </span>}
                      {r.label}
                      {r.tip && <span className="breakdown-tip">{r.tip}</span>}
                    </span>
                  </span>
                </th>
                <td>{money(r.from)}</td>
                <td>{money(r.to)}</td>
                <td className="breakdown-change">
                  {signed(diff)}
                  {width > 0 && !r.of && (
                    <span className="breakdown-bar" aria-hidden="true">
                      <span style={{ width: `${width}%`, left: diff > 0 ? "50%" : `${50 - width}%` }} />
                    </span>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
