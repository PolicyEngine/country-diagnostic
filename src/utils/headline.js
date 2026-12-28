/**
 * The one-sentence headlines above each chart and under each dial,
 * computed from the data (PLAN.md section 11). They state figures and
 * directions only, never a judgement, and a move below the series' flat
 * threshold reads "broadly flat", never "rises from 3.51% to 3.52%".
 */
import { formatPeriod, observationLabel, periodKind, periodOrdinal } from "./periods";
import { formatChange, formatValue, isFlat } from "./values";

/** "in October 2026", but "on 30 Nov 2026" for a single day. */
export const dateWord = (label) => (/^\d{1,2} [A-Z][a-z]+ \d{4}$/.test(String(label)) ? `on ${label}` : `in ${label}`);

/** The last observation with a value, and the one before it. */
export function lastTwo(observations = []) {
  const points = observations.filter((o) => o && o.value != null && Number.isFinite(Number(o.value)));
  return { latest: points.at(-1) ?? null, previous: points.at(-2) ?? null };
}

/**
 * How a value moved from the previous release: "broadly flat from 3.5% in
 * September 2026", "up from 3.2% in September 2026", "down from …". Null
 * without a previous value.
 *
 * @param {{value: number, period?: string, label?: string}} latest
 * @param {{value: number, period?: string, label?: string}|null} previous
 * @param {{unit: string, decimals?: number, flatThreshold?: number|null}} options
 */
export function changeClause(latest, previous, { unit, decimals, flatThreshold = null } = {}) {
  if (!latest || !previous || previous.value == null) return null;
  const was = `${formatValue(previous.value, unit, { decimals })} ${dateWord(observationLabel(previous))}`;
  if (isFlat(previous.value, latest.value, unit, { flatThreshold })) return `broadly flat from ${was}`;
  return `${latest.value > previous.value ? "up" : "down"} from ${was}`;
}

// Words ending in s that are singular as a measure's head noun
const SINGULAR_S = new Set(["services", "news", "series", "gas", "status", "plus", "census", "bonus"]);

/**
 * The verb for a measure named as a sentence subject: "was" for "CPI
 * inflation" or "The number of payrolled employees", "were" for "House
 * prices" or "Company insolvencies". The head noun is the last word before
 * any "of …" or "excluding …" (and outside brackets); an acronym-led label
 * ("HCI all households") is one index, so singular.
 *
 * @param {string} name
 * @returns {"was"|"were"}
 */
export function verbFor(name) {
  const text = String(name ?? "").replace(/\s*\([^)]*\)/g, "").trim();
  const words = text.split(/\s+(?:of|excluding|including|for|in|on|so far)\s+/i)[0].trim().split(/\s+/);
  if (words.length > 1 && /^[A-Z]{2,}$/.test(words[0])) return "was";
  const head = (words.at(-1) ?? "").toLowerCase();
  if (head.length > 3 && head.endsWith("s") && !/(ss|us|is)$/.test(head) && !SINGULAR_S.has(head)) return "were";
  return "was";
}

/**
 * A series' headline: "CPI inflation was 3.6% in October 2026, broadly
 * flat from 3.5% in September 2026." With no previous value, the first
 * clause alone; with no value, null.
 *
 * @param {Object} spec
 * @param {string} spec.name - The measure as a sentence subject ("CPI inflation")
 * @param {Array<{period: string, value: number|null, label?: string}>} spec.observations
 * @param {string} spec.unit
 * @param {number} [spec.decimals]
 * @param {number|null} [spec.flatThreshold]
 * @param {string} [spec.verb] - In place of "was" or "were": "is" for a level set in advance
 */
export function seriesHeadline({ name, observations, unit, decimals, flatThreshold = null, verb = verbFor(name) }) {
  const { latest, previous } = lastTwo(observations);
  if (!latest) return null;
  const first = `${name} ${verb} ${formatValue(latest.value, unit, { decimals })} ${dateWord(observationLabel(latest))}`;
  const change = changeClause(latest, previous, { unit, decimals, flatThreshold });
  return `${first}${change ? `, ${change}` : ""}.`;
}

/**
 * The move over a window in words: "broadly flat over the 12 months to
 * October 2026" or "up 1.2 percentage points over the 12 months to …".
 * `months` counts observations back from the latest (12 by default).
 */
export function trendClause(observations, { unit, decimals, months = 12, flatThreshold = null } = {}) {
  const points = observations.filter((o) => o && o.value != null);
  if (points.length < 2) return null;
  const latest = points.at(-1);
  const start = points[Math.max(0, points.length - 1 - months)];
  const span = points.length - 1 - points.indexOf(start);
  const kind = periodKind(latest.period);
  const step = kind === "month" ? "month" : kind === "quarter" ? "quarter" : "year";
  const over = `over the ${span} ${step}${span === 1 ? "" : "s"} to ${observationLabel(latest)}`;
  if (isFlat(start.value, latest.value, unit, { flatThreshold })) return `broadly flat ${over}`;
  return `${latest.value > start.value ? "up" : "down"} ${formatChange(latest.value - start.value, unit, { decimals })} ${over}`;
}

/**
 * "Data through October 2026" for a card. When the card's series end in
 * different periods, the earliest is named too: "Data through October
 * 2026; unemployment rate July to September 2026".
 *
 * @param {Array<{label: string, data_through?: string|null, observations?: Array}>} seriesList
 */
export function dataThroughText(seriesList = []) {
  const ends = seriesList
    .map((s) => {
      const obs = (s.observations ?? []).filter((o) => o.value != null);
      const last = obs.at(-1);
      const period = s.data_through ?? last?.period;
      if (!period) return null;
      const lastObs = last && last.period === period ? last : { period };
      return { name: s.short_label ?? s.label, period, text: observationLabel(lastObs) };
    })
    .filter(Boolean);
  if (!ends.length) return null;
  const sorted = [...ends].sort((a, b) => periodOrdinal(a.period) - periodOrdinal(b.period));
  const latest = sorted.at(-1);
  const earliest = sorted[0];
  if (earliest.text === latest.text) return `Data through ${latest.text}`;
  return `Data through ${latest.text}; ${earliest.name} ${earliest.text}`;
}

/**
 * A series' stale state, from the manifest's sources (keyed by series id)
 * or, failing that, from the file's own `status` and `release`: an object
 * staleText can read, or null when the series is up to date.
 *
 * @param {string} id - The series id
 * @param {Object|null} manifest - dataContract.readManifest
 * @param {{status?: string, release?: {last_release?: string}, last_release?: string}} [own] - The file's row, dial or series
 */
export function staleSource(id, manifest, own) {
  const listed = id ? manifest?.sources?.[id] : null;
  if (listed?.status === "stale") return listed;
  if (own?.status === "stale") return { status: "stale", last_release: own.release?.last_release ?? own.last_release ?? null };
  return null;
}

/** The series among `list` that are stale, for CardFoot (manifest sources first, then the file's own status). */
export function staleList(list, manifest) {
  return list
    .filter(Boolean)
    .map((s) => ({ series: s, source: staleSource(s.id, manifest, s) }))
    .filter((x) => x.source);
}

/** "Not updated since 18 Nov 2026" for a stale series, or null. */
export function staleText(source) {
  if (!source || source.status !== "stale") return null;
  return `Not updated since ${source.last_release ? formatDateShort(source.last_release) : "its last release"}`;
}

const formatDateShort = (iso) => {
  const m = String(iso).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return String(iso);
  return `${Number(m[3])} ${formatPeriod(`${m[1]}-${m[2]}`, { short: true })}`;
};
