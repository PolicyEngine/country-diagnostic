/**
 * The household cards' numbers and sentences, as pure functions: whole
 * pounds, the example family's change and facts, the Universal Credit
 * uplift, and the uprating history's sentence.
 */

const nf = (dp) => new Intl.NumberFormat("en-GB", { minimumFractionDigits: dp, maximumFractionDigits: dp });

/** £ in whole pounds: "£38,862". */
export const wholePounds = (v) => (v == null || !Number.isFinite(Number(v)) ? "—" : `£${nf(0).format(Math.round(Number(v)))}`);

/** An official weekly or monthly rate, with pence only when it has them: "£250.70", "£775". */
export const ratePounds = (v) => {
  if (v == null || !Number.isFinite(Number(v))) return "—";
  const n = Number(v);
  return `£${nf(Math.abs(n - Math.round(n)) < 0.005 ? 0 : 2).format(n)}`;
};

/** A signed change in whole pounds: "+£681", "−£12", "£0". */
export function signedPounds(v) {
  if (v == null || !Number.isFinite(v)) return "—";
  const r = Math.round(v);
  if (r === 0) return "£0";
  return `${r > 0 ? "+" : "−"}£${nf(0).format(Math.abs(r))}`;
}

/** A signed percentage to 1 decimal place: "+1.8%", "−0.4%", "0.0%". */
export function signedPct(v) {
  if (v == null || !Number.isFinite(v)) return "—";
  const r = Math.round(v * 10) / 10;
  if (r === 0) return "0.0%";
  return `${r > 0 ? "+" : "−"}${Math.abs(r).toFixed(1)}%`;
}

/** The change between two years' amounts: { change, pct } (pct null from 0). */
export function change(from, to) {
  if (from == null || to == null) return { change: null, pct: null };
  return { change: to - from, pct: from === 0 ? null : ((to - from) / from) * 100 };
}

const NUMBER_WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6 };
const count = (word) => NUMBER_WORDS[String(word).toLowerCase()] ?? Number(word);

/**
 * The family in short facts with an icon each, read from the file's one
 * description ("Couple, two children aged 8 and 5, one adult earning
 * £20,000 a year, renting privately for £950 a month in Leeds"). A part
 * it cannot read is kept as written.
 *
 * @returns {Array<{key: string, icon: "adults"|"children"|"earner"|"rent"|"place"|"other", text: string}>}
 */
export function familyFacts(description, { area = null } = {}) {
  if (!description) return [];
  const facts = [];
  for (const raw of String(description).split(/,\s+/)) {
    const part = raw.trim();
    if (!part) continue;
    let m;
    if (/^married couple$/i.test(part)) facts.push({ key: "adults", icon: "adults", text: "Married couple" });
    else if ((m = /^children aged ([\d\s]+and [\d]+)$/i.exec(part))) facts.push({ key: "children", icon: "children", text: `Children aged ${m[1]}` });
    else if ((m = /^one earner on (\$[\d,]+)$/i.exec(part))) facts.push({ key: "earner", icon: "earner", text: `One earner, ${m[1]} a year` });
    else if ((m = /^renting for (\$[\d,]+) a month(?: in (.+))?$/i.exec(part))) {
      facts.push({ key: "rent", icon: "rent", text: `Rent, ${m[1]} a month` });
      if (m[2]) facts.push({ key: "place", icon: "place", text: m[2] });
    }
    // The place's second part: "Columbus, Ohio"
    else if (facts.at(-1)?.icon === "place") facts.at(-1).text += `, ${part}`;
    else if (/^couple$/i.test(part)) facts.push({ key: "adults", icon: "adults", text: "2 adults" });
    else if (/^single (adult|parent|person)$/i.test(part)) facts.push({ key: "adults", icon: "adults", text: "1 adult" });
    else if ((m = /^(\w+) child(?:ren)? aged ([\d\s,and]+)$/i.exec(part))) {
      const ages = m[2].split(/\s*(?:,|and)\s*/).map(Number).filter(Number.isFinite).sort((a, b) => a - b);
      const n = count(m[1]);
      facts.push({ key: "children", icon: "children", text: `${n} ${n === 1 ? "child" : "children"} aged ${ages.length > 1 ? `${ages.slice(0, -1).join(", ")} and ${ages.at(-1)}` : ages[0]}` });
    } else if ((m = /^(\w+) adults? earning (£[\d,]+) a year$/i.exec(part))) {
      const n = count(m[1]);
      facts.push({ key: "earner", icon: "earner", text: `${n === 1 ? "One earner" : `${n} earners`}, ${m[2]} a year` });
    } else if ((m = /^renting privately for (£[\d,]+) a month(?: in (.+))?$/i.exec(part))) {
      facts.push({ key: "rent", icon: "rent", text: `Private rent, ${m[1]} a month` });
      if (m[2] ?? area) facts.push({ key: "place", icon: "place", text: m[2] ?? area });
    } else facts.push({ key: `other-${facts.length}`, icon: "other", text: part.charAt(0).toUpperCase() + part.slice(1) });
  }
  return facts;
}

/**
 * The Universal Credit standard allowance's rise from April: September CPI,
 * the year's uplift under the Universal Credit Act 2025 (read from the
 * file's note, as the reader keeps it only there) and the actual rise on
 * last April's rate (the uprating history's row). The uplift and CPI do
 * not simply compound: each year starts from the CPI-only amount.
 *
 * @returns {{cpi: number|null, uplift: number|null, rise: number|null, citation: string|null, href: string|null}|null}
 */
export function ucUplift(u) {
  const note = (u?.not_cpi ?? []).find((o) => /universal credit standard allowance/i.test(o.benefit ?? ""));
  if (!note) return null;
  const m = /further ([\d.]+)% uplift/i.exec(note.text ?? "");
  const row = (u.history ?? []).find((h) => String(h.year) === String(u.april));
  return {
    cpi: u.september_cpi?.value ?? null,
    uplift: m ? Number(m[1]) : null,
    rise: row?.uc_standard_allowance ?? null,
    citation: note.citation ?? null,
    href: note.href ?? null,
  };
}

/**
 * In how many years a rise matched September CPI (within 0.05 points), was
 * frozen at 0% while CPI was not, or was above or below it.
 */
export function riseCounts(history, key) {
  const both = history.filter((h) => h[key] != null && h.september_cpi != null);
  const same = both.filter((h) => Math.abs(h[key] - h.september_cpi) < 0.05);
  const frozen = both.filter((h) => h[key] === 0 && Math.abs(h.september_cpi) >= 0.05);
  const above = both.filter((h) => h[key] !== 0 && h[key] - h.september_cpi >= 0.05);
  return { n: both.length, same, frozen, above, first: both[0]?.year ?? null };
}

/**
 * Years in words: runs of three or more as "2016-19", the rest listed:
 * "2016-19", "2026 and 2027", "2012, 2016-19 and 2024".
 */
export function yearsText(years) {
  const ys = [...new Set(years.map(Number))].sort((a, b) => a - b);
  const runs = [];
  for (const y of ys) {
    const last = runs.at(-1);
    if (last && y === last.at(-1) + 1) last.push(y);
    else runs.push([y]);
  }
  const parts = runs.flatMap((r) => (r.length >= 3 ? [`${r[0]}-${String(r.at(-1)).slice(2)}`] : r.map(String)));
  return parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}` : parts[0] ?? "";
}

/** The uprating history's sentence: "UC rose with September CPI in 6 of the last 12 years; it was frozen in 2016-19 and rose faster in 2026 and 2027." */
export function upratingSentence(history) {
  const c = riseCounts(history, "uc_standard_allowance");
  if (!c.n) return null;
  const lead = `UC rose with September CPI in ${c.same.length} of the last ${c.n} years`;
  const frozen = c.frozen.length ? `it was frozen in ${yearsText(c.frozen.map((h) => h.year))}` : null;
  const above = c.above.length ? `rose faster in ${yearsText(c.above.map((h) => h.year))}` : null;
  if (!frozen && !above) return `${lead}.`;
  return `${lead}; ${[frozen, frozen && above ? above : above ? `it ${above}` : null].filter(Boolean).join(" and ")}.`;
}

/** The runs of years whose rise was frozen at 0% while CPI was not, as [first, last] pairs (the chart shades them). */
export function frozenRuns(history, key = "uc_standard_allowance") {
  const frozen = new Set(riseCounts(history, key).frozen.map((h) => String(h.year)));
  const runs = [];
  for (const h of history) {
    if (!frozen.has(String(h.year))) continue;
    const last = runs.at(-1);
    if (last && Number(h.year) === Number(last[1]) + 1) last[1] = String(h.year);
    else runs.push([String(h.year), String(h.year)]);
  }
  return runs;
}

/**
 * The triple lock inputs a year's rule left out: none under the triple
 * lock ("triple"), earnings where the rule was "cpi_or_floor" (the
 * earnings link suspended for April 2022), and so on for any rule the
 * file names as its inputs joined by "_or_".
 */
export function suspendedInputs(h, keys = ["earnings", "cpi", "floor"]) {
  if (!h?.rule || h.rule === "triple") return [];
  const kept = String(h.rule).split("_or_");
  return keys.filter((k) => !kept.includes(k));
}

/** The example card's selector: the family, then the file's other households. */
export function exampleHouseholds(u) {
  const family = u?.example_family;
  const drawn = (h) => h.lines?.length || h.rows?.length;
  return [...(family ? [{ ...family, id: "family", label: "Family of four", icon: "usersRound" }] : []), ...(u?.example_households ?? [])].filter(drawn);
}

/**
 * PolicyEngine's amounts against the published rates, in a sentence: those
 * that match to the penny, then each that does not, with its difference.
 */
export function publishedCheckText(checks) {
  if (!checks?.length) return null;
  const pence = (v) => `£${nf(2).format(Math.abs(v))}`;
  const off = checks.filter((c) => Math.abs(c.difference) >= 0.005);
  const lead = `Checked against the published rates: ${off.length ? `${checks.length - off.length} of ${checks.length}` : `all ${checks.length}`} amounts match to the penny.`;
  return [lead, ...off.map((c) => `${c.label}, ${c.year}: ${pence(c.rate)} ${c.unit} × ${c.periods} is ${pence(c.published)}; PolicyEngine UK has ${pence(c.policyengine)}, ${pence(c.difference)} ${c.difference < 0 ? "less" : "more"}.`)].join(" ");
}

/**
 * A household's lines in whole pounds, so the change in the table and the
 * CSV is the one the chart shows (19,703 to 19,999 is +296 in all three).
 * The parts nested in a line, which only the table shows, stay as they are.
 */
export const wholeLines = (rows) => rows.map((r) => (r.of ? r : { ...r, from: Math.round(r.from), to: Math.round(r.to) }));

const NEAR = 1;

/**
 * A family's lines with their net income as the last, and, where the lines
 * miss it by more than £1 or $1 in either year, the difference as a line of
 * its own: what the table shows always adds up to the net income.
 */
function withOther(lines, net, other) {
  const gap = (key) => net[key] - lines.filter((r) => !r.of).reduce((sum, r) => sum + r[key], 0);
  const from = gap("from");
  const to = gap("to");
  const missing = Math.abs(from) > NEAR || Math.abs(to) > NEAR ? [{ key: "other", icon: "dots", from, to, ...other }] : [];
  return [...lines, ...missing, net];
}

/**
 * The steps from one year's net income to the next: a family's lines (not
 * the parts nested in one, nor the total) whose whole-unit amount changes,
 * in their order.
 */
export const familySteps = (rows) =>
  rows.filter((r) => !r.of && !r.total && Math.round(r.to) - Math.round(r.from) !== 0).map((r) => ({ key: r.key, icon: r.icon, label: r.label, change: Math.round(r.to) - Math.round(r.from) }));

/** Whether a family's lines (not the parts nested under them) add up to its net income in both years, within a unit. */
export function addsUp(rows) {
  const net = rows.find((r) => r.total);
  return ["from", "to"].every((key) => Math.abs(rows.filter((r) => !r.of && !r.total).reduce((sum, r) => sum + r[key], 0) - net[key]) <= NEAR);
}

const US_CREDITS = new Set(["eitc", "ctc", "refundable_ctc"]);
const US_ICONS = { employment_income: "briefcase", income_tax: "landmark", employee_payroll_tax: "receipt", state_income_tax: "map", snap: "cart", household_net_income: "wallet" };

/**
 * The US example family's lines (households.json example_family), each as
 * the family gets it (positive) or pays it (negative). The credits are
 * already inside the federal income tax, so they are parts of it; a line
 * the file adds later (free school meals) is counted as an amount received
 * unless it is a tax.
 */
export function usFamilyRows(fam) {
  const [a, b] = fam.years.map(String);
  const rows = fam.rows.filter((r) => r[a] != null && r[b] != null);
  const net = rows.find((r) => r.variable === "household_net_income" || /net income/i.test(r.label));
  if (!net) return [];
  const credits = rows.filter((r) => US_CREDITS.has(r.variable));
  const lines = rows
    .filter((r) => r !== net && !US_CREDITS.has(r.variable))
    .flatMap((r) => {
      const tax = /tax/i.test(r.variable);
      const line = { key: r.variable, icon: US_ICONS[r.variable] ?? "handHeart", label: r.label, from: (tax ? -r[a] : r[a]) || 0, to: (tax ? -r[b] : r[b]) || 0 };
      if (r.variable !== "income_tax") return [line];
      const refund = line.from > 0 && line.to > 0;
      return [
        { ...line, label: refund ? "Federal tax refund" : r.label, tip: refund ? "Credits beyond the tax owed, paid to the family" : undefined },
        ...credits.map((c) => ({ key: c.variable, label: c.label, from: c[a], to: c[b], of: true })),
      ];
    });
  return [...lines, { key: "net", icon: US_ICONS.household_net_income, label: "Net income", from: net[a], to: net[b], total: true }];
}

const UK_PARTS = [
  ["Universal Credit standard allowance", "Standard allowance"],
  ["Universal Credit child element", "Child element"],
  ["Universal Credit housing element", "Housing element"],
];

/**
 * The UK example family's lines: earnings (from its description), Universal
 * Credit with the elements it is made of and the reduction for earnings,
 * Child Benefit, the rest of net income (taxes and anything else), and the
 * net income itself.
 */
const UK_ICONS = {
  employment_income: "briefcase",
  universal_credit: "handCoins",
  child_benefit: "baby",
  state_pension: "armchair",
  winter_fuel_allowance: "fuel",
  warm_home_discount: "flame",
  household_energy_payment: "bolt",
  income_tax: "landmark",
  national_insurance: "receipt",
  hbai_household_net_income: "wallet",
};

export function ukFamilyRows(family) {
  if (family.lines?.length) return ukFamilyLines(family);
  const byItem = new Map(family.rows.map((r) => [r.item, r.values]));
  const line = (key, icon, label, values, more = {}) => (values?.[0] == null || values?.[1] == null ? null : { key, icon, label, from: values[0], to: values[1], ...more });
  const net = line("net", "wallet", "Net income", byItem.get("Household net income"), { total: true });
  if (!net) return [];
  const pay = /earning £([\d,]+) a year/i.exec(family.description ?? "");
  const earned = pay ? Number(pay[1].replace(/,/g, "")) : null;
  const uc = byItem.get("Universal Credit");
  const parts = UK_PARTS.map(([item, label]) => line(item, null, label, byItem.get(item), { of: true })).filter(Boolean);
  const cut = uc && parts.length ? ["from", "to"].map((key, i) => uc[i] - parts.reduce((sum, p) => sum + p[key], 0)) : null;
  const lines = [
    line("earnings", "briefcase", "Earnings", earned == null ? null : [earned, earned]),
    line("uc", "handCoins", "Universal Credit", uc),
    ...(uc ? parts : []),
    cut && cut.some((v) => Math.abs(v) > NEAR) ? { key: "taper", label: "Reduction for earnings", from: cut[0], to: cut[1], of: true } : null,
    line("child_benefit", "baby", "Child Benefit", byItem.get("Child Benefit")),
  ].filter(Boolean);
  return withOther(lines, net, { label: "Taxes and other amounts", tip: "Such as income tax; not listed separately in the data" });
}

/**
 * The UK family's lines as the pipeline itemised them (households.json
 * example_family.rows): each amount received or paid, Universal Credit with
 * its elements and the reduction for earnings nested under it, and net
 * income. Anything the items leave out of net income is shown as "Other".
 */
function ukFamilyLines(family) {
  const byItem = new Map((family.rows ?? []).map((r) => [r.item, r.values]));
  const total = family.lines.find((l) => l.kind === "total");
  if (!total) return [];
  const net = { key: "net", icon: "wallet", label: total.label, from: total.values[0], to: total.values[1], total: true };
  const lines = [];
  for (const l of family.lines.filter((x) => x.kind !== "total")) {
    lines.push({ key: l.variable, icon: UK_ICONS[l.variable] ?? (l.kind === "deduction" ? "receipt" : "coins"), label: l.label, from: l.values[0], to: l.values[1] });
    if (l.variable === "universal_credit") {
      const parts = UK_PARTS.map(([item, label]) => {
        const v = byItem.get(item);
        return v?.[0] == null || v?.[1] == null ? null : { key: item, label, from: v[0], to: v[1], of: true };
      }).filter(Boolean);
      const cut = parts.length ? ["from", "to"].map((key, i) => l.values[i] - parts.reduce((sum, p) => sum + p[key], 0)) : null;
      lines.push(...parts);
      if (cut && cut.some((v) => Math.abs(v) > NEAR)) lines.push({ key: "taper", label: "Reduction for earnings", from: cut[0], to: cut[1], of: true });
    }
  }
  return withOther(lines, net, { label: "Other amounts", tip: "In net income but not itemised in the data" });
}

/**
 * The amounts the law has fixed in dollars (frozen_thresholds.json), the
 * most eroded first, in short names; the minimum wage, which is not a tax
 * amount, apart.
 */
const FROZEN_NAMES = {
  ss_benefit_tax_1984: { name: "Social Security benefits start to be taxed", icon: "lifebuoy" },
  ss_benefit_tax_1994: { name: "Up to 85% of Social Security benefits taxed", icon: "percent" },
  niit: { name: "Net investment income tax", icon: "trend" },
  additional_medicare: { name: "Additional Medicare tax", icon: "handHeart" },
  capital_loss_limit: { name: "Capital losses deductible from other income", icon: "line" },
  federal_minimum_wage: { name: "Federal minimum wage, an hour", icon: "briefcase", wage: true },
};

export function frozenRows(thresholds) {
  const rows = thresholds
    .map((t) => ({
      id: t.id,
      icon: "calculator",
      name: t.label.replace(/\s*\(.*\)$/, ""),
      wage: false,
      ...FROZEN_NAMES[t.id],
      since: t.set_year,
      amounts: t.amounts.map((x) => ({ filing: x.filing, nominal: x.nominal, indexed: x.if_indexed_to_cpi_u })),
      loss: t.real_loss_percent,
    }))
    .sort((x, y) => y.loss - x.loss);
  return { tax: rows.filter((r) => !r.wage), wage: rows.filter((r) => r.wage) };
}
