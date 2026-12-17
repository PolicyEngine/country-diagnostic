import { ArrowRight, Baby, Briefcase, CalendarDays, Home, MapPin, Users } from "lucide-react";
import InfoTip from "../../InfoTip";
import { change, ratePounds, signedPct, signedPounds, wholePounds } from "./householdData";

/**
 * One or more headline figures joined by arrows: "3.5%" (September 2026
 * CPI) → "3.5% rise" (from April 2027). Each step a large value, what it
 * is, and an optional muted line.
 *
 * @param {{steps: Array<{key: string, value: string, label: string, sub?: string}>}} props
 */
export function KpiFlow({ steps }) {
  return (
    <div className="kpi-flow">
      {steps.map((s, i) => (
        <div key={s.key} className="kpi-flow-part">
          {i > 0 && <ArrowRight className="kpi-flow-arrow" size={20} aria-hidden="true" />}
          <div className="kpi-step">
            <p className="kpi-value">{s.value}</p>
            <p className="kpi-label">{s.label}</p>
            {s.sub && <p className="kpi-sub">{s.sub}</p>}
          </div>
        </div>
      ))}
    </div>
  );
}

/** A small chip of one extra figure ("Universal Credit standard allowance: 4.3% rise"). */
export function KpiChip({ children }) {
  return <p className="kpi-chip">{children}</p>;
}

/** A small line with a calendar icon: what comes next and when. */
export function CalendarLine({ children }) {
  return (
    <p className="calendar-line">
      <CalendarDays size={14} aria-hidden="true" />
      <span>{children}</span>
    </p>
  );
}

const FACT_ICONS = { adults: Users, children: Baby, earner: Briefcase, rent: Home, place: MapPin };

/** The example family in short facts, an icon each. */
export function FamilyFacts({ facts }) {
  if (!facts.length) return null;
  return (
    <ul className="family-facts" aria-label="The family">
      {facts.map((f) => {
        const Icon = FACT_ICONS[f.icon];
        return (
          <li key={f.key}>
            {Icon && <Icon size={14} aria-hidden="true" />}
            {f.text}
          </li>
        );
      })}
    </ul>
  );
}

// The family table's rows: Universal Credit and its elements, Child Benefit,
// net income. Items the file names but the table leaves out (the Local
// Housing Allowance cap: the rent visual shows it) are not listed
export const FAMILY_TABLE = [
  { section: "Universal Credit" },
  { item: "Universal Credit standard allowance", label: "Standard allowance", indent: true },
  { item: "Universal Credit child element", label: "Child element", indent: true },
  { item: "Universal Credit housing element", label: "Housing element", indent: true },
  {
    item: "Universal Credit",
    label: "Total",
    indent: true,
    total: true,
    tip: "Universal Credit after the reduction for earnings, so less than the elements added up.",
  },
  { item: "Child Benefit", label: "Child Benefit" },
  { item: "Household net income", label: "Net income", total: true, tip: "Household net income after taxes and benefits, as in the Households Below Average Income statistics, from PolicyEngine UK." },
];

/** The rows the table shows, with each year's amount and the change, in whole pounds. */
export function familyTableRows(rows) {
  const byItem = new Map(rows.map((r) => [r.item, r]));
  return FAMILY_TABLE.map((spec) => {
    if (spec.section) return spec;
    const r = byItem.get(spec.item);
    if (!r) return null;
    const [from, to] = r.values ?? [];
    return { ...spec, from, to, ...change(from, to) };
  }).filter(Boolean);
}

/**
 * The example family's amounts in a comparison table: each year in whole
 * pounds a year, then the change in pounds and per cent.
 */
export function FamilyTable({ rows, years }) {
  return (
    <div className="ls-table-wrapper">
      <table className="data-table family-table">
        <thead>
          <tr>
            <th scope="col">£ a year</th>
            {years.map((y) => (
              <th key={y} scope="col">
                {y}
              </th>
            ))}
            <th scope="col">Change</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r, index) =>
            r.section ? (
              <tr key={`section-${r.section}`} className="data-table-group">
                <th scope="colgroup" colSpan={years.length + 2}>
                  {r.section}
                </th>
              </tr>
            ) : (
              <tr key={`item-${index}`} className={`${r.indent ? "is-indented" : ""}${r.total ? " is-total" : ""}`.trim() || undefined}>
                <th scope="row">
                  <span className="row-name">
                    <span className="row-name-text">{r.label}</span>
                    {r.tip && <InfoTip label={r.label} content={r.tip} />}
                  </span>
                </th>
                <td>{wholePounds(r.from)}</td>
                <td>{wholePounds(r.to)}</td>
                <td className="family-change">
                  {signedPounds(r.change)}
                  {r.pct != null && <span className="family-change-pct">{signedPct(r.pct)}</span>}
                </td>
              </tr>
            ),
          )}
        </tbody>
      </table>
    </div>
  );
}

/**
 * Rent against the Local Housing Allowance cap: a bar of the month's rent,
 * the part up to the cap filled, the rest hatched, the cap marked, and the
 * amount not covered.
 *
 * @param {{rent: number, cap: number, uncovered?: number|null, area?: string|null, category?: string|null, tip?: string|null}} props
 */
export function RentCap({ rent, cap, uncovered, area, category, tip }) {
  const gap = uncovered ?? Math.max(0, rent - cap);
  const capShare = Math.min(100, (cap / Math.max(rent, cap)) * 100);
  const words = `Rent ${ratePounds(rent)} a month; the cap is ${ratePounds(cap)}; ${ratePounds(gap)} a month is not covered by Universal Credit.`;
  return (
    <div className="rent-cap">
      <div className="rent-cap-head">
        <p className="rent-cap-title">
          Rent and the housing cap
          {tip && <InfoTip label="Local Housing Allowance cap" content={tip} />}
        </p>
        <span className="rent-cap-rent">Rent {ratePounds(rent)} a month</span>
      </div>
      <div className="rent-cap-bar" role="img" aria-label={words}>
        <span className="rent-cap-covered" style={{ width: `${capShare}%` }}>
          <span className="rent-cap-in">Covered {ratePounds(Math.min(rent, cap))}</span>
        </span>
        {gap > 0 && <span className="rent-cap-gap" style={{ width: `${100 - capShare}%` }} />}
        <span className="rent-cap-mark" style={{ left: `${capShare}%` }} />
      </div>
      <div className="rent-cap-scale" aria-hidden="true">
        <span className="rent-cap-cap" style={{ left: `${capShare}%` }}>
          Cap {ratePounds(cap)}
          {area ? `, ${[area, category].filter(Boolean).join(", ")}` : ""}
        </span>
      </div>
      {gap > 0 && (
        <p className="rent-cap-line">
          <strong>{ratePounds(gap)} a month</strong> not covered
        </p>
      )}
    </div>
  );
}

/**
 * The triple lock's three inputs as short bars, the one that set the rise
 * in teal and named, the others grey.
 *
 * @param {{inputs: Array<{key: string, label: string, when?: string|null, value: number|null}>, setBy: string|null, fmt: (v: number) => string}} props
 */
export function InputBars({ inputs, setBy, fmt }) {
  const max = Math.max(...inputs.map((i) => i.value ?? 0), 0.1);
  return (
    <ul className="input-bars">
      {inputs.map((i) => (
        <li key={i.key} className={i.key === setBy ? "is-deciding" : undefined}>
          <span className="input-bars-name">
            {i.label}
            {i.when && <span className="input-bars-when">{i.when}</span>}
          </span>
          <span className="input-bars-track" aria-hidden="true">
            <span className="input-bars-fill" style={{ width: `${((i.value ?? 0) / max) * 100}%` }} />
          </span>
          <span className="input-bars-value">
            {fmt(i.value)}
            {i.key === setBy && <span className="input-bars-tag">Sets the rise</span>}
          </span>
        </li>
      ))}
    </ul>
  );
}
