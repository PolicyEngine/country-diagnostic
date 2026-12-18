import { isValidElement } from "react";
import { BookOpen, BookOpenCheck, CalendarDays, Calculator, ClockAlert, DatabaseZap, ExternalLink, Eye, History, Link2, RefreshCw, TriangleAlert } from "lucide-react";
import { GLOSSARY, glossaryAnchor } from "./methodology/glossary";
import { MethodLink } from "../utils/methodLink";
import { useCountry } from "../utils/country";
import { usSpelling } from "../utils/values";
import { Swatch } from "./legend/LegendBox";
import "./InfoSections.css";

/**
 * What a card's "About this chart" holds, in one fixed order. Each part is
 * shown only when it has content.
 *
 * @typedef {Object} ChartInfo
 * @property {{title: string, body: import("react").ReactNode}} [lead] - A short
 *   item of its own, first, one sentence
 * @property {import("react").ReactNode} [shows] - What it shows: one or two sentences
 * @property {import("react").ReactNode[]} [how] - How it's calculated: one bullet per step
 * @property {Array<{term: string, meaning: import("react").ReactNode} | {ref: keyof typeof GLOSSARY}>} [definitions]
 *   - A term only this card uses, with its meaning; or `{ ref }`, a term the
 *   charts share, defined once in Methodology and linked from here
 * @property {Array<import("react").ReactNode | NestedItem>} [caveats] - Caveats: one bullet each
 * @property {import("react").ReactNode[]} [read] - How to read this: short points
 *   on the chart's colours, lines and marks (what the legend box only names)
 * @property {import("react").ReactNode} [formula] - A formula block, shown
 *   first under How it's calculated
 * @property {{through?: string|null, updated?: string|null, next?: string|null, stale?: string[]}} [dates]
 *   - Data through, Updated and Next release, as an icon list
 * @property {Array<{label: string, href?: string, date?: string, note?: string, publisher?: string}>} [sources]
 * @property {{anchor: string, label: string}} [method] - The relevant Methodology
 *   section, where the deeper detail lives: the disclosure ends with a link to it
 */

/**
 * A point with points of its own: a lead line over a sub-list ("No effect
 * on household incomes in 2029-30:" over one policy each). With one
 * sub-point it reads as one line, the lead and that point together.
 *
 * @typedef {{nested: true, lead: import("react").ReactNode, items: import("react").ReactNode[], className?: string}} NestedItem
 */
export const nestedItem = (lead, items, className) => ({ nested: true, lead, items: clean(items), className });

const isNested = (item) => Boolean(item && typeof item === "object" && !isValidElement(item) && item.nested);

/**
 * A point led by the mark it explains, in place of a bullet: an element
 * (the "P" badge, an arrow) or a legend swatch ({ kind, colour, dash },
 * LegendBox's) drawn as the chart draws it.
 */
export const markedItem = (mark, text) => (text ? { marked: true, mark, text } : null);

const isMarked = (item) => Boolean(item && typeof item === "object" && !isValidElement(item) && item.marked);

const clean = (items) => (items || []).filter((item) => item !== null && item !== undefined && item !== false && item !== "");

/** The parts of an info object that have content. */
export function infoParts(info = {}) {
  const definitions = clean(info.definitions);
  return {
    lead: info.lead && info.lead.body ? info.lead : null,
    shows: info.shows || null,
    read: clean(info.read),
    formula: info.formula || null,
    how: clean(info.how),
    own: definitions.filter((d) => !d.ref),
    shared: definitions.filter((d) => d.ref && GLOSSARY[d.ref]),
    caveats: clean(info.caveats),
    sources: clean(info.sources),
    dates: info.dates && (info.dates.through || info.dates.updated || info.dates.next || info.dates.stale?.length) ? info.dates : null,
    method: info.method || null,
  };
}

/** The parts' own sentences in the page's spelling (`usSpelling`); elements as given. */
const spelled = (parts, code) => {
  const word = (item) => (isMarked(item) ? { ...item, text: usSpelling(item.text, code) } : usSpelling(item, code));
  return { ...parts, shows: word(parts.shows), read: parts.read.map(word), how: parts.how.map(word), caveats: parts.caveats.map(word), sources: parts.sources.map((s) => ({ ...s, note: word(s.note) })) };
};

export const hasInfo = (info) => {
  const p = infoParts(info);
  return Boolean(p.lead || p.shows || p.read.length || p.formula || p.dates || p.how.length || p.own.length || p.shared.length || p.caveats.length || p.sources.length || p.method);
};

/** The closed disclosure's sections, in order (its chips). */
export function infoPreviewParts(info) {
  const p = infoParts(info);
  const parts = [
    p.lead && p.lead.title,
    p.shows && "What it shows",
    p.read.length > 0 && "How to read this",
    (p.how.length > 0 || p.formula) && "How it's calculated",
    p.own.length > 0 && "Definitions",
    p.caveats.length > 0 && "Caveats",
    p.sources.length > 0 && (p.sources.length > 1 ? "Sources" : "Source"),
    p.dates && "Dates",
  ].filter(Boolean);
  if (!parts.length && (p.method || p.shared.length)) parts.push("More in Methodology");
  return parts;
}

/** The closed disclosure's one line: the sections inside, in order ("What it shows · Caveats · Source"). */
export const infoPreview = (info) => infoPreviewParts(info).join(" · ");

/** The closed disclosure's sections as small chips. */
export function InfoPreviewChips({ info }) {
  const parts = infoPreviewParts(info);
  return (
    <span className="info-chips">
      <span className="policy-sr-only">{parts.join(" · ")}</span>
      {parts.map((part) => (
        <span key={part} className="info-chip" aria-hidden="true">
          {part}
        </span>
      ))}
    </span>
  );
}

/** A publisher's short mark: "ONS", "BoE", "OBR", "HMT", "DMP". */
export function publisherInitials(publisher) {
  if (!publisher) return null;
  const known = {
    "Bank of England": "BoE",
    "Office for National Statistics": "ONS",
    "Office for Budget Responsibility": "OBR",
    "HM Treasury": "HMT",
    "Decision Maker Panel": "DMP",
  };
  if (known[publisher]) return known[publisher];
  return /^[A-Za-z]{2,5}$/.test(publisher) ? publisher : String(publisher).split(/\s+/).map((w) => w[0]).join("").slice(0, 3).toUpperCase();
}

function Section({ icon: Icon, title, tone = "", children }) {
  return (
    <section className={`info-section${tone ? ` is-${tone}` : ""}`}>
      <h4 className="info-heading">
        <span className="info-heading-icon" aria-hidden="true">
          <Icon strokeWidth={1.75} />
        </span>
        {title}
      </h4>
      <div className="info-body">{children}</div>
    </section>
  );
}

/** A list's points, each led by a bullet or its own mark; a nested point's sub-points under its lead. */
const Bullets = ({ items, className = "" }) => (
  <ul className={`info-list ${className}`.trim()}>
    {items.map((item, index) => (
      <li key={typeof item === "string" ? item : index} className={isMarked(item) ? "is-marked" : undefined}>
        {isMarked(item) ? (
          <>
            <span className="info-mark" aria-hidden="true">
              {isValidElement(item.mark) ? item.mark : <Swatch item={item.mark} />}
            </span>
            {item.text}
          </>
        ) : (
          <Point item={item} />
        )}
      </li>
    ))}
  </ul>
);

/** One point: as given, or a nested point's lead over its sub-points (one sub-point: on the lead's line). */
function Point({ item }) {
  if (!isNested(item)) return item;
  if (item.items.length === 1) {
    return (
      <span className={item.className}>
        {item.lead} {item.items[0]}
      </span>
    );
  }
  return (
    <div className={item.className}>
      {item.lead}{" "}
      <Bullets items={item.items} className="info-sublist" />
    </div>
  );
}

/** Bullets for two or more separate points; one point is a plain sentence (a nested one: its lead over bullets). */
const Items = ({ items, className = "" }) =>
  items.length > 1 || isMarked(items[0]) ? (
    <Bullets items={items} className={className} />
  ) : (
    <div className={`info-text ${className}`.trim()}>
      <Point item={items[0]} />
    </div>
  );

/**
 * The open "About this chart": What it shows, How it's calculated,
 * Definitions, Caveats and Source, each with its icon and heading, in that
 * order, and only those with content. Each is a row: its heading on the
 * left and its text on the right (a narrow card: the text under its
 * heading), so no section leaves a hole. Bullets only where a section has two or more items;
 * definitions as compact "term — meaning" rows. The Methodology links (the card's
 * section and its shared terms) close it as one "More in Methodology" line.
 *
 * @param {{info: ChartInfo}} props
 */
export default function InfoSections({ info }) {
  const { code } = useCountry();
  const p = spelled(infoParts(info), code);
  return (
    <div className="info-panel">
    <div className="info-sections">
      {p.lead && (
        <Section icon={History} title={p.lead.title}>
          <Items items={[p.lead.body]} className="info-lead" />
        </Section>
      )}
      {p.shows && (
        <Section icon={Eye} title="What it shows">
          <Items items={[p.shows]} />
        </Section>
      )}
      {p.read.length > 0 && (
        <Section icon={BookOpenCheck} title="How to read this">
          <Items items={p.read} />
        </Section>
      )}
      {(p.how.length > 0 || p.formula) && (
        <Section icon={Calculator} title="How it's calculated">
          {p.formula && <div className="info-formula">{p.formula}</div>}
          {p.how.length > 0 && <Items items={p.how} />}
        </Section>
      )}
      {p.own.length > 0 && (
        <Section icon={BookOpen} title="Definitions">
          <dl className="info-terms">
            {p.own.map(({ term, meaning }) => (
              <div key={term} className="info-term">
                <dt>{term}</dt>
                <dd>
                  <span className="info-term-dash" aria-hidden="true">
                    {" "}
                    —{" "}
                  </span>
                  {meaning}
                </dd>
              </div>
            ))}
          </dl>
        </Section>
      )}
      {p.caveats.length > 0 && (
        <Section icon={TriangleAlert} title="Caveats" tone="muted">
          <Items items={p.caveats} className="info-caveats" />
        </Section>
      )}
      {p.sources.length > 0 && (
        <Section icon={Link2} title={p.sources.length > 1 ? "Sources" : "Source"}>
          <Items
            className="info-sources"
            items={p.sources.map(({ label, href, date, note, publisher }, index) => (
              <span key={typeof label === "string" ? label : index} className="info-source">
                {publisher && (
                  <abbr className="info-publisher" title={publisher}>
                    {publisherInitials(publisher)}
                  </abbr>
                )}
                {href ? (
                  <a href={href} target="_blank" rel="noopener noreferrer" className="info-external">
                    {label}
                    <ExternalLink size={14} aria-hidden="true" />
                    <span className="policy-sr-only"> (opens in a new tab)</span>
                  </a>
                ) : (
                  label
                )}
                {date && <span className="info-date"> ({date})</span>}
                {note && <span className="info-source-note">: {note}</span>}
              </span>
            ))}
          />
        </Section>
      )}
      {p.dates && (
        <Section icon={CalendarDays} title="Dates">
          <ul className="info-dates">
            {p.dates.through && (
              <li>
                <DatabaseZap size={14} aria-hidden="true" />
                {p.dates.through}
              </li>
            )}
            {p.dates.updated && (
              <li>
                <RefreshCw size={14} aria-hidden="true" />
                Updated {p.dates.updated}
              </li>
            )}
            {p.dates.next && (
              <li>
                <CalendarDays size={14} aria-hidden="true" />
                Next release: {p.dates.next}
              </li>
            )}
            {(p.dates.stale ?? []).map((line) => (
              <li key={line} className="info-dates-stale">
                <ClockAlert size={14} aria-hidden="true" />
                {line}
              </li>
            ))}
          </ul>
        </Section>
      )}
      {(p.method || p.shared.length > 0) && (
        <p className="info-method">
          <span className="info-method-label">More in Methodology:</span>{" "}
          {[
            ...(p.method ? [{ key: "method", anchor: p.method.anchor, label: p.method.label }] : []),
            ...p.shared.map(({ ref }) => ({ key: ref, anchor: glossaryAnchor(ref), label: GLOSSARY[ref].term })),
          ].map(({ key, anchor, label }, index) => (
            <span key={key}>
              {index > 0 && <span aria-hidden="true"> · </span>}
              <MethodLink anchor={anchor}>{label}</MethodLink>
            </span>
          ))}{" "}
          <span aria-hidden="true">→</span>
        </p>
      )}
    </div>
    </div>
  );
}
