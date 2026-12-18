/**
 * The Household Costs Indices card's data, as pure functions: ONS's group
 * names in plain words, the card's sections, its headline, the rows and
 * axis each view draws, and the CSV of what is shown.
 */
import { buildChartCsv } from "../../../utils/chartCsv";
import { formatPeriod } from "../../../utils/periods";

/** The card's sections, in order: the chip that shows or hides each, its heading and icon, and whether its groups run in order (drawn joined). */
export const HCI_SECTIONS = [
  { key: "income", label: "Income tenth", chip: "Income tenths", icon: "wallet", line: true },
  { key: "housing", label: "Housing", chip: "Housing tenure", icon: "house" },
  { key: "retirement", label: "Retirement", chip: "Retired / not retired", icon: "hourglass" },
  { key: "children", label: "Children", chip: "With / without children", icon: "users" },
];
export const SECTION_KEYS = HCI_SECTIONS.map((s) => s.key);

const ORDINALS = ["", "1st", "2nd", "3rd", "4th", "5th", "6th", "7th", "8th", "9th", "10th"];

/** ONS group names in sentence case: "Income Decile 1" as "Income decile 1". */
export const groupName = (name) => {
  const text = String(name).toLowerCase();
  return text.charAt(0).toUpperCase() + text.slice(1);
};

/**
 * One ONS group in plain words: its name, its shorter name in the chart
 * where the panel says the rest ("Lowest" in the income tenths), its
 * icon, its section, the words a sentence uses for it, and the series
 * file that holds its history (only five groups have one).
 *
 * @param {string} name - ONS's name ("Income Decile 1", "Social and other renter")
 * @returns {{key: string, label: string, short?: string, icon?: string, section: string|null, phrase: string, series: string|null, order: number}}
 */
export function groupInfo(name) {
  const text = String(name).trim().toLowerCase();
  if (text === "all households") return { key: "all", label: "All households", section: null, phrase: "all households", series: "hci_all", order: 0 };
  const decile = /^income decile (\d+)$/.exec(text);
  if (decile) {
    const n = Number(decile[1]);
    const label = n === 1 ? "Lowest-income tenth" : n === 10 ? "Highest-income tenth" : `${ORDINALS[n] ?? `${n}th`} income tenth`;
    return {
      key: `decile_${n}`,
      label,
      short: n === 1 ? "Lowest" : n === 10 ? "Highest" : (ORDINALS[n] ?? `${n}th`),
      section: "income",
      phrase: n === 1 ? "the lowest-income tenth" : n === 10 ? "the highest-income tenth" : `the ${ORDINALS[n] ?? `${n}th`} income tenth`,
      series: n === 1 || n === 10 ? `hci_decile_${n}` : null,
      order: n,
    };
  }
  const named = [
    // A mortgage from a bank; owned outright, the keys; a rented flat; a social landlord's home
    [/^mortgagor/, "mortgagor", "Mortgagors", "housing", "mortgagors", null, "landmark"],
    [/^outright owner/, "outright_owner", "Outright owners", "housing", "outright owners", null, "key"],
    [/^private renter/, "private_renter", "Private renters", "housing", "private renters", "hci_private_renter", "building"],
    [/^social/, "social_renter", "Social renters", "housing", "social renters", null, "houseHeart"],
    [/^retired$/, "retired", "Retired", "retirement", "retired households", "hci_retired", "armchair"],
    [/^non-?retired$|^not retired$/, "not_retired", "Not retired", "retirement", "households not retired", null, "briefcase"],
    [/^with children$/, "with_children", "With children", "children", "households with children", null, "baby"],
    [/^without children$/, "without_children", "Without children", "children", "households without children", null, "user"],
  ];
  const hit = named.findIndex(([pattern]) => pattern.test(text));
  if (hit >= 0) {
    const [, key, label, section, phrase, series, icon] = named[hit];
    return { key, label, icon, section, phrase, series, order: 20 + hit };
  }
  return { key: text.replace(/\W+/g, "_"), label: groupName(name), section: null, phrase: text, series: null, order: 99 };
}

/** "Sep-2026 [p]" or a "[p]" label: whether ONS marks the period provisional. */
export const isProvisional = (label) => /\[p\]|provisional/i.test(String(label ?? ""));

/** The period in words without ONS's provisional mark: "September 2026". */
export const periodWords = (data) => formatPeriod(data?.period) ?? String(data?.label ?? "").replace(/\s*\[p\]/i, "");

/**
 * The groups of hci_groups.json in plain words, in the card's section
 * order, each with its difference from all households.
 *
 * @param {Array<{group: string, value: number}>} groups
 */
export function groupRows(groups) {
  const all = groups.find((g) => groupInfo(g.group).key === "all")?.value ?? null;
  const rows = groups
    .map((g) => {
      const info = groupInfo(g.group);
      return { ...info, group: g.group, value: g.value, diff: all == null ? null : round1(g.value - all) };
    })
    .filter((r) => r.key !== "all");
  const sectionIndex = (r) => (r.section ? SECTION_KEYS.indexOf(r.section) : SECTION_KEYS.length);
  rows.sort((a, b) => sectionIndex(a) - sectionIndex(b) || a.order - b.order);
  return { all, rows };
}

const round1 = (v) => Math.round(v * 10) / 10 || 0;

/** "a", "a and b", "a, b and c". */
export const listText = (items) => (items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`);

/** The groups shown: those in a chosen section (a group in no section always shows). */
export const shownRows = (rows, sections) => rows.filter((r) => !r.section || sections.includes(r.section));

/** The highest and lowest value among rows (ties at the published 1 decimal place all count). */
export function extremes(rows, key = "value") {
  const values = rows.map((r) => r[key]).filter((v) => v != null);
  if (!values.length) return { high: null, low: null };
  return { high: Math.max(...values), low: Math.min(...values) };
}

/**
 * The card's headline, one sentence, from the groups shown: the lowest-
 * against the highest-income tenth when both are shown (ties elsewhere
 * make "fastest" untrue, so it names the two tenths and their rates);
 * else the highest and lowest groups shown.
 *
 * @param {Array} rows - groupRows' rows, already filtered to those shown
 * @param {string} period - "September 2026"
 * @param {(v: number) => string} fmt
 */
export function hciHeadline(rows, period, fmt) {
  if (!rows.length) return null;
  const low = rows.find((r) => r.key === "decile_1");
  const high = rows.find((r) => r.key === "decile_10");
  const when = `in the year to ${period}`;
  if (low && high) {
    if (fmt(low.value) === fmt(high.value)) return `Household costs rose ${fmt(low.value)} for both the lowest- and highest-income tenths ${when}.`;
    return `Household costs rose ${fmt(low.value)} for the lowest-income tenth and ${fmt(high.value)} for the highest ${when}.`;
  }
  if (rows.length < 2) return `Household costs rose ${fmt(rows[0].value)} for ${rows[0].phrase} ${when}.`;
  const { high: top, low: bottom } = extremes(rows);
  if (fmt(top) === fmt(bottom)) return `Household costs rose ${fmt(top)} for every group shown ${when}.`;
  const named = (v) => {
    const at = rows.filter((r) => fmt(r.value) === fmt(v));
    return at.length > 2 ? `${at.length} groups` : listText(at.map((r) => r.phrase));
  };
  return `Household costs rose most for ${named(top)}, ${fmt(top)}, and least for ${named(bottom)}, ${fmt(bottom)}, ${when}.`;
}

/**
 * Round axis ticks fitted to the data (not from 0): about four steps of
 * 0.1, 0.2, 0.25, 0.5, 1 … with each end on a step, and room at each end
 * (`pad`, a share of the data's span) for the dots' value labels.
 *
 * @param {number[]} values
 * @returns {{domain: [number, number], ticks: number[]}}
 */
export function niceAxis(values, { pad = 0.35 } = {}) {
  const vals = values.filter((v) => v != null && Number.isFinite(v));
  if (!vals.length) return { domain: [0, 1], ticks: [0, 1] };
  let lo = Math.min(...vals);
  let hi = Math.max(...vals);
  const span = Math.max(hi - lo, 0.2);
  lo -= span * pad;
  hi += span * pad;
  const raw = (hi - lo) / 4;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw - 1e-12) ?? 10 * mag;
  const clean = (v) => Math.round(v * 1e6) / 1e6 || 0;
  const domain = [clean(Math.floor(lo / step + 1e-9) * step), clean(Math.ceil(hi / step - 1e-9) * step)];
  const ticks = [];
  for (let v = domain[0]; v <= domain[1] + step / 1e6; v += step) ticks.push(clean(v));
  return { domain, ticks };
}

/** "+0.2 pts", "−0.3 pts", "0.0 pts". */
export function formatPts(v, { plus = true } = {}) {
  if (v == null || !Number.isFinite(v)) return "—";
  const abs = Math.abs(v).toFixed(1);
  const sign = Math.abs(v) < 0.05 ? "" : v < 0 ? "−" : plus ? "+" : "";
  return `${sign}${abs} pts`;
}

/** The URL's state: which sections, which view, which measure (defaults left out of the address). */
export const HCI_DEFAULTS = Object.freeze({ show: SECTION_KEYS.join(","), view: "latest", measure: "rate" });
export const HCI_PARAMS = Object.freeze({ show: "hci-show", view: "hci-view", measure: "hci-measure" });

/** Read a ?hci-show= list: known sections in the card's order, or all when none is valid. */
export function readSections(text) {
  const wanted = String(text ?? "").split(",");
  const kept = SECTION_KEYS.filter((k) => wanted.includes(k));
  return kept.length ? kept : [...SECTION_KEYS];
}

export const readView = (text) => (text === "time" ? "time" : "latest");
export const readMeasure = (text) => (text === "diff" ? "diff" : "rate");

/**
 * The CSV of exactly what the card shows: the latest view's groups (with
 * all households and CPI) or the over-time view's months, in the chosen
 * measure.
 */
export function hciCsv({ title, view, measure, period, rows, all, cpi, timeRows = [], timeSeries = [], licence = null }) {
  const diff = measure === "diff";
  const units = diff ? "Percentage points, difference from all households' 12-month rate" : "Per cent, 12-month rate";
  if (view === "time") {
    return buildChartCsv({
      title,
      units,
      licence,
      columns: [{ key: "period", label: "Month" }, ...timeSeries.map((s) => ({ key: s.key, label: s.name, decimals: 1 }))],
      rows: timeRows.map((r) => ({ ...r, period: formatPeriod(r.period) })),
    });
  }
  const key = diff ? "diff" : "value";
  const label = diff ? `Difference from all households, ${period}` : `12-month rate, ${period}`;
  return buildChartCsv({
    title,
    units,
    licence,
    columns: [
      { key: "section", label: "Section" },
      { key: "label", label: "Household group" },
      { key: "ons", label: "ONS name" },
      { key, label, decimals: 1 },
    ],
    rows: [
      ...rows.map((r) => ({ ...r, ons: r.group, section: HCI_SECTIONS.find((s) => s.key === r.section)?.label ?? "" })),
      ...(all != null ? [{ section: "Reference", label: "All households", ons: "All Households", value: all, diff: 0 }] : []),
      ...(cpi != null ? [{ section: "Reference", label: "CPI", ons: "CPI, 12-month rate (D7G7)", value: cpi, diff: all == null ? null : round1(cpi - all) }] : []),
    ],
  });
}
