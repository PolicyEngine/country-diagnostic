/**
 * The heat map's colour rule (decided 14 December 2026): how far a value is
 * from its baseline average, in standard deviations, on a continuous scale
 * capped at ±3 SD. A near-white neutral at the average, fading to blue below
 * it and red above it. The colour marks distance only, never good or bad,
 * and every tile prints its value.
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

const FLIPS = { below: flipPoints(DEVIATION_COLOURS.below), above: flipPoints(DEVIATION_COLOURS.above) };

/**
 * A z-score's tile: its shade and text colour, as hex (for exports and
 * tests) and as CSS (color-mix of the --c-dev-* tokens, for the page), with
 * the coarse step. Null for a missing z.
 *
 * @returns {{step: number, side: "below"|"above"|"mid", t: number, strong: boolean,
 *   background: string, text: string, backgroundVar: string, textVar: string}|null}
 */
export function tileTone(z) {
  if (z == null || !Number.isFinite(Number(z))) return null;
  const v = Math.max(-Z_CLAMP, Math.min(Z_CLAMP, Number(z)));
  const side = v < 0 ? "below" : v > 0 ? "above" : "mid";
  let t = round(Math.abs(v) / Z_CLAMP);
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

/** The legend's bar: a CSS gradient sampling the scale from −3 to +3 SD. */
export function legendGradient() {
  const stops = [];
  for (let i = 0; i <= 24; i += 1) {
    const z = -Z_CLAMP + (i * 2 * Z_CLAMP) / 24;
    stops.push(`${tileTone(z).backgroundVar} ${((i / 24) * 100).toFixed(1)}%`);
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
  return `Colours show distance from the ${label} average, not good or bad: blue below it, red above it, deeper the further away, in standard deviations.`;
}
