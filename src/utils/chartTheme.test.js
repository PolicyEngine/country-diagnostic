import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { BAR_GAP, BAR_RADIUS, CHART_COLOURS, SERIES_COLOURS, SERIES_DASHES, barShape, roundedRectPath } from "./chartTheme";

const kebab = (name) => name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
const css = readFileSync(resolve(__dirname, "../app/globals.css"), "utf8");
const tokens = Object.fromEntries(
  [...css.matchAll(/--c-([a-z-]+):\s*(#[0-9a-fA-F]{3,6})/g)]
    // The heat map's --c-dev-* steps are mirrored by DEVIATION_RAMP (deviation.test.js)
    .filter(([, name]) => !name.startsWith("dev-"))
    .map(([, name, value]) => [name, value.toLowerCase()]),
);

describe("CHART_COLOURS", () => {
  it("mirrors the --c-* tokens in globals.css, one for one", () => {
    expect(Object.keys(tokens).sort()).toEqual(Object.keys(CHART_COLOURS).map(kebab).sort());
    for (const [name, value] of Object.entries(CHART_COLOURS)) {
      expect(tokens[kebab(name)], name).toBe(value.toLowerCase());
    }
  });

  it("gives each meaning one colour", () => {
    expect(CHART_COLOURS.after).toBe(CHART_COLOURS.brand);
    expect(CHART_COLOURS.before).toBe(CHART_COLOURS.noChange);
    // The OBR's ring is the same grey as "before"; the zero line is the text ink
    expect(CHART_COLOURS.obr).toBe(CHART_COLOURS.before);
    expect(CHART_COLOURS.zeroLine).toBe(CHART_COLOURS.text);
  });

  it("bands every second row in the neutral --pe-gray-50, fainter than the hover band and the gridlines", () => {
    const gray50 = css.match(/--pe-gray-50:\s*(#[0-9a-fA-F]{6})/)[1].toLowerCase();
    expect(CHART_COLOURS.rowBand.toLowerCase()).toBe(gray50);
    const level = (hex) => [1, 3, 5].reduce((sum, i) => sum + parseInt(hex.slice(i, i + 2), 16), 0);
    expect(level(CHART_COLOURS.rowBand)).toBeGreaterThan(level(CHART_COLOURS.hover));
    expect(level(CHART_COLOURS.rowBand)).toBeGreaterThan(level(CHART_COLOURS.grid));
  });

  it("rounds a row band as --row-radius", async () => {
    const { ROW_RADIUS } = await import("./chartTheme");
    expect(css).toMatch(new RegExp(`--row-radius:\\s*${ROW_RADIUS}px;`));
  });

});

describe("sweepAxis", () => {
  it("ends at the sweep's last point, with round ticks inside it", async () => {
    const { sweepAxis } = await import("./chartTheme");
    expect(sweepAxis(225000)).toEqual({ domain: [0, 225000], ticks: [0, 50000, 100000, 150000, 200000] });
    expect(sweepAxis(150000)).toEqual({ domain: [0, 150000], ticks: [0, 50000, 100000, 150000] });
  });
});

describe("SERIES_COLOURS", () => {
  it("mirrors the --series-* tokens in globals.css, one for one", async () => {
    const { SERIES_COLOURS } = await import("./chartTheme");
    const fromCss = [...css.matchAll(/--series-(\d+):\s*(#[0-9a-fA-F]{6})/g)].map(([, step, value]) => [
      Number(step),
      value.toLowerCase(),
    ]);
    expect(fromCss).toEqual(SERIES_COLOURS.map((colour, index) => [index + 1, colour.toLowerCase()]));
  });
});

describe("orderBySize", () => {
  it("orders by mean absolute value over the published points, largest first", async () => {
    const { orderBySize } = await import("./chartTheme");
    const points = [
      { a: -1, b: 0, c: 3 },
      { a: -1, b: 4, c: -3 },
      { unpublished: true, a: 100 },
    ];
    expect(orderBySize(["a", "b", "c"], points)).toEqual(["c", "b", "a"]);
    // Ties keep the order given
    expect(orderBySize(["x", "y"], [{ x: 1, y: -1 }])).toEqual(["x", "y"]);
  });
});

describe("symmetricAxis", () => {
  it("is ±the largest absolute value, rounded up to a round step", async () => {
    const { symmetricAxis } = await import("./chartTheme");
    expect(symmetricAxis([-7.7, 4.6])).toEqual({ domain: [-10, 10], ticks: [-10, -5, 0, 5, 10] });
    expect(symmetricAxis([0.3, -0.12])).toEqual({
      domain: [-0.4, 0.4],
      ticks: [-0.4, -0.2, 0, 0.2, 0.4],
    });
  });

  it("puts 0 in the middle tick", async () => {
    const { symmetricAxis } = await import("./chartTheme");
    for (const values of [[-3, 1], [2, -950], [0.004, -0.001]]) {
      const { domain, ticks } = symmetricAxis(values);
      expect(domain[0]).toBe(-domain[1]);
      expect(ticks[(ticks.length - 1) / 2]).toBe(0);
      expect(domain[1]).toBeGreaterThanOrEqual(Math.max(...values.map(Math.abs)));
    }
  });
});

describe("divergingAxis", () => {
  it("fits each side, never forced symmetric, when values fall on both sides of 0", async () => {
    const { divergingAxis } = await import("./chartTheme");
    expect(divergingAxis([-0.46, 0.13])).toEqual({ domain: [-0.5, 0.15], ticks: [-0.5, -0.4, -0.3, -0.2, -0.1, 0, 0.1] });
    expect(divergingAxis([-7.7, 4.6])).toEqual({ domain: [-10, 5], ticks: [-10, -7.5, -5, -2.5, 0, 2.5, 5] });
    // A symmetric input stays symmetric (the salary sweep's change axis)
    const { domain } = divergingAxis([-120, 120]);
    expect(domain[0]).toBe(-domain[1]);
  });

  it("runs from 0 when every value has one sign", async () => {
    const { divergingAxis, zeroBasedAxis } = await import("./chartTheme");
    expect(divergingAxis([-7.7, -1, 0])).toEqual(zeroBasedAxis([-7.7, -1, 0]));
    expect(divergingAxis([2, 5])).toEqual(zeroBasedAxis([2, 5]));
  });
});

describe("barShape: one bar style", () => {
  const corners = (d) => (d.match(/A/g) || []).length;
  const draw = (keys, props, options) => barShape(keys, options)(props).props;

  it("rounds only a stack's outer end and leaves a gap at each inner join", () => {
    const payload = { a: 2, b: 3 };
    // Upright bars: a sits on zero, b on top of it
    const inner = draw(["a", "b"], { x: 0, y: 60, width: 20, height: 40, payload, dataKey: "a", fill: CHART_COLOURS.brand });
    const outer = draw(["a", "b"], { x: 0, y: 0, width: 20, height: 60, payload, dataKey: "b", fill: CHART_COLOURS.brand });
    expect(corners(inner.d)).toBe(0);
    expect(inner.d.startsWith(`M0,${60 + BAR_GAP}`)).toBe(true);
    expect(corners(outer.d)).toBe(2);
  });

  it("rounds both ends of a 100% bar running across", () => {
    const payload = { a: 50, b: 50 };
    const options = { layout: "vertical", roundBase: true };
    const first = draw(["a", "b"], { x: 0, y: 0, width: 50, height: 12, payload, dataKey: "a" }, options);
    const last = draw(["a", "b"], { x: 50, y: 0, width: 50, height: 12, payload, dataKey: "b" }, options);
    expect(corners(first.d)).toBe(2);
    expect(corners(last.d)).toBe(2);
  });

  it("treats negatives on their own side of zero", () => {
    const payload = { a: -2, b: 3 };
    const neg = draw(["a", "b"], { x: 0, y: 50, width: 20, height: 20, payload, dataKey: "a" });
    expect(corners(neg.d)).toBe(2);
  });

  it("caps the radius at half the bar's thickness", () => {
    expect(roundedRectPath(0, 0, 100, 4, [BAR_RADIUS, BAR_RADIUS, BAR_RADIUS, BAR_RADIUS])).toContain("A2,2");
  });
});

// Deuteranopia (Machado, Oliveira and Fernandes 2009, severity 1) and
// CIELAB distance: the first four series colours stay clearly apart for a
// red-green colour-blind reader, and every one is distinct for others
describe("the series palette", () => {
  const lin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const DEUT = [
    [0.367322, 0.860646, -0.227968],
    [0.280085, 0.672501, 0.047413],
    [-0.01182, 0.04294, 0.968881],
  ];
  const labOfLinear = ([r, g, b]) => {
    const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
    const x = (0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047;
    const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    const z = (0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883;
    return [116 * f(y) - 16, 500 * (f(x) - f(y)), 200 * (f(y) - f(z))];
  };
  const clamp = (v) => Math.max(0, Math.min(1, v));
  const deut = (hex) => {
    const l = rgb(hex).map(lin);
    return labOfLinear(DEUT.map((row) => clamp(row.reduce((s, m, j) => s + m * l[j], 0))));
  };
  const normal = (hex) => labOfLinear(rgb(hex).map(lin));
  const minDistance = (colours, lab) => {
    let min = Infinity;
    colours.forEach((a, i) => colours.slice(i + 1).forEach((b) => {
      const [p, q] = [lab(a), lab(b)];
      min = Math.min(min, Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]));
    }));
    return min;
  };

  it("keeps the first four lines apart under deuteranopia", () => {
    expect(minDistance(SERIES_COLOURS.slice(0, 4), deut)).toBeGreaterThan(20);
  });

  it("keeps all five apart for other readers and dashes the fifth", () => {
    expect(minDistance([...SERIES_COLOURS], normal)).toBeGreaterThan(20);
    expect(SERIES_DASHES[4]).toBeTruthy();
  });
});
