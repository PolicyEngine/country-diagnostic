/**
 * Every card that shows data, on every tab and sub-tab, has the one
 * Download menu (icon button at the top right of its header, tooltip
 * "Download", named "Download <card title>"), and its CSV parses: a "#"
 * header block (title first), one header row, rows of the same width,
 * and the card's own headline figures among its values.
 *
 * The page is drawn from the published data (public/data), as the reader
 * sees it, not the small test fixtures.
 */
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render } from "@testing-library/react";

// The CSV each menu would save
const saved = [];
vi.mock("./utils/downloadFile", async (load) => {
  const real = await load();
  return { ...real, downloadFile: (content, filename) => saved.push({ content: String(content), filename }) };
});

const { default: App } = await import("./App");
const { VIEWS } = await import("./utils/views");
const { clearDataFiles } = await import("./hooks/useDataFile");

const DATA = resolve(__dirname, "..", "public", "data", "uk");

const settle = async (rounds = 8) => {
  for (let i = 0; i < rounds; i += 1) await act(() => new Promise((r) => setTimeout(r, 0)));
};

beforeAll(() => {
  clearDataFiles();
  vi.stubGlobal("fetch", async (url) => {
    const name = String(url).replace(/^.*\/data\//, "").split("?")[0];
    const file = join(DATA, name);
    if (!existsSync(file)) return { ok: false, status: 404, text: async () => "" };
    const text = readFileSync(file, "utf8");
    return { ok: true, status: 200, text: async () => text };
  });
  // jsdom has no layout: give elements a size so charts draw
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({ x: 0, y: 0, top: 0, left: 0, right: 800, bottom: 400, width: 800, height: 400, toJSON() {} });
});
afterAll(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  clearDataFiles();
});

/** One CSV line's fields (RFC 4180). */
function fields(line) {
  const out = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') {
        field += '"';
        i += 1;
      } else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") {
      out.push(field);
      field = "";
    } else field += ch;
  }
  out.push(field);
  return out;
}

/** The CSV as { header ("#" lines), columns, rows }; throws on a ragged row. */
function parseCsv(text) {
  const lines = text.replace(/^﻿/, "").replace(/\r\n$/, "").split(/\r?\n/);
  const header = [];
  let i = 0;
  while (i < lines.length && /^"?#/.test(lines[i])) header.push(fields(lines[i++])[0]);
  const columns = fields(lines[i++] ?? "");
  const rows = [];
  for (; i < lines.length; i += 1) {
    if (/^"?#/.test(lines[i])) continue;
    const row = fields(lines[i]);
    if (row.length !== columns.length) throw new Error(`ragged row ${i}: ${row.length} of ${columns.length}`);
    rows.push(row);
  }
  return { header, columns, rows };
}

// Cards that show data
const CARD_SELECTOR = ".dial-card, .charts-grid > div, .charts-stack > div, .methods-section";
// Cards with nothing to download: words only, or not published yet
const EXEMPT = [/^What it shows$/, /^How to read the colours$/, /^Revisions and models$/, /^Download all data$/];
const exempt = (card, title) =>
  EXEMPT.some((re) => re.test(title)) ||
  card.matches(".placeholder-card, [data-placeholder]") ||
  Boolean(card.querySelector(":scope > .card-state, :scope > [data-placeholder]"));

const pages = VIEWS.flatMap((view) =>
  view.subTabs?.length ? view.subTabs.map((sub) => [`${view.label} › ${sub.label}`, `?tab=${view.value}&sub=${sub.value}`]) : [[view.label, `?tab=${view.value}`]],
);

describe("a Download menu on every data card", () => {
  for (const [name, search] of pages) {
    it(`${name}: every card has one, named for the card, and its CSV parses`, async () => {
      window.history.replaceState({}, "", `/${search}`);
      render(<App />);
      await settle();
      const panel = document.querySelector('[role="tabpanel"]:not([hidden])');
      const scope = panel.querySelector('[role="tabpanel"]:not([hidden])') ?? panel;
      const cards = [...document.querySelectorAll(".dial-card"), ...scope.querySelectorAll(CARD_SELECTOR)].filter(
        (card, index, all) => all.indexOf(card) === index && !card.closest("[hidden]"),
      );
      expect(cards.length).toBeGreaterThan(0);
      const missing = [];
      let checked = 0;
      for (const card of cards) {
        const title = (card.querySelector("h3 .title-text, h3")?.textContent ?? "").trim();
        if (exempt(card, title)) continue;
        const button = card.querySelector(".chart-download-button:not([disabled])");
        if (!button) {
          missing.push(title || card.className);
          continue;
        }
        expect(button.getAttribute("aria-label")).toMatch(/^Download /);
        fireEvent.click(button);
        const menu = document.getElementById(button.getAttribute("aria-controls"));
        const formats = menu ? [...menu.querySelectorAll("[data-format]")].map((item) => item.dataset.format) : [];
        expect(formats, title).toContain("csv");
        const before = saved.length;
        fireEvent.click(menu.querySelector('[data-format="csv"]'));
        await settle(2);
        expect(saved.length, `${title}: no CSV saved`).toBe(before + 1);
        const { content, filename } = saved.at(-1);
        expect(filename).toMatch(/^[a-z0-9-]+\.csv$/);
        const csv = parseCsv(content);
        expect(csv.header[0], `${title}: title line`).toMatch(/^# \S/);
        expect(csv.columns.length, `${title}: columns`).toBeGreaterThan(0);
        checked += 1;
        fireEvent.keyDown(document, { key: "Escape" });
      }
      // Overview: the four dials at least, not all "coming soon"
      expect(checked).toBeGreaterThanOrEqual(search === "?tab=overview" ? 4 : 0);
      expect(missing).toEqual([]);
      cleanup();
    });
  }
});

describe("CSVs match what the cards show", () => {
  it("a dial's CSV holds its shown value", async () => {
    window.history.replaceState({}, "", "/?tab=overview");
    render(<App />);
    await settle();
    for (const card of document.querySelectorAll(".dial-card")) {
      const shown = card.querySelector(".dial-value")?.textContent ?? "";
      const value = Number((shown.match(/[−-]?\d+(\.\d+)?/)?.[0] ?? "").replace("−", "-"));
      if (!Number.isFinite(value)) continue;
      const button = card.querySelector(".chart-download-button:not([disabled])");
      fireEvent.click(button);
      fireEvent.click(document.getElementById(button.getAttribute("aria-controls")).querySelector('[data-format="csv"]'));
      await settle(2);
      const csv = parseCsv(saved.at(-1).content);
      const numbers = csv.rows.flat().map(Number).filter(Number.isFinite);
      expect(numbers.some((n) => Math.abs(n - value) < 0.051), `${shown} in the CSV`).toBe(true);
      fireEvent.keyDown(document, { key: "Escape" });
    }
    cleanup();
  });
});
