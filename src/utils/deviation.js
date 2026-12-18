/**
 * The heat map's and dials' colour rule: how far a value is from its
 * baseline average, in standard deviations, on a continuous scale capped
 * at ±3 SD (decided 14 December 2026), coloured by whether that is better
 * or worse (decided 18 December 2026): a near-white neutral at the
 * average, fading to blue where the measure is better than its average and
 * to red where it is worse. Which way is better is each series' `good`
 * (pipeline/config/{uk,us}/series.yaml): "higher" (GDP, employment, real
 * pay), "lower" (inflation, unemployment, borrowing) or "neutral"
 * (interest rates, house prices, nominal pay), which takes faded grey
 * below the average and faded teal above it and says only above or below.
 * z itself is never flipped: every printed value and "SD above/below" stays
 * as it is; only the colour reads `good`.
 */
import { DEVIATION_COLOURS } from "./chartTheme";

/** The default baseline window (decided 14 December 2026). */
export const DEFAULT_BASELINE = { start: "2016-01", end: "2019-12" };

/** "2016-19" from a baseline { start: "2016-01", end: "2019-12" }. */
export function baselineLabel(baseline = DEFAULT_BASELINE) {
  const from = String(baseline?.start ?? DEFAULT_BASELINE.start).slice(0, 4);
  const to = String(baseline?.end ?? DEFAULT_BASELINE.end).slice(0, 4);
  return from === to ? from : `${from}-${to.slice(2)}`;
}

/** The colour scale stops at ±3 standard deviations (the text never does). */
export const Z_CLAMP = 3;

/**
 * A coarse step for a z-score, for data attributes and comparisons: −3 to
 * 3, 0 for |z| < 0.5, ±1 below 1.5, ±2 below 2.5, ±3 beyond. Null for a
 * missing z.
 */
export function zStep(z) {
  if (z == null || !Number.isFinite(Number(z))) return null;
  const v = Math.max(-Z_CLAMP, Math.min(Z_CLAMP, Number(z)));
  const size = Math.abs(v) < 0.5 ? 0 : Math.abs(v) < 1.5 ? 1 : Math.abs(v) < 2.5 ? 2 : 3;
  if (size === 0) return 0;
  return v < 0 ? -size : size;
}

// WCAG 2 relative luminance and contrast, on "#RRGGBB"
const rgbOf = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const channel = (c) => {
  const v = c / 255;
  return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
};
const luminance = (hex) => {
  const [r, g, b] = rgbOf(hex).map(channel);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
/** The WCAG contrast ratio of two "#RRGGBB" colours. */
export function contrastRatio(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** The colour a share t (0 to 1) of the way from a to b, in sRGB, as CSS color-mix does. */
export function mixHex(a, b, t) {
  const [x, y] = [rgbOf(a), rgbOf(b)];
  return `#${x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, "0")).join("").toUpperCase()}`;
}

// The share of the way to each end, in 0.1% steps, as the tiles use it
const round = (t) => Math.round(t * 1000) / 1000;
// A small margin over 4.5:1, for rounding in the browser's colour mixing
const AA = 4.6;

/**
 * Where the text flips on each side: `dark`, the furthest share of the way
 * to the end on which the dark text still clears 4.5:1; `white`, the first
 * on which white does (null if none). Between the two neither does, so a
 * tile there takes the `white` shade: the scale is continuous on each side
 * of the flip, with one step at it.
 */
export function flipPoints(end, { mid = DEVIATION_COLOURS.mid, dark = DEVIATION_COLOURS.text, light = DEVIATION_COLOURS.textStrong } = {}) {
  let lastDark = 0;
  let firstWhite = null;
  for (let i = 0; i <= 1000; i += 1) {
    const colour = mixHex(mid, end, i / 1000);
    if (contrastRatio(colour, dark) >= AA) lastDark = i / 1000;
    if (firstWhite == null && contrastRatio(colour, light) >= AA) firstWhite = i / 1000;
  }
  return { dark: lastDark, white: firstWhite };
}

const FLIPS = Object.fromEntries(["better", "worse", "low", "high"].map((side) => [side, flipPoints(DEVIATION_COLOURS[side])]));

/** How far the neutral grey and teal go towards their ends at 3 SD (dark text throughout). */
export const NEUTRAL_DEPTH = 0.5;

/** The three values of a series' `good`; anything else reads as neutral. */
export const GOOD = Object.freeze(["higher", "lower", "neutral"]);

/** A series' `good`, "neutral" when missing or unknown (no claim either way). */
export function readGood(good) {
  return GOOD.includes(good) ? good : "neutral";
}

/**
 * Which end of the scale a z-score's colour takes for a series whose
 * `good` is given: "better" or "worse" for a higher- or lower-is-better
 * measure, "high" or "low" (above or below, no judgement) for a neutral
 * one, "mid" at the average.
 */
export function toneSide(z, good) {
  const v = Number(z);
  if (!Number.isFinite(v) || v === 0) return "mid";
  const g = readGood(good);
  if (g === "neutral") return v > 0 ? "high" : "low";
  return (v > 0) === (g === "higher") ? "better" : "worse";
}

/** "Higher is better", "Lower is better", or the neutral scale's note. */
export function goodText(good) {
  const g = readGood(good);
  if (g === "higher") return "Higher is better: blue above the average, red below it.";
  if (g === "lower") return "Lower is better: blue below the average, red above it.";
  return "Neither higher nor lower is clearly better: teal above the average, grey below it.";
}

/** The short form for tables and downloads: "Higher", "Lower" or "Neither". */
export function goodShort(good) {
  const g = readGood(good);
  return g === "higher" ? "Higher" : g === "lower" ? "Lower" : "Neither";
}

/**
 * A z-score's tile for a series whose `good` is given: its shade and text
 * colour, as hex (for exports and tests) and as CSS (color-mix of the
 * --c-dev-* tokens, for the page), with the coarse step of the true z.
 * Null for a missing z. Without `good`, the neutral grey and teal.
 *
 * @param {number|null} z
 * @param {"higher"|"lower"|"neutral"} [good]
 * @returns {{step: number, side: "better"|"worse"|"high"|"low"|"mid", t: number, strong: boolean,
 *   background: string, text: string, backgroundVar: string, textVar: string}|null}
 */
export function tileTone(z, good) {
  if (z == null || !Number.isFinite(Number(z))) return null;
  const v = Math.max(-Z_CLAMP, Math.min(Z_CLAMP, Number(z)));
  const side = toneSide(v, good);
  // The neutral pair stays faded: it deepens over the same ±3 SD, to only
  // NEUTRAL_DEPTH of the way to its ends, so it never outweighs a better or worse tile
  const neutral = side === "high" || side === "low";
  let t = round((Math.abs(v) / Z_CLAMP) * (neutral ? NEUTRAL_DEPTH : 1));
  let strong = false;
  if (side !== "mid") {
    const flip = FLIPS[side];
    if (t > flip.dark) {
      if (flip.white == null) t = flip.dark;
      else {
        t = Math.max(t, flip.white);
        strong = true;
      }
    }
  }
  const end = side === "mid" ? DEVIATION_COLOURS.mid : DEVIATION_COLOURS[side];
  return {
    step: zStep(z),
    side,
    t,
    strong,
    background: mixHex(DEVIATION_COLOURS.mid, end, t),
    text: strong ? DEVIATION_COLOURS.textStrong : DEVIATION_COLOURS.text,
    backgroundVar: side === "mid" || t === 0 ? "var(--c-dev-mid)" : `color-mix(in srgb, var(--c-dev-${side}) ${(t * 100).toFixed(1)}%, var(--c-dev-mid))`,
    textVar: strong ? "var(--c-dev-text-strong)" : "var(--c-dev-text)",
  };
}

/** A z-score's tile style, or null (the heat map's name for tileTone). */
export const deviationStyle = tileTone;

/**
 * The legend's bar: a CSS gradient sampling the scale. "direction" (the
 * default) runs from 3 SD better on the left to 3 SD worse on the right;
 * "neutral" from 3 SD below (grey) to 3 SD above (teal).
 */
export function legendGradient(kind = "direction") {
  const stops = [];
  for (let i = 0; i <= 24; i += 1) {
    const z = -Z_CLAMP + (i * 2 * Z_CLAMP) / 24;
    const tone = kind === "neutral" ? tileTone(z, "neutral") : tileTone(z, "lower");
    stops.push(`${tone.backgroundVar} ${((i / 24) * 100).toFixed(1)}%`);
  }
  return `linear-gradient(to right, ${stops.join(", ")})`;
}

const one = new Intl.NumberFormat("en-GB", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/** A signed z-score for a cell: "+2.0", "−1.1", "0.0". */
export function formatZ(z) {
  if (z == null || !Number.isFinite(Number(z))) return "—";
  const v = Number(z);
  const text = one.format(Math.abs(v));
  if (text === "0.0") return "0.0";
  return `${v < 0 ? "\u2212" : "+"}${text}`;
}

/**
 * A z-score in words, signed by direction, for tooltips and screen readers:
 * "2.0 SD above the 2016-19 average", "0.3 SD below the 2016-19 average".
 *
 * @param {number|null} z
 * @param {{start: string, end: string}} [baseline]
 * @param {{long?: boolean}} [options] - "standard deviations" in place of "SD"
 */
export function describeZ(z, baseline, { long = false } = {}) {
  const label = baselineLabel(baseline);
  if (z == null || !Number.isFinite(Number(z))) return `not compared with the ${label} average`;
  const v = Number(z);
  const size = one.format(Math.abs(v));
  if (size === "0.0") return `at the ${label} average`;
  const unit = long ? ` standard deviation${size === "1.0" ? "" : "s"}` : " SD";
  return `${size}${unit} ${v < 0 ? "below" : "above"} the ${label} average`;
}

/** The legend's sentence, also the hidden legend for screen readers (PLAN.md section 11). */
export function legendSentence(baseline) {
  const label = baselineLabel(baseline);
  return `Colours show how far each value is from its ${label} average, in standard deviations: blue where that is better, red where it is worse, deeper the further away. Measures with no clear better direction, such as interest rates and house prices, use teal above the average and grey below it.`;
}
