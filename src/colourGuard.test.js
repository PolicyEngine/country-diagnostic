import { readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { findColourViolations, scanCss, scanInlineFills, scanJs } from "./test/colourGuard";

// One colour template: colour literals live only in the
// tokens (src/app/globals.css's :root blocks) and their JS mirror
// (src/utils/chartTheme.js). Everything else takes a token.
describe("colour guard", () => {
  it("finds no colour literal outside the token files", () => {
    const violations = findColourViolations(resolve(__dirname, ".."));
    expect(
      violations,
      `Colour literals outside the token files. Use a --c-* token (CSS) or CHART_COLOURS / SERIES_COLOURS / INCOME_RAMP (JS):\n  ${violations.join("\n  ")}\n`,
    ).toEqual([]);
  });

  it("catches hex, rgb() and named colours in CSS, but not tokens or masks", () => {
    const css = [
      ":root { --c-gain: #319795; }",
      ".a { color: #fff; }",
      ".b { box-shadow: 0 1px 2px rgba(0, 0, 0, 0.1); }",
      ".c { background: white; white-space: nowrap; }",
      ".d { color: var(--c-gain); border-color: transparent; fill: currentColor; }",
      ".e { mask-image: linear-gradient(black, transparent); }",
      ".f { --local: #abc; }",
    ].join("\n");
    expect(scanCss(css, { tokensAllowed: true }).map((v) => v.line)).toEqual([2, 3, 4, 7]);
    // Outside globals.css even a :root token may not hold a literal
    expect(scanCss(css).map((v) => v.line)).toEqual([1, 2, 3, 4, 7]);
  });

  it("reads JS strings and JSX attributes, not comments, issue numbers or entities", () => {
    const js = [
      'const a = "#D97706";',
      "// #fff in a comment",
      'const b = { background: "white", label: "policyengine-uk #2616" };',
      'const c = <rect fill="#319795" />;',
      'const d = "&#160;";',
      "const e = `0 4px 12px rgba(17, 24, 39, 0.08)`;",
      'const f = <Tag tone="teal" />;',
    ].join("\n");
    expect(scanJs(js).map((v) => v.line)).toEqual([1, 3, 4, 6]);
  });

  it("flags inline fill= and stroke= literals in JSX", () => {
    const jsx = '<g><rect fill="#fff" /><path stroke="black" /><path stroke="currentColor" fill="none" /><rect fill={`${x}`} /></g>';
    expect(scanInlineFills(jsx).map((v) => v.found)).toEqual(['fill="#fff"', 'stroke="black"']);
  });

  // Colour says better or worse only on the heat maps and dials, by each
  // series' `good` (decided 18 December 2026), through the deviation
  // tokens. No file in src/ may name a gain, loss, notice or income-ramp
  // colour (the brand teal is --c-brand)
  it("keeps gain, loss and amber tokens out of every file in src/", () => {
    const src = resolve(__dirname);
    const walk = (dir) =>
      readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
        entry.isDirectory() ? walk(join(dir, entry.name)) : /\.(jsx?|tsx?|css)$/.test(entry.name) ? [join(dir, entry.name)] : [],
      );
    const self = [join(src, "colourGuard.test.js"), join(src, "test", "colourGuard.js")];
    const banned =
      /--c-gain|--c-loss|--ramp-(gain|loss)|--c-notice|--income-ramp|CHART_COLOURS\.(gain|loss|notice)|MAGNITUDE_RAMPS|magnitudeColours|INCOME_RAMP|incomeGroupColours|change-(positive|negative)/;
    const found = walk(src)
      .filter((file) => !self.includes(file))
      .flatMap((file) =>
        readFileSync(file, "utf8")
          .split("\n")
          .map((line, i) => (banned.test(line) ? `${file.replace(src, "src")}:${i + 1}` : null))
          .filter(Boolean),
      );
    expect(found).toEqual([]);
  });

  // No amber, orange or yellow anywhere: every colour literal in the token
  // files (the only place literals may live) is checked by hue
  it("has no amber, orange or yellow colour in the token files", () => {
    const root = resolve(__dirname, "..");
    const amber = [];
    for (const file of ["src/app/globals.css", "src/utils/chartTheme.js"]) {
      readFileSync(join(root, file), "utf8")
        .split("\n")
        .forEach((line, i) => {
          for (const [, hex] of line.matchAll(/#([0-9a-fA-F]{6})\b/g)) {
            const [r, g, b] = [0, 2, 4].map((k) => parseInt(hex.slice(k, k + 2), 16) / 255);
            const max = Math.max(r, g, b);
            const min = Math.min(r, g, b);
            const light = (max + min) / 2;
            const sat = max === min ? 0 : (max - min) / (1 - Math.abs(2 * light - 1));
            if (max === min || sat < 0.3 || light < 0.1 || light > 0.97) continue;
            const hue = max === r ? (((g - b) / (max - min)) % 6) * 60 : max === g ? ((b - r) / (max - min) + 2) * 60 : ((r - g) / (max - min) + 4) * 60;
            const h = (hue + 360) % 360;
            if (h >= 20 && h <= 65) amber.push(`${file}:${i + 1} #${hex}`);
          }
        });
    }
    expect(amber).toEqual([]);
  });

  // The faded blue and red mean better and worse than the 2016-19 average
  // and nothing else: only the deviation tokens hold them, and only the
  // heat map, dials, their scale and history use them (and the price-group
  // dot plots, where a group's faster price rise is worse for it). The
  // neutral teal and grey (--c-dev-high, --c-dev-low) say only above or
  // below: the US revision heat map, CboBaselineChanges, uses those. No
  // other red or blue-grey of their hue sits in the token files
  it("keeps the deviation blue and red to the heat map", () => {
    const src = resolve(__dirname);
    const walk = (dir) =>
      readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
        entry.isDirectory() ? walk(join(dir, entry.name)) : /\.(jsx?|tsx?|css)$/.test(entry.name) ? [join(dir, entry.name)] : [],
      );
    const allowed = /(app\/globals\.css|utils\/chartTheme\.js|utils\/deviation(\.test)?\.js|components\/heatmap\/|components\/legend\/|components\/dials\/|components\/cards\/(SeriesHistoryDialog|HciGroupsCard|CboBaselineChanges|hci\/)|colourGuard)/;
    const uses = walk(src)
      .filter((file) => !allowed.test(file))
      .flatMap((file) =>
        readFileSync(file, "utf8")
          .split("\n")
          .map((line, i) => (/--c-dev-(better|worse|high|low)|DEVIATION_COLOURS\.(better|worse|high|low)|tileTone|deviationStyle/.test(line) ? `${file.replace(src, "src")}:${i + 1}` : null))
          .filter(Boolean),
      );
    expect(uses).toEqual([]);
    // Any red in the token files is the deviation red
    const root = resolve(__dirname, "..");
    const reds = [];
    for (const file of ["src/app/globals.css", "src/utils/chartTheme.js"]) {
      readFileSync(join(root, file), "utf8")
        .split("\n")
        .forEach((line, i) => {
          for (const [, hex] of line.matchAll(/#([0-9a-fA-F]{6})\b/g)) {
            const [r, g, b] = [0, 2, 4].map((k) => parseInt(hex.slice(k, k + 2), 16) / 255);
            const max = Math.max(r, g, b);
            const min = Math.min(r, g, b);
            if (max - min < 0.15 || max !== r) continue;
            const h = ((((g - b) / (max - min)) % 6) * 60 + 360) % 360;
            if ((h < 20 || h > 330) && !/--c-dev-worse|worse:/.test(line)) reds.push(`${file}:${i + 1} #${hex}`);
          }
        });
    }
    expect(reds).toEqual([]);
  });

  it("keeps blue to the heat map's better side", () => {
    // Blue: hue 200 to 255 degrees with clear colour in it. Teal (about 180)
    // and the series' deep cyan (193) are not blue
    const root = resolve(__dirname, "..");
    const blues = [];
    for (const file of ["src/app/globals.css", "src/utils/chartTheme.js"]) {
      readFileSync(join(root, file), "utf8")
        .split("\n")
        .forEach((line, i) => {
          for (const [, hex] of line.matchAll(/#([0-9a-fA-F]{6})\b/g)) {
            const [r, g, b] = [0, 2, 4].map((k) => parseInt(hex.slice(k, k + 2), 16) / 255);
            const max = Math.max(r, g, b);
            const min = Math.min(r, g, b);
            // Slate greys (chroma under 0.2) are not blue
            if (max - min < 0.2 || max !== b) continue;
            const h = ((r - g) / (max - min)) * 60 + 240;
            if (h >= 200 && h <= 255 && !/--c-dev-better|better:/.test(line)) blues.push(`${file}:${i + 1} #${hex}`);
          }
        });
    }
    expect(blues).toEqual([]);
  });
});
