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
  percentage_points: "pp",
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

/** The canonical unit name ("percent", "pp", "gbp_bn", …); unknown units pass through. */
export const unitOf = (unit) => UNIT_ALIASES[String(unit ?? "").toLowerCase()] ?? String(unit ?? "");

/** Whether a unit is a rate, so a change in it is measured in percentage points. */
export const isRate = (unit) => ["percent", "pp"].includes(unitOf(unit));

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
export function formatValue(value, unit, { decimals, plus = false } = {}) {
  if (value == null || !Number.isFinite(Number(value))) return "—";
  const v = Number(value);
  const u = unitOf(unit);
  const dp = decimals ?? (u === "count" || u === "thousands" || u === "gbp" || u === "usd_m" ? 0 : u === "usd" ? 2 : 1);
  const abs = nf(dp).format(Math.abs(v));
  switch (u) {
    case "percent":
      return signed(`${abs}%`, v, plus);
    case "pp":
      return signed(`${abs} pp`, v, plus);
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
  if (u === "percent" || u === "pp") return `${abs} percentage point${abs === "1.0" ? "" : "s"}`;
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
  if (u === "percent" || u === "pp") return 0.15;
  if (u === "ratio") return 0.05;
  return level != null && Number.isFinite(level) && level !== 0 ? Math.abs(level) * 0.01 : 0;
}

/** Whether the move from `from` to `to` is below the flat threshold. */
export function isFlat(from, to, unit, options = {}) {
  if (from == null || to == null) return false;
  // Rounding to the shown decimals first: a move that prints as no move is flat
  return Math.abs(to - from) < flatThreshold(unit, { level: from, ...options }) || Math.abs(to - from) < 1e-9;
}
