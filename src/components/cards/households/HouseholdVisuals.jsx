import { Baby, Briefcase, Check, Home, MapPin, Minus, Users } from "lucide-react";
import InfoTip from "../../InfoTip";
import TitleIcon from "../../TitleIcon";
import { ratePounds } from "./householdData";

const FACT_ICONS = { adults: Users, children: Baby, earner: Briefcase, rent: Home, place: MapPin };

/** An example household in short facts, an icon each: a fact kind above, or one of the icon set's names. */
export function FamilyFacts({ facts, label = "The family" }) {
  if (!facts.length) return null;
  return (
    <ul className="family-facts" aria-label={label}>
      {facts.map((f) => {
        const Icon = FACT_ICONS[f.icon];
        return (
          <li key={f.key}>
            {Icon ? <Icon size={14} aria-hidden="true" /> : <TitleIcon name={f.icon} bare size={14} />}
            {f.text}
          </li>
        );
      })}
    </ul>
  );
}

/** What a household's net income counts and what it leaves out, claims and assumptions included, as two short lists. */
export function CountedLists({ counted, notCounted }) {
  const lists = [
    { key: "in", title: "Counted", icon: Check, items: counted },
    { key: "out", title: "Not counted", icon: Minus, items: notCounted },
  ].filter((l) => l.items.length);
  if (!lists.length) return null;
  return (
    <div className="family-counted">
      {lists.map((l) => (
        <section key={l.key} aria-label={l.title}>
          <h4 className="uk-side-title">
            <l.icon size={15} aria-hidden="true" />
            {l.title}
          </h4>
          <ul>
            {l.items.map((text) => (
              <li key={text}>{text}</li>
            ))}
          </ul>
        </section>
      ))}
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
 * The triple lock's three inputs as bars on one scale from zero, the one
 * that set the rise in teal and named, the others grey, and the floor as
 * a dashed reference line across them.
 *
 * @param {{inputs: Array<{key: string, label: string, when?: string|null, value: number|null}>, setBy: string|null, fmt: (v: number) => string, floor?: number|null}} props
 */
export function InputBars({ inputs, setBy, fmt, floor = null }) {
  const values = inputs.map((i) => i.value ?? 0);
  const lo = Math.min(0, ...values);
  const span = Math.max(0.1, ...values, floor ?? 0) - lo;
  const at = (v) => ((v - lo) / span) * 100;
  return (
    <ul className="input-bars">
      {inputs.map((i) => {
        const v = i.value ?? 0;
        return (
          <li key={i.key} className={i.key === setBy ? "is-deciding" : undefined}>
            <span className="input-bars-name">
              {i.label}
              {i.when && <span className="input-bars-when">{i.when}</span>}
            </span>
            <span className="input-bars-track" aria-hidden="true">
              <span className="input-bars-fill" style={{ left: `${at(Math.min(0, v))}%`, width: `${Math.max(0, (Math.abs(v) / span) * 100)}%` }} />
              {floor != null && <span className="input-bars-floor" style={{ left: `${at(floor)}%` }} />}
            </span>
            <span className="input-bars-value">
              {fmt(i.value)}
              {i.key === setBy && <span className="input-bars-tag">Sets the rise</span>}
            </span>
          </li>
        );
      })}
    </ul>
  );
}
