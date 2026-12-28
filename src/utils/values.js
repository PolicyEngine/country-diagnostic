/**
 * Every figure on the page goes through here: a value in its series' unit,
 * a change between two values, and the threshold below which a change
 * counts as broadly flat. Units are the data files' (plan.yaml
 * schemas.series `unit`).
 */

const nf = (decimals) =>
  new Intl.NumberFormat("en-GB", { minimumFractionDigits: decimals, maximumFractionDigits: decimals });

// Unit aliases the pipeline may write, to one name each
const UNIT_ALIASES = {
  percent: "percent",
  pct: "percent",
  "%": "percent",
  per_cent: "percent",
  // A share of GDP, which the series' label names
  percent_of_gdp: "percent",
  percentage_points: "pp",
  // A change in a rate, "+0.96 pts" (changeUnit)
  "change:percent": "pts",
  pts: "pts",
  pp: "pp",
  gbp_bn: "gbp_bn",
  "£bn": "gbp_bn",
  gbp_billion: "gbp_bn",
  gbp: "gbp",
  "£": "gbp",
  gbp_m: "gbp_m",
  usd_bn: "usd_bn",
  "$bn": "usd_bn",
  dollars: "usd",
  usd: "usd",
  $: "usd",
  millions_usd: "usd_m",
  millions_usd_saar: "usd_m",
  usd_m: "usd_m",
  applications: "count",
  thousands: "thousands",
  thousands_saar: "thousands",
  count: "count",
  hours: "hours",
  weeks: "weeks",
  index: "index",
  ratio: "ratio",
};

const CHANGE = "change:";
const bare = (unit) => String(unit ?? "").replace(CHANGE, "");

/** The canonical unit name ("percent", "pp", "gbp_bn", …); unknown units pass through. */
export const unitOf = (unit) => UNIT_ALIASES[String(unit ?? "").toLowerCase()] ?? UNIT_ALIASES[bare(unit).toLowerCase()] ?? bare(unit);

/** Whether a unit is a change's (changeUnit), printed with its sign. */
export const isChangeUnit = (unit) => String(unit ?? "").startsWith(CHANGE);

/**
 * The unit of a series' shown values. A `change_12m` value is a change,
 * not a level, though its file gives the level's unit: Bank Rate's is in
 * points ("+0.25 pts"), a count's keeps its unit and gains its sign.
 */
export const changeUnit = (transform, unit) => (transform === "change_12m" && !isChangeUnit(unit) ? `${CHANGE}${unitOf(unit) === "pp" ? "percent" : unit ?? ""}` : unit);

/** The unit of a spread (an SD) of values in `unit`: never signed, and points for a rate. */
export const spreadUnit = (unit) => (isChangeUnit(unit) ? unitOf(unit) : unitOf(unit) === "percent" ? "pp" : unit);

// Counts and amounts of money: what a percentage change can be mistaken for the level of
const AMOUNTS = new Set(["count", "persons", "thousands", "gbp_m", "gbp_bn", "usd_m", "usd_bn"]);

/**
 * The quiet tag beside the name of a row whose value could pass for a
 * level: a change in a rate ("Fed funds rate +0.96 pts"), or the year's
 * percentage change in a count or an amount ("Job openings 7.9%").
 * Price indexes and pay rates need none. Null for any other row.
 *
 * @param {string} transform - The row's transform
 * @param {string} [levelUnit] - The unit of the series before it (the registry's)
 */
export function changeTag(transform, levelUnit) {
  if (transform === "change_12m") return "12-month change";
  if (!AMOUNTS.has(unitOf(levelUnit))) return null;
  if (/pct_change_12m/.test(transform ?? "")) return "12-month change";
  return transform === "pct_change_4q" ? "4-quarter change" : null;
}

/** A full label with its row's tag, where the values shown are the change and the label does not say so: "Fed funds rate (monthly average), 12-month change". */
export const labelWithTag = (label, tag) => (tag && label && !/\bchange\b/i.test(label) ? `${label}, ${tag}` : label);

/** Whether a unit is a rate, so a change in it is measured in percentage points. */
export const isRate = (unit) => ["percent", "pp", "pts"].includes(unitOf(unit));

const MINUS = "−";
const signed = (text, value, plus) => (value < 0 ? `${MINUS}${text}` : plus && value > 0 ? `+${text}` : text);

/**
 * A value as text in its unit: 3.6%, £12.3bn, 1.2m, 0.9. `plus` adds a +
 * to a positive value. Null or not a number is "—".
 *
 * @param {number|null} value
 * @param {string} unit
 * @param {{decimals?: number, plus?: boolean}} [options]
 */
export function formatValue(value, unit, { decimals, plus: wantsPlus = false } = {}) {
  if (value == null || !Number.isFinite(Number(value))) return "—";
  const change = isChangeUnit(unit);
  const plus = wantsPlus || change;
  const u = unitOf(unit);
  const dp = decimals ?? (u === "count" || u === "thousands" || u === "gbp" || u === "usd_m" ? 0 : u === "usd" ? 2 : 1);
  // A change that rounds to none has no sign: "0.00 pts"
  const v = change && Number(Math.abs(Number(value)).toFixed(dp)) === 0 ? 0 : Number(value);
  const abs = nf(dp).format(Math.abs(v));
  switch (u) {
    case "percent":
      return signed(`${abs}%`, v, plus);
    case "pp":
      return signed(`${abs} pp`, v, plus);
    case "pts":
      return signed(`${abs} pts`, v, plus);
    case "gbp_bn":
      return signed(`£${abs}bn`, v, plus);
    case "gbp_m":
      return signed(`£${abs}m`, v, plus);
    case "usd_bn":
      return signed(`$${abs}bn`, v, plus);
    case "usd_m":
      return signed(`$${abs}m`, v, plus);
    case "usd":
      return signed(`$${abs}`, v, plus);
    case "gbp":
      return signed(`£${abs}`, v, plus);
    case "thousands":
      return signed(`${abs},000`.replace(/^0,000$/, "0"), v, plus);
    // US hours worked a week and weeks of unemployment: short, for the tiles
    case "hours":
      return signed(`${abs} hrs`, v, plus);
    case "weeks":
      return signed(`${abs} wks`, v, plus);
    default:
      return signed(abs, v, plus);
  }
}

// British to American, whole words only; "Open Government Licence" is a name, so it stays
const US_WORDS = [
  [/\b([Pp])er cent\b/g, "$1ercent"],
  [/\b([Cc])olour(s|ed|ing)?\b/g, "$1olor$2"],
  [/\b([Jj])udgement(s?)\b/g, "$1udgment$2"],
  [/\b([Gg])rey\b/g, "$1ray"],
  [/\b([Aa])geing\b/g, "$1ging"],
  [/(?<!Open Government )\b([Ll])icence(s?)\b/g, "$1icense$2"],
];

/** Words for the US page, in American spelling ("per cent" → "percent", "colour" → "color"); any other page's, or anything but text, as given. */
export const usSpelling = (text, code) => (code === "us" && typeof text === "string" ? US_WORDS.reduce((t, [from, to]) => t.replace(from, to), text) : text);

/** A unit in words, for sentences and screen readers: "per cent", "£ billion". */
export function unitWords(unit) {
  const u = unitOf(unit);
  return (
    {
      percent: "per cent",
      pp: "percentage points",
      pts: "percentage points",
      gbp_bn: "£ billion",
      gbp_m: "£ million",
      usd_bn: "$ billion",
      usd_m: "$ million",
      usd: "$",
      gbp: "£",
      thousands: "thousand",
      index: "index points",
      hours: "hours a week",
      weeks: "weeks",
    }[u] ?? ""
  );
}

/**
 * A change between two values in words: "0.4 percentage points" for a
 * rate, "£2.1 billion" for money, a plain number otherwise. Always
 * unsigned: the sentence says up or down.
 */
export function formatChange(delta, unit, { decimals } = {}) {
  const u = unitOf(unit);
  const dp = decimals ?? 1;
  const abs = nf(dp).format(Math.abs(delta));
  if (isRate(u)) return `${abs} percentage point${abs === "1.0" ? "" : "s"}`;
  if (u === "gbp_bn") return `£${abs} billion`;
  if (u === "gbp_m") return `£${abs} million`;
  if (u === "usd_bn") return `$${abs} billion`;
  if (u === "usd_m") return `$${abs} million`;
  if (u === "hours") return `${abs} hours`;
  if (u === "weeks") return `${abs} weeks`;
  return abs;
}

/**
 * The size of change that counts as broadly flat (PLAN.md section 11): a
 * per-series `flat_threshold` when the data gives one, else 0.15
 * percentage points for rates, 1% of the level for anything else (£, counts
 * and indices), and 0.05 for a ratio.
 *
 * @param {string} unit
 * @param {{flatThreshold?: number|null, level?: number|null}} [options]
 */
export function flatThreshold(unit, { flatThreshold: given = null, level = null } = {}) {
  if (given != null && Number.isFinite(Number(given))) return Number(given);
  const u = unitOf(unit);
  if (isRate(u)) return 0.15;
  if (u === "ratio") return 0.05;
  return level != null && Number.isFinite(level) && level !== 0 ? Math.abs(level) * 0.01 : 0;
}

/** Whether the move from `from` to `to` is below the flat threshold. */
export function isFlat(from, to, unit, options = {}) {
  if (from == null || to == null) return false;
  // Rounding to the shown decimals first: a move that prints as no move is flat
  return Math.abs(to - from) < flatThreshold(unit, { level: from, ...options }) || Math.abs(to - from) < 1e-9;
}
