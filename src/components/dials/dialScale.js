/**
 * The dials' and the history dialog's distance-from-average helpers: the
 * 2016-19 average and SD, a value's z-score, the chip's words and the
 * gauge's arc painted on the heat map's scale (tileTone, the same colours
 * as the tiles).
 */
import { DEFAULT_BASELINE, baselineLabel, tileTone } from "../../utils/deviation";
import { periodOrdinal } from "../../utils/periods";
import { shortThrough } from "../../utils/periods";

/**
 * Each dial's measure in a few plain words, for the line under its title
 * (the full definition is in its InfoTip and How it works).
 */
export const DIAL_MEASURES = {
  prices: "CPI inflation",
  jobs: "Unemployment rate",
  pay: "Real regular pay growth",
  growth: "GDP, 3 months on 3",
};

/** A period in a few characters: "Oct 2026", "Aug-Oct 2026" (from "August to October 2026"). */
export function shortPeriod(name) {
  const text = shortThrough(name);
  return text ? text.replace(/^([A-Z][a-z]{2}) to ([A-Z][a-z]{2})/, "$1-$2") : null;
}

/**
 * The 2016-19 average and SD from a dial's baseline band (average ± 1 SD):
 * { mean, sd, low, high }, or null without a band.
 */
export function bandBaseline(references = []) {
  const band = references.find((r) => r?.kind === "baseline_band" && r.low != null && r.high != null);
  if (!band) return null;
  const low = Number(band.low);
  const high = Number(band.high);
  const sd = (high - low) / 2;
  if (!Number.isFinite(sd) || !(sd > 0)) return null;
  const mean = band.value != null && Number.isFinite(Number(band.value)) ? Number(band.value) : (low + high) / 2;
  return { mean, sd, low, high };
}

/**
 * The 2016-19 average and sample SD (ddof = 1) of the values in the
 * window, by the pipeline's rule (baseline.py): each value placed in its
 * heat-map month (a quarter by its last month, an LFS 3-month window by
 * its last month, one after ONS's middle month), at least `minCount`
 * values in the window, and the SD floor when given. Null otherwise.
 *
 * @param {Array<{period: string, value: number|null}>} points
 * @param {{start: string, end: string}} [baseline]
 * @param {{sdFloor?: number|null, convention?: string|null, minCount?: number}} [options]
 */
export function windowBaseline(points, baseline = DEFAULT_BASELINE, { sdFloor = null, convention = null, minCount = 2 } = {}) {
  const from = periodOrdinal(baseline.start);
  const to = periodOrdinal(baseline.end);
  const shift = convention === "middle_month_of_rolling_quarter" ? 1 : 0;
  const values = points
    .filter((p) => p.value != null && Number.isFinite(p.value))
    .filter((p) => {
      const at = periodOrdinal(p.period) + (/^\d{4}-\d{2}$/.test(String(p.period)) ? shift : 0);
      return at >= from && at <= to;
    })
    .map((p) => p.value);
  if (values.length < Math.max(2, minCount)) return null;
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  let sd = Math.sqrt(values.reduce((a, b) => a + (b - mean) ** 2, 0) / (values.length - 1));
  if (sdFloor) sd = Math.max(sd, sdFloor);
  if (!(sd > 0)) return null;
  return { mean, sd, low: mean - sd, high: mean + sd, n: values.length };
}

/** A value's distance from the average in SD, or null. */
export function zOf(value, base) {
  if (value == null || !Number.isFinite(Number(value)) || !base) return null;
  return (Number(value) - base.mean) / base.sd;
}

const one = new Intl.NumberFormat("en-GB", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/**
 * The chip's words: "2.0 SD above 2016-19 avg", "Near the 2016-19
 * average" (within half an SD), "1.2 SD below 2016-19 avg". `signed` puts
 * a + or − before the size ("+2.0 SD above 2016-19 avg").
 */
export function zChipText(z, { baseline = DEFAULT_BASELINE, signed = false } = {}) {
  if (z == null || !Number.isFinite(z)) return null;
  const label = baselineLabel(baseline);
  if (Math.abs(z) < 0.5) return `Near the ${label} average`;
  const sign = signed ? (z < 0 ? "−" : "+") : "";
  return `${sign}${one.format(Math.abs(z))} SD ${z < 0 ? "below" : "above"} ${label} avg`;
}

/** The chip's style: the tile's shade and text colour for z and the series' `good` (CSS vars). */
export function chipStyle(z, good) {
  const tone = tileTone(z, good);
  if (!tone) return undefined;
  return { background: tone.backgroundVar, color: tone.textVar };
}

/**
 * The gauge's arc as short pieces, each painted by the distance of its own
 * middle value from the average (the tiles' colour, as hex so the SVG
 * download keeps it). Without a baseline: no pieces (a neutral track).
 *
 * @param {{min: number, max: number}} scale
 * @param {{mean: number, sd: number}|null} base
 * @param {"higher"|"lower"|"neutral"} [good] - Which way is better (neutral grey and teal without it)
 * @param {number} [count] - How many pieces
 * @returns {Array<{t0: number, t1: number, z: number, colour: string}>}
 */
export function arcSegments(scale, base, good, count = 60) {
  if (!base || !(scale?.max > scale?.min)) return [];
  const out = [];
  for (let i = 0; i < count; i += 1) {
    const t0 = i / count;
    const t1 = (i + 1) / count;
    const value = scale.min + ((t0 + t1) / 2) * (scale.max - scale.min);
    const z = zOf(value, base);
    out.push({ t0, t1, z, colour: tileTone(z, good).background });
  }
  return out;
}
