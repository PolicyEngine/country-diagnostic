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

/**
 * The example family's headline: "This family is £681 a year better off
 * in 2027-28, up 1.8%." (worse off, down; or unchanged), in whole pounds.
 */
export function familyHeadline(net, years) {
  if (!net?.values || net.values.length < 2 || net.values.some((v) => v == null)) return null;
  const { change: c, pct } = change(net.values[0], net.values[1]);
  const year = years?.[1] ?? "next year";
  if (Math.round(c) === 0) return `This family's net income is unchanged in ${year}.`;
  const pctText = pct == null ? "" : `, ${c > 0 ? "up" : "down"} ${Math.abs(Math.round(pct * 10) / 10).toFixed(1)}%`;
  return `This family is ${wholePounds(Math.abs(c))} a year ${c > 0 ? "better" : "worse"} off in ${year}${pctText}.`;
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
    if (/^couple$/i.test(part)) facts.push({ key: "adults", icon: "adults", text: "2 adults" });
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
