import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { DEVIATION_RAMP, DEVIATION_TEXT } from "./chartTheme";
import { DEVIATION_STEPS, baselineLabel, describeZ, deviationStyle, formatZ, legendSentence, zStep } from "./deviation";

const css = readFileSync(path.resolve(__dirname, "../app/globals.css"), "utf8");
const token = (name) => css.match(new RegExp(`${name}:\\s*(#[0-9a-fA-F]{6})`))?.[1]?.toUpperCase();

// WCAG 2 relative luminance and contrast ratio
const luminance = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
// Hue in degrees (HSL), for the no-amber, no-red, no-green check
const hue = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  if (max - min < 0.02) return null;
  const d = max - min;
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (h * 60 + 360) % 360;
};

describe("the deviation palette (plan.yaml design.deviation_palette)", () => {
  it("uses exactly the plan's colours, mirrored between globals.css and chartTheme.js", () => {
    // The plan's decided palette (plan.yaml design.deviation_palette.tokens)
    const plan = readFileSync(path.resolve(__dirname, "../../plan.yaml"), "utf8");
    const planned = Object.fromEntries(
      [...plan.matchAll(/--c-dev-(below|above|near)-?(\d)?:\s*\{\s*hex:\s*"(#[0-9A-Fa-f]{6})"/g)].map(([, side, n, hex]) => [`${side}${n ?? ""}`, hex.toUpperCase()]),
    );
    expect(Object.keys(planned)).toHaveLength(7);
    expect(DEVIATION_RAMP).toEqual(planned);
    for (const [key, hex] of Object.entries(DEVIATION_RAMP)) {
      const name = `--c-dev-${key.replace(/(\d)$/, "-$1")}`;
      expect(token(name), name).toBe(hex);
    }
    expect(token("--c-dev-text")).toBe(DEVIATION_TEXT.dark.toUpperCase());
    expect(token("--c-dev-text-strong")).toBe(DEVIATION_TEXT.light.toUpperCase());
  });

  it("puts white text on step 3 only, and every cell's text at 4.5:1 or more", () => {
    for (const step of DEVIATION_STEPS) {
      expect(step.text).toBe(Math.abs(step.step) === 3 ? DEVIATION_TEXT.light : DEVIATION_TEXT.dark);
      expect(contrast(step.background, step.text), step.key).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("has no amber, red or green in it", () => {
    for (const hex of Object.values(DEVIATION_RAMP)) {
      const h = hue(hex);
      if (h == null) continue;
      // Red 345-15, amber/orange/yellow 15-70, green 70-160
      expect(h >= 160 && h <= 345, `${hex} hue ${h}`).toBe(true);
    }
  });

  it("labels the seven legend steps in order", () => {
    expect(DEVIATION_STEPS.map((s) => s.label)).toEqual([
      "3 SD or more below",
      "2 SD below",
      "1 SD below",
      "Within 0.5 SD",
      "1 SD above",
      "2 SD above",
      "3 SD or more above",
    ]);
  });
});

describe("zStep and deviationStyle", () => {
  it("steps at 0.5, 1.5 and 2.5 SD, and clamps beyond 3", () => {
    const cases = [
      [0, 0],
      [0.49, 0],
      [-0.49, 0],
      [0.5, 1],
      [-0.5, -1],
      [1.49, 1],
      [1.5, 2],
      [-2.49, -2],
      [2.5, 3],
      [-7, -3],
      [12, 3],
    ];
    for (const [z, step] of cases) expect(zStep(z), String(z)).toBe(step);
    expect(zStep(null)).toBeNull();
    expect(zStep(Number.NaN)).toBeNull();
  });

  it("maps a z to its token and its text colour", () => {
    expect(deviationStyle(2.0).backgroundVar).toBe("var(--c-dev-above-2)");
    expect(deviationStyle(-2.7).backgroundVar).toBe("var(--c-dev-below-3)");
    expect(deviationStyle(-2.7).textVar).toBe("var(--c-dev-text-strong)");
    expect(deviationStyle(0.2).backgroundVar).toBe("var(--c-dev-near)");
    expect(deviationStyle(0.2).textVar).toBe("var(--c-dev-text)");
    expect(deviationStyle(null)).toBeNull();
  });
});

describe("the words for a distance", () => {
  it("signs the distance and names the baseline", () => {
    expect(formatZ(2)).toBe("+2.0");
    expect(formatZ(-1.06)).toBe("−1.1");
    expect(formatZ(0.01)).toBe("0.0");
    expect(describeZ(2, { start: "2016-01", end: "2019-12" })).toBe("2.0 SD above the 2016-19 average");
    expect(describeZ(-1, undefined, { long: true })).toBe("1.0 standard deviation below the 2016-19 average");
    expect(describeZ(null)).toBe("not compared with the 2016-19 average");
    expect(baselineLabel({ start: "2017-01", end: "2019-12" })).toBe("2017-19");
  });

  it("says neither colour is good or bad", () => {
    expect(legendSentence()).toBe(
      "Shading shows how far each value sits from its 2016-19 average, in standard deviations. Teal is below the average and grey-purple above it. Neither colour means good or bad.",
    );
  });
});

describe("the keyboard focus ring", () => {
  // --focus-ring is a dark-teal ring with a white one inside it
  // (--focus-ring-inner): on every step, one of the two clears 3:1
  // (WCAG 1.4.11), so a focused cell always shows
  it("shows on every heat-map step", () => {
    expect(css).toMatch(/--focus-ring:\s*var\(--c-dev-below-3\)/);
    expect(css).toMatch(/--focus-ring-inner:\s*var\(--c-surface\)/);
    const outer = DEVIATION_RAMP.below3;
    const inner = DEVIATION_TEXT.light;
    for (const [key, background] of Object.entries(DEVIATION_RAMP)) {
      expect(Math.max(contrast(outer, background), contrast(inner, background)), key).toBeGreaterThanOrEqual(3);
    }
    // And on the white card around the grid
    expect(contrast(outer, inner)).toBeGreaterThanOrEqual(3);
  });
});
