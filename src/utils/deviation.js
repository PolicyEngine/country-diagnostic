/**
 * The heat map's colour rule (PLAN.md sections 5 and 11): how far a value
 * is from its baseline average, in standard deviations, in seven steps.
 * Teal below the average, grey near it, grey-purple above it. The colour
 * marks distance only, never good or bad, and every cell prints its value.
 */
import { DEVIATION_RAMP, DEVIATION_TEXT } from "./chartTheme";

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
 * The step a z-score falls in: −3 to 3, 0 for |z| < 0.5, ±1 below 1.5,
 * ±2 below 2.5, ±3 beyond. Null for a missing z.
 */
export function zStep(z) {
  if (z == null || !Number.isFinite(Number(z))) return null;
  const v = Math.max(-Z_CLAMP, Math.min(Z_CLAMP, Number(z)));
  const size = Math.abs(v) < 0.5 ? 0 : Math.abs(v) < 1.5 ? 1 : Math.abs(v) < 2.5 ? 2 : 3;
  if (size === 0) return 0;
  return v < 0 ? -size : size;
}

/** The seven steps, lowest first: key, background, text colour and legend label. */
export const DEVIATION_STEPS = [-3, -2, -1, 0, 1, 2, 3].map((step) => {
  const key = step === 0 ? "near" : `${step < 0 ? "below" : "above"}${Math.abs(step)}`;
  return {
    step,
    key,
    background: DEVIATION_RAMP[key],
    text: Math.abs(step) === 3 ? DEVIATION_TEXT.light : DEVIATION_TEXT.dark,
    // The CSS tokens, for the page (the hex values are for exports)
    backgroundVar: `var(--c-dev-${key.replace(/(\d)$/, "-$1")})`,
    textVar: Math.abs(step) === 3 ? "var(--c-dev-text-strong)" : "var(--c-dev-text)",
    // The legend's swatch labels (PLAN.md section 11)
    label: [
      "3 SD or more below",
      "2 SD below",
      "1 SD below",
      "Within 0.5 SD",
      "1 SD above",
      "2 SD above",
      "3 SD or more above",
    ][step + 3],
  };
});

const STEP_BY_VALUE = Object.fromEntries(DEVIATION_STEPS.map((s) => [s.step, s]));

/** A z-score's step style ({ background, text, backgroundVar, textVar, key }), or null. */
export function deviationStyle(z) {
  const step = zStep(z);
  return step == null ? null : STEP_BY_VALUE[step];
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
  return `Shading shows how far each value sits from its ${label} average, in standard deviations. Teal is below the average and grey-purple above it. Neither colour means good or bad.`;
}
