import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { DEVIATION_COLOURS } from "./chartTheme";
import { baselineLabel, describeZ, deviationStyle, flipPoints, formatZ, legendGradient, legendSentence, mixHex, tileTone, zStep } from "./deviation";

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

describe("the deviation scale", () => {
  it("mirrors its three colours and two text colours between globals.css and chartTheme.js", () => {
    expect(token("--c-dev-mid")).toBe(DEVIATION_COLOURS.mid);
    expect(token("--c-dev-below")).toBe(DEVIATION_COLOURS.below);
    expect(token("--c-dev-above")).toBe(DEVIATION_COLOURS.above);
    expect(token("--c-dev-text")).toBe(DEVIATION_COLOURS.text);
    expect(token("--c-dev-text-strong")).toBe(DEVIATION_COLOURS.textStrong);
    // The old seven steps are gone
    expect(css).not.toMatch(/--c-dev-(near|below-\d|above-\d)\b/);
  });

  it("gives every tile's text 4.5:1 or more, from −3 to +3 SD in 0.01 steps", () => {
    for (let i = -300; i <= 300; i += 1) {
      const tone = tileTone(i / 100);
      expect(contrast(tone.background, tone.text), `z ${i / 100}: ${tone.background} / ${tone.text}`).toBeGreaterThanOrEqual(4.5);
      // and the page's colour is the same mix of the same tokens
      if (tone.t > 0) expect(tone.backgroundVar).toBe(`color-mix(in srgb, var(--c-dev-${tone.side}) ${(tone.t * 100).toFixed(1)}%, var(--c-dev-mid))`);
    }
  });

  it("deepens with distance, blue below and red above, white text only on the deepest tiles", () => {
    expect(tileTone(0).background).toBe(DEVIATION_COLOURS.mid);
    expect(tileTone(-3).background).toBe(DEVIATION_COLOURS.below);
    expect(tileTone(3).background).toBe(DEVIATION_COLOURS.above);
    expect(tileTone(9).background).toBe(DEVIATION_COLOURS.above);
    expect(tileTone(1).strong).toBe(false);
    expect(tileTone(3).strong).toBe(true);
    expect(tileTone(-3).textVar).toBe("var(--c-dev-text-strong)");
    expect(tileTone(0.5).textVar).toBe("var(--c-dev-text)");
    // Lighter nearer the average
    expect(luminance(tileTone(0.5).background)).toBeGreaterThan(luminance(tileTone(1.5).background));
    expect(luminance(tileTone(-0.5).background)).toBeGreaterThan(luminance(tileTone(-1.5).background));
    expect(hue(DEVIATION_COLOURS.below)).toBeGreaterThan(180);
    expect(hue(DEVIATION_COLOURS.below)).toBeLessThan(240);
    const red = hue(DEVIATION_COLOURS.above);
    expect(red < 15 || red > 345).toBe(true);
    expect(tileTone(null)).toBeNull();
    expect(deviationStyle).toBe(tileTone);
  });

  it("flips the text where dark text stops clearing 4.5:1", () => {
    for (const end of [DEVIATION_COLOURS.below, DEVIATION_COLOURS.above]) {
      const flip = flipPoints(end);
      expect(flip.dark).toBeGreaterThan(0.6);
      expect(flip.white).not.toBeNull();
      expect(contrast(mixHex(DEVIATION_COLOURS.mid, end, flip.white), DEVIATION_COLOURS.textStrong)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("draws the legend from the same scale", () => {
    expect(legendGradient()).toMatch(/^linear-gradient\(to right, var\(--c-dev-below\) 0\.0%|^linear-gradient\(to right, color-mix/);
    expect(legendGradient()).toContain("var(--c-dev-mid) 50.0%");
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
      "Colours show distance from the 2016-19 average, not good or bad: blue below it, red above it, deeper the further away, in standard deviations.",
    );
  });
});

describe("the keyboard focus ring", () => {
  // --focus-ring is a dark-teal ring with a white one inside it
  // (--focus-ring-inner): on every tile one of the two clears 3:1
  // (WCAG 1.4.11), so a focused tile always shows
  it("shows on every heat-map tile", () => {
    expect(css).toMatch(/--focus-ring:\s*var\(--c-focus\)/);
    expect(css).toMatch(/--focus-ring-inner:\s*var\(--c-surface\)/);
    const outer = token("--c-focus");
    const inner = DEVIATION_COLOURS.textStrong;
    for (let i = -30; i <= 30; i += 1) {
      const background = tileTone(i / 10).background;
      expect(Math.max(contrast(outer, background), contrast(inner, background)), String(i / 10)).toBeGreaterThanOrEqual(3);
    }
    expect(contrast(outer, inner)).toBeGreaterThanOrEqual(3);
  });
});
