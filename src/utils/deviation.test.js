import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { DEVIATION_COLOURS } from "./chartTheme";
import { GOOD, NEUTRAL_DEPTH, baselineLabel, describeZ, deviationStyle, flipPoints, formatZ, goodShort, goodText, legendGradient, legendSentence, mixHex, readGood, tileTone, toneSide, zStep } from "./deviation";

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

const SIDES = ["better", "worse", "low", "high"];

describe("the deviation scale", () => {
  it("mirrors its five colours and two text colours between globals.css and chartTheme.js", () => {
    expect(token("--c-dev-mid")).toBe(DEVIATION_COLOURS.mid);
    for (const side of SIDES) expect(token(`--c-dev-${side}`), side).toBe(DEVIATION_COLOURS[side]);
    expect(token("--c-dev-text")).toBe(DEVIATION_COLOURS.text);
    expect(token("--c-dev-text-strong")).toBe(DEVIATION_COLOURS.textStrong);
    // The old seven steps, and the below/above pair, are gone
    expect(css).not.toMatch(/--c-dev-(near|below|above|below-\d|above-\d)\b/);
  });

  it("gives every tile's text 4.5:1 or more, from −3 to +3 SD in 0.01 steps, for every direction", () => {
    for (const good of GOOD) {
      for (let i = -300; i <= 300; i += 1) {
        const tone = tileTone(i / 100, good);
        expect(contrast(tone.background, tone.text), `${good} z ${i / 100}: ${tone.background} / ${tone.text}`).toBeGreaterThanOrEqual(4.5);
        // and the page's colour is the same mix of the same tokens
        if (tone.t > 0) expect(tone.backgroundVar).toBe(`color-mix(in srgb, var(--c-dev-${tone.side}) ${(tone.t * 100).toFixed(1)}%, var(--c-dev-mid))`);
      }
    }
  });

  it("is blue where a measure is better than its average and red where worse, by its good", () => {
    // Higher is better (GDP): above the average is blue, below red
    expect(tileTone(3, "higher").background).toBe(DEVIATION_COLOURS.better);
    expect(tileTone(-3, "higher").background).toBe(DEVIATION_COLOURS.worse);
    // Lower is better (inflation): above the average is red, below blue
    expect(tileTone(3, "lower").background).toBe(DEVIATION_COLOURS.worse);
    expect(tileTone(-3, "lower").background).toBe(DEVIATION_COLOURS.better);
    expect(tileTone(9, "lower").background).toBe(DEVIATION_COLOURS.worse);
    // Neither (Bank Rate): teal above, grey below; so too without a good
    // ... faded: at 3 SD only NEUTRAL_DEPTH of the way to their ends, with dark text
    expect(tileTone(3, "neutral").background).toBe(mixHex(DEVIATION_COLOURS.mid, DEVIATION_COLOURS.high, NEUTRAL_DEPTH));
    expect(tileTone(-3, "neutral").background).toBe(mixHex(DEVIATION_COLOURS.mid, DEVIATION_COLOURS.low, NEUTRAL_DEPTH));
    expect(tileTone(-9, "neutral").textVar).toBe("var(--c-dev-text)");
    expect(tileTone(3).side).toBe("high");
    expect(tileTone(3, "sideways").side).toBe("high");
    expect(toneSide(1, "higher")).toBe("better");
    expect(toneSide(-1, "lower")).toBe("better");
    expect(toneSide(0, "lower")).toBe("mid");
    // The step stays the true z's: the colour flips, the numbers never do
    expect(tileTone(2, "higher").step).toBe(2);
    expect(tileTone(-2, "higher").step).toBe(-2);
    for (const good of GOOD) {
      expect(tileTone(0, good).background).toBe(DEVIATION_COLOURS.mid);
      expect(tileTone(1, good).strong).toBe(false);
      expect(tileTone(3, good).strong).toBe(good !== "neutral");
      expect(tileTone(-3, good).textVar).toBe(good === "neutral" ? "var(--c-dev-text)" : "var(--c-dev-text-strong)");
      expect(tileTone(0.5, good).textVar).toBe("var(--c-dev-text)");
      // Lighter nearer the average
      expect(luminance(tileTone(0.5, good).background)).toBeGreaterThan(luminance(tileTone(1.5, good).background));
      expect(luminance(tileTone(-0.5, good).background)).toBeGreaterThan(luminance(tileTone(-1.5, good).background));
    }
    expect(hue(DEVIATION_COLOURS.better)).toBeGreaterThan(180);
    expect(hue(DEVIATION_COLOURS.better)).toBeLessThan(240);
    const red = hue(DEVIATION_COLOURS.worse);
    expect(red < 15 || red > 345).toBe(true);
    // The neutral pair: a teal (not blue) and a grey with little colour
    expect(hue(DEVIATION_COLOURS.high)).toBeGreaterThan(165);
    expect(hue(DEVIATION_COLOURS.high)).toBeLessThan(195);
    const [r, g, b] = [1, 3, 5].map((k) => parseInt(DEVIATION_COLOURS.low.slice(k, k + 2), 16));
    expect(Math.max(r, g, b) - Math.min(r, g, b)).toBeLessThan(40);
    expect(tileTone(null)).toBeNull();
    expect(deviationStyle).toBe(tileTone);
  });

  it("says which way is better in words", () => {
    expect(readGood("higher")).toBe("higher");
    expect(readGood(undefined)).toBe("neutral");
    expect(goodText("higher")).toBe("Higher is better: blue above the average, red below it.");
    expect(goodText("lower")).toBe("Lower is better: blue below the average, red above it.");
    expect(goodText(null)).toMatch(/^Neither higher nor lower is clearly better/);
    expect([goodShort("higher"), goodShort("lower"), goodShort("neutral")]).toEqual(["Higher", "Lower", "Neither"]);
  });

  it("flips the text where dark text stops clearing 4.5:1", () => {
    for (const side of SIDES) {
      const end = DEVIATION_COLOURS[side];
      const flip = flipPoints(end);
      expect(flip.dark, side).toBeGreaterThan(0.6);
      expect(flip.white, side).not.toBeNull();
      expect(contrast(mixHex(DEVIATION_COLOURS.mid, end, flip.white), DEVIATION_COLOURS.textStrong)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("draws the legends from the same scale: better to worse, and below to above for the neutral key", () => {
    expect(legendGradient()).toMatch(/^linear-gradient\(to right, color-mix\(in srgb, var\(--c-dev-better\)/);
    expect(legendGradient()).toContain("var(--c-dev-mid) 50.0%");
    expect(legendGradient()).toMatch(/var\(--c-dev-worse\) 100\.0%, var\(--c-dev-mid\)\) 100\.0%\)$/);
    expect(legendGradient("neutral")).toMatch(/^linear-gradient\(to right, color-mix\(in srgb, var\(--c-dev-low\)/);
    expect(legendGradient("neutral")).toContain("--c-dev-high");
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

  it("says blue is better, red worse, and teal and grey neither", () => {
    expect(legendSentence()).toBe(
      "Colours show how far each value is from its 2016-19 average, in standard deviations: blue where that is better, red where it is worse, deeper the further away. Measures with no clear better direction, such as interest rates and house prices, use teal above the average and grey below it.",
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
    for (const good of GOOD) {
      for (let i = -30; i <= 30; i += 1) {
        const background = tileTone(i / 10, good).background;
        expect(Math.max(contrast(outer, background), contrast(inner, background)), `${good} ${i / 10}`).toBeGreaterThanOrEqual(3);
      }
    }
    expect(contrast(outer, inner)).toBeGreaterThanOrEqual(3);
  });
});
