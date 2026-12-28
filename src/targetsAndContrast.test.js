// Sizes and colours set in the stylesheets, which jsdom does not lay out:
// text at 4.5:1 or more on its background, and tap targets 24px high.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ALL_DATA_FORMATS } from "./components/HeaderStatus";

const css = (path) => readFileSync(new URL(path, import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const globals = css("./app/globals.css");
const calendar = css("./components/overview/ReleaseCalendar.css");
const cards = css("./components/cards/cards.css");

/** The declarations of every rule that names `selector`, later ones last. */
const rule = (text, selector) =>
  [...text.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .filter(([, selectors]) => selectors.split(",").some((s) => s.trim() === selector))
    .map(([, , body]) => body)
    .join("\n");
const value = (text, selector, property) => [...rule(text, selector).matchAll(new RegExp(`(?:^|[;\\s])${property}:\\s*([^;]+);`, "g"))].at(-1)?.[1].trim();

/** A colour from its token, through any token that names another. */
const hex = (colour) => {
  const name = /^var\((--[\w-]+)\)$/.exec(colour)?.[1];
  return name ? hex(new RegExp(`${name}:\\s*([^;]+);`).exec(globals)[1].trim()) : colour;
};
const luminance = (colour) => {
  const full = hex(colour).replace(/^#(.)(.)(.)$/, "#$1$1$2$2$3$3");
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(full.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

describe("text contrast", () => {
  it.each([
    ["a weekend heading", value(calendar, ".release-grid th.is-weekend", "color"), value(calendar, ".release-grid th", "background")],
    ["a weekend day", value(calendar, ".release-cell.is-weekend", "color"), value(calendar, ".release-cell.is-weekend", "background")],
    ["a weekend day under the pointer", value(calendar, ".release-cell.is-weekend", "color"), value(calendar, ".release-cell:hover", "background")],
    ["a past day", value(calendar, ".release-cell.is-past .release-cell-day", "color"), value(calendar, ".release-cell.is-weekend", "background")],
    ["a past day in the phone's list", value(calendar, ".release-week-day.is-past .release-week-date", "color"), "var(--c-surface)"],
    ["the rent covered", value(cards, ".rent-cap-in", "color"), value(cards, ".rent-cap-covered", "background")],
  ])("is at least 4.5:1 for %s", (_, text, background) => {
    expect(contrast(text, background)).toBeGreaterThanOrEqual(4.5);
  });

  it("does not fade the calendar's day numbers", () => {
    expect(rule(calendar, ".release-cell.is-past .release-cell-day")).not.toContain("opacity");
    expect(rule(calendar, ".release-week-day.is-past")).not.toContain("opacity");
  });
});

it.each([
  ["./components/cards/CardFoot.css", ".date-tags-more"],
  ["./components/cards/CardFoot.css", ".date-tags-calendar"],
  ["./components/heatmap/HeatMap.css", ".heatmap-advanced-reset"],
  ["./components/cards/households/UkVisuals.css", ".uk-breakdown summary"],
  ["./app/globals.css", ".site-footer-logo"],
])("%s gives %s a target at least 24px high", (path, selector) => {
  expect(parseFloat(value(css(path), selector, "min-height"))).toBeGreaterThanOrEqual(24);
});

it("describes the all-data workbook as it is: the values on one sheet, not a sheet a series", () => {
  const [, , detail] = ALL_DATA_FORMATS.find(([format]) => format === "excel");
  expect(detail).not.toContain("sheet each");
  expect(detail).toContain("one sheet");
});
