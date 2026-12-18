import { useMemo } from "react";
import {
  Anchor,
  BookOpen,
  Building2,
  CalendarClock,
  CalendarRange,
  ClipboardList,
  CreditCard,
  Factory,
  FileSpreadsheet,
  HandCoins,
  HandHeart,
  HardHat,
  House,
  Landmark,
  Link,
  Lock,
  Receipt,
  ShoppingBasket,
  ShoppingCart,
  Sigma,
  Snowflake,
  Telescope,
  TrendingUp,
  UsersRound,
  Wallet,
} from "lucide-react";
import { GLOSSARY, US_GLOSSARY, glossaryAnchor } from "../methodology/glossary";
import { SearchField } from "./MethodsParts";

const inOrder = (glossary) =>
  Object.entries(glossary)
    .map(([key, { term, meaning }]) => ({ key, term, meaning }))
    .sort((a, b) => a.term.localeCompare(b.term, "en", { numeric: true }));

/** The glossary's terms, [{ key, term, meaning }], A to Z. */
export const GLOSSARY_TERMS = inOrder(GLOSSARY);
/** The US page's terms, in the same shape. */
export const US_GLOSSARY_TERMS = inOrder(US_GLOSSARY);

/**
 * One icon per term, chosen for what it means; no two terms in one
 * country's list share an icon. A term without one gets the book.
 */
export const TERM_ICONS = {
  // UK
  cpi: ShoppingCart,
  cpih: House,
  rpi: Receipt,
  lfs: ClipboardList,
  awe: Wallet,
  real_pay: HandCoins,
  gva: Factory,
  psnb: CreditCard,
  psnd: Landmark,
  sd: Sigma,
  obr: Telescope,
  vintage: CalendarClock,
  uprating: TrendingUp,
  triple_lock: Lock,
  fiscal_drag: Anchor,
  // US
  cpi_u: ShoppingCart,
  cpi_w: HardHat,
  chained: Link,
  pce: ShoppingBasket,
  cps: ClipboardList,
  ces: Building2,
  fiscal_year: CalendarRange,
  mts: FileSpreadsheet,
  debt_public: Landmark,
  cbo: Telescope,
  spf: UsersRound,
  cola: HandHeart,
  indexing: TrendingUp,
  frozen: Snowflake,
};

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
export default function GlossaryList({ query, onQuery, terms = GLOSSARY_TERMS }) {
  const shown = useMemo(() => terms.filter((t) => termMatches(t, query)).length, [terms, query]);
  return (
    <div className="methods-glossary">
      <div className="methods-toolbar">
        <SearchField label="Search the glossary" placeholder="Search terms" value={query} onChange={onQuery} />
      </div>
      {shown === 0 && <p className="methods-empty">No terms match.</p>}
      <dl className="methods-glossary-list">
        {terms.map((t) => {
          const Icon = TERM_ICONS[t.key] ?? BookOpen;
          return (
            <div key={t.key} id={glossaryAnchor(t.key)} hidden={!termMatches(t, query) || undefined}>
              <dt>
                <span className="methods-term-icon" aria-hidden="true">
                  <Icon size={16} strokeWidth={1.75} aria-hidden="true" focusable="false" />
                </span>
                {t.term}
              </dt>
              <dd>{t.meaning}</dd>
            </div>
          );
        })}
      </dl>
    </div>
  );
}
