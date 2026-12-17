import { useMemo } from "react";
import { GLOSSARY, glossaryAnchor } from "../methodology/glossary";
import { SearchField } from "./MethodsParts";

/** The glossary's terms, [{ key, term, meaning }], in its own order. */
export const GLOSSARY_TERMS = Object.entries(GLOSSARY).map(([key, { term, meaning }]) => ({ key, term, meaning }));

/** Whether a term matches the search text (its name or its meaning). */
export const termMatches = (entry, query) => {
  const q = String(query ?? "").trim().toLowerCase();
  return !q || entry.term.toLowerCase().includes(q) || entry.meaning.toLowerCase().includes(q);
};

/**
 * The glossary: a search field over a definition list, two columns on a
 * wide screen. Every term stays on the page (hidden when it does not
 * match), so a card's link to #term-<key> always finds it.
 */
export default function GlossaryList({ query, onQuery }) {
  const shown = useMemo(() => GLOSSARY_TERMS.filter((t) => termMatches(t, query)).length, [query]);
  return (
    <div className="methods-glossary">
      <div className="methods-toolbar">
        <SearchField label="Search the glossary" placeholder="Search terms" value={query} onChange={onQuery} />
      </div>
      {shown === 0 && <p className="methods-empty">No terms match.</p>}
      <dl className="methods-glossary-list">
        {GLOSSARY_TERMS.map((t) => (
          <div key={t.key} id={glossaryAnchor(t.key)} hidden={!termMatches(t, query) || undefined}>
            <dt>{t.term}</dt>
            <dd>{t.meaning}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
