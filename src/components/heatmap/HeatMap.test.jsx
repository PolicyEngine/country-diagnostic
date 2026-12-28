import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import HeatMap, { extraGroups, groupName, heatmapHeadline, orderRows, pickRows, rowFlags, rowHasBaseline, shownColumns } from "./HeatMap";
import { heatmapCsv, isProvisional, shortWhen } from "./heatmapRows";
import { readHeatmap } from "../../utils/dataContract";
import { RegistryContext } from "../../utils/registryContext";
import { downloadFile } from "../../utils/downloadFile";
import { fixture, serveFixtures, stopServing } from "../../test/fixtureFetch";
// Served only to the test that needs it: the shared fixtures have no Jobs
// heat map, which the tab smoke test relies on
import jobsHeatmap from "../../test/extra/heatmap-jobs.json";

const settle = async () => {
  for (let i = 0; i < 3; i += 1) await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
};

async function renderHeatMap() {
  render(<HeatMap tab="prices" label="Prices" />);
  await settle();
  return screen.getByRole("grid", { name: "Prices against 2016-19: heat map" });
}

// Choose an option in the card's Options popover
// Options closes itself a moment after a pick (ControlBar's PICK_CLOSE_MS), which
// on a slow machine can be before the next step: open it again, as a reader would.
async function inOptions(role, name) {
  for (let i = 0; i < 3 && !screen.queryByRole(role, { name }); i += 1) {
    fireEvent.click(screen.getByRole("button", { name: /^Options:/ }));
    await settle();
  }
  return screen.getByRole(role, { name });
}

async function choose(name) {
  fireEvent.click(await inOptions("radio", name));
  await settle();
}

const rowOf = (grid, name) => within(grid).getByRole("rowheader", { name: new RegExp(`^${name}`) }).closest("tr");
// A row's info icon: its accessible name holds the tooltip's text
const infoOf = (row) => within(row).getByRole("button", { name: /^About / });

// The downloads write files through downloadFile: catch them instead
vi.mock("../../utils/downloadFile", async (importOriginal) => ({ ...(await importOriginal()), downloadFile: vi.fn(), downloadSvg: vi.fn() }));

beforeEach(() => serveFixtures());
afterEach(() => {
  cleanup();
  stopServing();
});

describe("heat map rows", () => {
  const data = readHeatmap(fixture("heatmap/prices.json"));
  const rows = data.groups.flatMap((g) => g.rows);
  const bySeries = Object.fromEntries(rows.map((r) => [r.series, r]));

  it("colours only rows with enough baseline observations", () => {
    expect(rowHasBaseline(bySeries.cpi)).toBe(true);
    expect(rowHasBaseline(bySeries.dmp_price_exp)).toBe(true);
    expect(rowHasBaseline(bySeries.hh_infl_exp)).toBe(false);
  });

  it("flags a short baseline with its own years, and a missing one", () => {
    expect(rowFlags(bySeries.dmp_price_exp, data.baseline)).toEqual(["Short baseline: 2017-19"]);
    expect(rowFlags(bySeries.hh_infl_exp, data.baseline)).toEqual(["No pre-2020 baseline"]);
    expect(rowFlags(bySeries.cpi, data.baseline)).toEqual([]);
  });

  it("sorts by category or by the latest distance, largest first", () => {
    expect(orderRows(data.groups, "category").map((r) => r.row.series)).toEqual(["cpi", "core_cpi", "dmp_price_exp", "hh_infl_exp"]);
    expect(orderRows(data.groups, "distance").map((r) => r.row.series)).toEqual(["core_cpi", "cpi", "dmp_price_exp", "hh_infl_exp"]);
  });

  it("counts the measures far from their average in its headline", () => {
    expect(heatmapHeadline(data.groups, data.baseline)).toBe(
      "Of the 3 measures compared with their 2016-19 average, 2 sit 1.5 SD or more above it and 0 sit 1.5 SD or more below it at their latest reading.",
    );
  });
});

describe("the heat map", () => {
  it("shades each cell by its distance and prints its value", async () => {
    const grid = await renderHeatMap();
    const cpi = rowOf(grid, "CPI, 12-month rate");
    const latest = within(cpi).getAllByRole("gridcell")[0];
    expect(latest).toHaveTextContent("3.6%");
    // z = (3.6 - 1.91) / 0.86 = 1.97: step 2 above
    expect(latest).toHaveAttribute("data-step", "2");
    // CPI is better lower: 1.97 of the 3 SD to the end of the red (worse) side
    expect(latest.style.getPropertyValue("--tile-bg")).toMatch(/^color-mix\(in srgb, var\(--c-dev-worse\) 65\.\d%, var\(--c-dev-mid\)\)$/);
    expect(latest.style.color).toBe("var(--c-dev-text)");
    expect(latest).toHaveAttribute("aria-label", "CPI, 12-month rate, October 2026: 3.6%, 2.0 SD above the 2016-19 average");
  });

  it("leaves a row without a baseline unshaded, marked, with its note in the tooltip only", async () => {
    const grid = await renderHeatMap();
    const row = rowOf(grid, "Household inflation expectations");
    for (const cell of within(row).getAllByRole("gridcell")) expect(cell).not.toHaveAttribute("data-step");
    // A small mark by the name and a dashed latest tile, no visible note
    expect(row.querySelector(".heatmap-nobase")).not.toBeNull();
    expect(within(row).getAllByRole("gridcell")[0]).toHaveClass("is-uncoloured");
    expect(within(grid).queryByText(/No pre-2020 baseline/)).toBeNull();
    expect(within(grid).queryByText(/Short baseline/)).toBeNull();
    expect(infoOf(row).getAttribute("aria-label")).toMatch(/Baseline: No pre-2020 baseline, so not coloured/);
    expect(infoOf(rowOf(grid, "Firms' expected price growth")).getAttribute("aria-label")).toMatch(/Baseline: Short baseline: 2017-19; average/);
    expect(rowOf(grid, "Household inflation expectations").querySelector("th").getAttribute("aria-label")).toMatch(/not coloured: no pre-2020 baseline/);
  });

  it("prints a dash in a month with no value", async () => {
    const grid = await renderHeatMap();
    const core = rowOf(grid, "Core CPI, 12-month rate");
    const empty = within(core).getByRole("gridcell", { name: /February 2026: no value published/ });
    expect(empty).toHaveTextContent("—");
    expect(empty).not.toHaveAttribute("data-step");
  });

  it("puts one legend box below the grid, better to worse, and the colour lines in About this chart", async () => {
    const grid = await renderHeatMap();
    const legend = screen.getByRole("group", { name: "Heat map legend" });
    // Below the grid, not in the controls row
    expect(grid.compareDocumentPosition(legend) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(document.querySelector(".chart-controls").contains(legend)).toBe(false);
    expect(within(legend).getByText(/Better than the 2016-19 average/)).toBeInTheDocument();
    expect(within(legend).getByText(/^Worse/)).toBeInTheDocument();
    // Every prices row is better lower: no neutral key
    expect(legend.querySelector(".deviation-neutral")).toBeNull();
    expect(legend.querySelector(".deviation-scale-bar").style.getPropertyValue("--legend-bar")).toMatch(/^linear-gradient\(to right, /);
    // The fixture has a row with no baseline (no provisional one)
    expect(within(legend).getByText("Not coloured: no pre-2020 baseline")).toBeInTheDocument();
    expect(within(legend).queryByText("Provisional")).toBeNull();
    expect(screen.queryByText("Colours show distance from the 2016-19 average, not good or bad.")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /About this chart/ }));
    await settle();
    expect(screen.getByText(/^Colour shows distance from the 2016-19 average and whether that is better or worse: blue better, red worse/)).toBeInTheDocument();
    expect(screen.getByText(/^Measures with no clear better direction .* use teal above the 2016-19 average and grey below it/)).toBeInTheDocument();
    expect(screen.getByText((_, el) => el?.tagName === "P" && el.textContent === "z = (value − 2016-19 average) ÷ 2016-19 standard deviation")).toBeInTheDocument();
    expect(screen.getByText("Quarterly values sit under the quarter's last month")).toBeInTheDocument();
    expect(screen.getByText(/^Better or worse is a judgement on each measure's direction alone/)).toBeInTheDocument();
    expect(screen.getByText("Data through October 2026")).toBeInTheDocument();
  });

  it("heads the months on two levels, the year only where it changes, the latest month marked", async () => {
    const grid = await renderHeatMap();
    const heads = within(grid).getAllByRole("columnheader");
    expect(heads.map((h) => h.textContent)).toEqual(
      expect.arrayContaining(["Measure", "Latest", "Average2016-19", "12 monthsHistory"]),
    );
    const months = heads.filter((h) => h.classList.contains("heatmap-month"));
    expect(months).toHaveLength(12);
    const year = (h) => h.querySelector(".heatmap-head-year").textContent;
    const month = (h) => h.querySelector(".heatmap-head-month").textContent;
    // 2025-11 to 2026-10: "2025" over Nov, "2026" over Jan, none elsewhere
    expect(months.map(month)).toEqual(["Nov", "Dec", "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct"]);
    expect(months.map(year)).toEqual(["2025", "", "2026", "", "", "", "", "", "", "", "", ""]);
    expect(months.at(-1)).toHaveClass("is-latest");
    expect(months.at(-1).querySelector(".heatmap-head-dot")).not.toBeNull();
    expect(months.at(-1)).toHaveTextContent(/October 2026, latest month/);
  });

  it("heads each group with its count, and folds it away", async () => {
    const grid = await renderHeatMap();
    const toggle = within(grid).getByRole("button", { name: /^Headline/ });
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(toggle).toHaveTextContent("2 measures");
    fireEvent.click(toggle);
    await settle();
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(within(grid).queryByRole("rowheader", { name: /^CPI, 12-month rate/ })).toBeNull();
    expect(within(grid).getByRole("rowheader", { name: /^Firms' expected price growth/ })).toBeInTheDocument();
    fireEvent.click(toggle);
    await settle();
    expect(within(grid).getByRole("rowheader", { name: /^CPI, 12-month rate/ })).toBeInTheDocument();
  });

  it("ends each row with its last 12 months as a line, and an arrow on the latest", async () => {
    const grid = await renderHeatMap();
    const cpi = rowOf(grid, "CPI, 12-month rate");
    const trend = within(cpi).getAllByRole("gridcell").at(-1);
    expect(trend.getAttribute("aria-label")).toMatch(/^CPI, 12-month rate\. Last 12 months: from /);
    expect(trend.querySelector("polyline")).not.toBeNull();
    expect(within(cpi).getAllByRole("gridcell")[0].querySelector(".heatmap-dir")).not.toBeNull();
  });

  it("moves between cells with the arrow keys, Home and End", async () => {
    const grid = await renderHeatMap();
    const first = within(grid).getAllByRole("rowheader").find((h) => h.getAttribute("tabindex") === "0");
    expect(first).toHaveTextContent("CPI, 12-month rate");
    act(() => first.focus());
    fireEvent.keyDown(grid, { key: "ArrowRight" });
    await settle();
    expect(document.activeElement).toHaveAttribute("aria-label", expect.stringMatching(/^CPI, 12-month rate, October 2026: 3\.6%/));
    // The detail line under the grid follows the focused cell
    expect(document.querySelector(".heatmap-detail")).toHaveTextContent(/CPI, 12-month rate, October 2026: 3\.6% · 2\.0 SD above the 2016-19 average/);
    fireEvent.keyDown(grid, { key: "ArrowDown" });
    await settle();
    expect(document.activeElement).toHaveAttribute("aria-label", expect.stringMatching(/^Core CPI, 12-month rate, October 2026/));
    fireEvent.keyDown(grid, { key: "End" });
    await settle();
    expect(document.activeElement).toHaveAttribute("aria-label", expect.stringMatching(/^Core CPI, 12-month rate\. Last 12 months/));
    fireEvent.keyDown(grid, { key: "ArrowLeft" });
    await settle();
    expect(document.activeElement).toHaveAttribute("aria-label", expect.stringMatching(/^Core CPI, 12-month rate, October 2026: 3\.1%/));
    expect(document.activeElement).toHaveAttribute("tabindex", "0");
    fireEvent.keyDown(grid, { key: "Home", ctrlKey: true });
    await settle();
    expect(document.activeElement).toHaveTextContent("CPI, 12-month rate");
  });

  it("sorts by distance and shows the distance in SD on request", async () => {
    const grid = await renderHeatMap();
    await choose("By distance from average");
    const names = within(grid).getAllByRole("rowheader").map((h) => h.querySelector(".row-name-text")?.textContent).filter(Boolean);
    expect(names[0]).toBe("Core CPI, 12-month rate");
    await choose("Distance in SD");
    expect(within(rowOf(grid, "CPI, 12-month rate")).getAllByRole("gridcell")[0]).toHaveTextContent("+2.0");
  });

  it("opens a measure's history on Enter", async () => {
    const grid = await renderHeatMap();
    const first = within(grid).getAllByRole("rowheader").find((h) => h.getAttribute("tabindex") === "0");
    act(() => first.focus());
    fireEvent.keyDown(grid, { key: "Enter" });
    await settle();
    const dialog = screen.getByRole("dialog", { name: "CPI, 12-month rate: history" });
    expect(within(dialog).getByText(/^CPI, 12-month rate was 3\.6% in October 2026, broadly flat from 3\.5% in September 2026\.$/)).toBeInTheDocument();
  });
});

describe("the heat map on real pipeline output (money and housing)", () => {
  async function renderMoney() {
    render(<HeatMap tab="money_housing" label="Money and housing" />);
    await settle();
    return screen.getByRole("grid", { name: "Money and housing against 2016-19: heat map" });
  }

  it("puts a very large distance in the end step and prints it cleanly", async () => {
    const grid = await renderMoney();
    const gilt = within(rowOf(grid, "2-year gilt yield")).getAllByRole("gridcell")[0];
    expect(gilt).toHaveAttribute("data-step", "3");
    // A gilt yield has no better direction: the faded teal end, dark text
    expect(gilt.style.color).toBe("var(--c-dev-text)");
    expect(gilt.getAttribute("aria-label")).toMatch(/16\.4 SD above the 2016-19 average$/);
    await choose("Distance in SD");
    expect(gilt.querySelector(".heatmap-value")).toHaveTextContent(/^\+16\.4$/);
  });

  it("colours by better or worse where the direction is clear, and teal or grey where it is not", async () => {
    const grid = await renderMoney();
    // A gilt yield has no better direction: teal above its average, the printed value unchanged
    const gilt = within(rowOf(grid, "2-year gilt yield")).getAllByRole("gridcell")[0];
    expect(gilt.style.getPropertyValue("--tile-bg")).toMatch(/var\(--c-dev-high\)/);
    // House prices below their average: grey, not blue or red
    const hpi = within(rowOf(grid, "UK House Price Index")).getAllByRole("gridcell")[0];
    expect(hpi.style.getPropertyValue("--tile-bg")).toMatch(/var\(--c-dev-low\)/);
    expect(hpi.getAttribute("aria-label")).toMatch(/1\.2 SD below the 2016-19 average$/);
    // Housing starts are better higher: 2.0 SD above the average is blue
    const starts = within(rowOf(grid, "Housing starts")).getAllByRole("gridcell")[0];
    expect(starts.style.getPropertyValue("--tile-bg")).toMatch(/var\(--c-dev-better\)/);
    expect(starts.getAttribute("aria-label")).toMatch(/SD above the 2016-19 average$/);
    // The legend keeps the neutral key on this tab
    const legend = screen.getByRole("group", { name: "Heat map legend" });
    expect(legend.querySelector(".deviation-neutral")).toHaveTextContent("Neither better nor worse: above / below");
  });

  it("keeps the other baselines under Advanced options, with Reset to baseline", async () => {
    await renderMoney();
    fireEvent.click(screen.getByRole("button", { name: /^Options:/ }));
    await settle();
    expect(screen.getByText("Advanced options")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Reset to baseline (2016-19)" })).toBeDisabled();
    await choose("2010-19");
    expect(screen.getByRole("button", { name: /^Options:/ })).toHaveTextContent(/Baseline 2010-19/);
    // The card's title follows the window
    expect(screen.getByRole("heading", { level: 3 })).toHaveTextContent(/against 2010-19$/);
    fireEvent.click(await inOptions("button", "Reset to baseline (2016-19)"));
    await settle();
    expect(screen.getByRole("button", { name: /^Options:/ })).not.toHaveTextContent(/Baseline/);
  });

  it("resets shading too, and offers Reset whenever either differs from the default", async () => {
    const grid = await renderMoney();
    const gilt = () => within(grid).getAllByRole("gridcell").find((c) => /^2-year gilt yield/.test(c.getAttribute("aria-label")));
    await choose("Shading off");
    expect(gilt()).not.toHaveAttribute("data-step");
    const reset = await inOptions("button", "Reset to baseline (2016-19)");
    // The baseline is still the default, but shading is off: Reset is live
    expect(reset).toBeEnabled();
    fireEvent.click(reset);
    await settle();
    expect(gilt()).toHaveAttribute("data-step", "3");
    expect(await inOptions("button", "Reset to baseline (2016-19)")).toBeDisabled();
  });

  it("flags a row whose series is not updated on time, from the manifest", async () => {
    const manifest = fixture("manifest.json");
    serveFixtures({
      "manifest.json": {
        ...manifest,
        sources: [...(manifest.sources ?? []).filter((x) => x.id !== "gilt_2y"), { id: "gilt_2y", label: "2-year gilt yield", status: "stale", last_release: "2026-11-02" }],
      },
    });
    const grid = await renderMoney();
    const row = rowOf(grid, "2-year gilt yield");
    // In the row's tooltip, not printed under its name
    expect(within(row).queryByText(/Not updated since/)).toBeNull();
    expect(infoOf(row).getAttribute("aria-label")).toMatch(/Status: Not updated since 2 Nov 2026/);
  });
});

describe("the heat map on real pipeline output (jobs)", () => {
  it("prints a count in the unit its label names, and the full figure for screen readers", async () => {
    serveFixtures({ "heatmap/jobs.json": jobsHeatmap });
    render(<HeatMap tab="jobs" label="Jobs" />);
    await settle();
    const grid = screen.getByRole("grid", { name: "Jobs against 2016-19: heat map" });
    const latest = within(rowOf(grid, "Vacancies \\(thousands\\)")).getAllByRole("gridcell")[0];
    expect(latest.querySelector(".heatmap-value")).toHaveTextContent(/^690$/);
    expect(latest.getAttribute("aria-label")).toMatch(/690,000/);
  });
});

// The prices fixture with real series ids (so the short names apply), CPI
// provisional and a source on each row
function namedPrices() {
  const json = structuredClone(fixture("heatmap/prices.json"));
  const ids = { dmp_price_exp: "dmp_price_expect", hh_infl_exp: "ias_expect" };
  for (const group of json.groups) {
    for (const row of group.rows) {
      row.series = ids[row.series] ?? row.series;
      row.source = { publisher: "ONS", dataset: "MM23", series_id: row.series.toUpperCase() };
      if (row.series === "cpi") row.latest = { ...row.latest, label: "Oct-2026 [p]" };
    }
  }
  return json;
}

async function renderNamed({ registry = [] } = {}) {
  serveFixtures({ "heatmap/prices.json": namedPrices() });
  render(
    <RegistryContext.Provider value={{ registry, updated: "17 Dec 2026", checked: null }}>
      <HeatMap tab="prices" label="Prices" />
    </RegistryContext.Provider>,
  );
  await settle();
  return screen.getByRole("grid", { name: "Prices against 2016-19: heat map" });
}

/** One CSV line's fields (RFC 4180 quoting). */
function csvFields(line) {
  const fields = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (quoted && ch === '"' && line[i + 1] === '"') {
      field += '"';
      i += 1;
    } else if (ch === '"') quoted = !quoted;
    else if (ch === "," && !quoted) {
      fields.push(field);
      field = "";
    } else field += ch;
  }
  return [...fields, field];
}

/** A CSV's data lines (after the "#" lines), each as its fields. */
const csvRows = (text) =>
  text
    .replace(/^\uFEFF/, "")
    .split("\r\n")
    .filter((line) => line && !/^"?#/.test(line))
    .map(csvFields);

describe("the heat map's row names", () => {
  it("shows the short name only, the full label behind the info icon and in screen-reader text", async () => {
    const grid = await renderNamed({ registry: [{ id: "ias_expect", typical_lag: "About 2 months", source: { licence: "OGL-UK-3.0" } }] });
    const row = rowOf(grid, "Household inflation expectations");
    expect(row.querySelector(".row-name-text")).toHaveTextContent(/^Public inflation expectations$/);
    expect(rowOf(grid, "Firms' expected price growth").querySelector(".row-name-text")).toHaveTextContent(/^Firms' price expectations$/);
    // The full label is not printed in the grid
    expect(within(grid).queryByText(/Household inflation expectations/)).toBeNull();
    const info = infoOf(row).getAttribute("aria-label");
    expect(info).toMatch(/^About Household inflation expectations\. Measure: Household inflation expectations\./);
    expect(info).toMatch(/Unit: Per cent/);
    expect(info).toMatch(/Source: ONS, MM23 IAS_EXPECT/);
    expect(info).toMatch(/Typical lag: About 2 months/);
    expect(info).toMatch(/Last 12 months: From /);
    expect(info).toMatch(/Dates: Data through .* · Updated 17 Dec 2026/);
    // No definition line, no visible notes
    expect(grid.querySelector(".heatmap-measure-def, .heatmap-flag")).toBeNull();
  });

  it("marks a provisional row with a P badge, not words in its latest tile", async () => {
    const grid = await renderNamed();
    const cpi = rowOf(grid, "CPI, 12-month rate");
    expect(cpi.querySelector(".row-badge")).toHaveTextContent("P");
    expect(rowOf(grid, "Core CPI").querySelector(".row-badge")).toBeNull();
    const latest = within(cpi).getAllByRole("gridcell")[0];
    expect(latest.querySelector(".heatmap-when")).toHaveTextContent(/^Oct 26\+2\.0 SD$/);
    expect(latest).not.toHaveTextContent(/provisional/i);
    expect(infoOf(cpi).getAttribute("aria-label")).toMatch(/Status: Provisional: may be revised/);
    expect(within(screen.getByRole("group", { name: "Heat map legend" })).getByText("Provisional")).toBeInTheDocument();
  });

  it("names a value's period as short as its column", () => {
    expect(shortWhen({ period: "2026-09", label: "Sep-2026 [p]" }, {})).toBe("Sep 26");
    expect(shortWhen({ period: "2026-Q3" }, {})).toBe("Q3 26");
    // A 3-month window keyed by its middle month sits under its last
    expect(shortWhen({ period: "2026-09" }, { period_convention: "middle_month_of_rolling_quarter" })).toBe("Oct 26");
    expect(isProvisional({ latest: { label: "Sep-2026 [p]" } })).toBe(true);
    expect(isProvisional({ latest: { label: "2026 SEP" }, flags: [] })).toBe(false);
  });
});

describe("the heat map's download", () => {
  it("has the download menu in its header, and a CSV of exactly the rows shown, in their order", async () => {
    const grid = await renderNamed({ registry: ["cpi", "core_cpi", "dmp_price_expect", "ias_expect"].map((id) => ({ id, source: { licence: "OGL-UK-3.0" } })) });
    await choose("By distance from average");
    const button = screen.getByRole("button", { name: "Download Prices against 2016-19" });
    expect(button.closest(".chart-header")).not.toBeNull();
    fireEvent.click(button);
    await settle();
    expect(screen.getByRole("button", { name: /^CSV/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^PNG/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^SVG/ })).toBeInTheDocument();
    downloadFile.mockClear();
    fireEvent.click(screen.getByRole("button", { name: /^CSV/ }));
    await settle();
    expect(downloadFile).toHaveBeenCalledTimes(1);
    const [text, name] = downloadFile.mock.calls[0];
    expect(name).toMatch(/\.csv$/);
    expect(text).toMatch(/# Prices against 2016-19/);
    expect(name).toBe("prices-against-2016-19.csv");
    expect(text).toMatch(/Source: ONS; via PolicyEngine UK economy tracker/);
    expect(text).toMatch(/# Licence: Open Government Licence v3\.0 \(OGL-UK-3\.0\)/);
    const [fields, ...rows] = csvRows(text);
    expect(fields.slice(0, 11)).toEqual(["Group", "Measure", "Full label", "Unit", "Better when", "Source", "Latest period", "Latest value", "Latest SD from average", "2016-19 average", "2016-19 SD"]);
    expect(fields).toContain("2026-10");
    expect(fields).toContain("2026-10 SD from average");
    // The grid's order (by distance) and its short names
    const shown = within(grid)
      .getAllByRole("rowheader")
      .map((h) => h.querySelector(".row-name-text")?.textContent)
      .filter(Boolean);
    expect(rows.map((r) => r[1])).toEqual(shown);
    // Each row's numbers, as the grid shows them: CPI's latest 3.6% at 2.0 SD, its average 1.9%
    const col = (name) => fields.indexOf(name);
    const cpi = rows.find((r) => r[2] === "CPI, 12-month rate");
    const cpiRow = rowOf(grid, "CPI, 12-month rate");
    const cells = within(cpiRow).getAllByRole("gridcell");
    expect(cells[0].querySelector(".heatmap-value")).toHaveTextContent("3.6%");
    expect(cpi[col("Latest value")]).toBe("3.6");
    expect(cpi[col("Latest SD from average")]).toBe("1.97");
    expect(cells[1]).toHaveTextContent("1.9%");
    expect(cpi[col("2016-19 average")]).toBe("1.91");
    expect(cpi[col("Unit")]).toBe("Per cent");
    expect(cpi[col("Better when")]).toBe("Lower");
    expect(cpi[col("Source")]).toBe("ONS, MM23 CPI");
    expect(cpi[col("Notes")]).toBe("Provisional");
    // Every month column's value matches its tile
    const months = fields.filter((f) => /^\d{4}-\d{2}$/.test(f));
    months.forEach((month, i) => {
      const tile = cells[2 + i].querySelector(".heatmap-value").textContent;
      const value = cpi[col(month)];
      expect(tile).toBe(value === "" ? "—" : `${Number(value).toFixed(1)}%`);
    });
    // A row with no baseline: values, but no average and no distances
    const ias = rows.find((r) => r[1] === "Public inflation expectations");
    expect(ias[col("2016-19 average")]).toBe("");
    expect(ias[col("Latest SD from average")]).toBe("");
  });

  it("leaves a folded group out of the CSV and says so", async () => {
    await renderNamed();
    fireEvent.click(screen.getByRole("button", { name: /^Expectations/ }));
    await settle();
    fireEvent.click(screen.getByRole("button", { name: "Download Prices against 2016-19" }));
    await settle();
    downloadFile.mockClear();
    fireEvent.click(screen.getByRole("button", { name: /^CSV/ }));
    await settle();
    const [text] = downloadFile.mock.calls[0];
    expect(csvRows(text).slice(1).map((r) => r[0])).toEqual(["Headline", "Headline"]);
    expect(text).toMatch(/# Folded away, so left out: Expectations\./);
  });
});

describe("the groups under More detail", () => {
  const g = (id, label, n, folded) => ({ id, label, folded, rows: Array.from({ length: n }, (_, i) => ({ series: `${id}${i}` })) });

  it("are those the file folds, else all after the first few of a long file", () => {
    const marked = [g("a", "A", 2), g("b", "B detail", 2, true)];
    expect([...extraGroups(marked, { rows: 30, groups: 3 })]).toEqual(["b"]);
    expect([...extraGroups(marked, null)]).toEqual([]);
    const plain = [g("a", "A", 20), g("b", "B", 20), g("c", "C", 2)];
    expect([...extraGroups(plain, { rows: 30, groups: 2 })]).toEqual(["c"]);
    expect([...extraGroups(plain, { rows: 50, groups: 2 })]).toEqual([]);
  });

  it('drop "detail" from a name unless a headline group has the rest of it', () => {
    const groups = [g("earnings", "Earnings", 1), g("earnings_detail", "Earnings detail", 1, true), g("income_detail", "Income detail", 1, true)];
    const extra = extraGroups(groups, { rows: 30, groups: 3 });
    expect(groups.map((x) => groupName(x, groups, extra))).toEqual(["Earnings", "Earnings detail", "Income"]);
  });
});

describe("shownColumns", () => {
  it("drops months at the end that no row has reached, then keeps the last 12", () => {
    const columns = Array.from({ length: 14 }, (_, i) => `2025-${String(i + 1).padStart(2, "0")}`.replace("2025-13", "2026-01").replace("2025-14", "2026-02"));
    const row = (upTo) => ({ period_convention: "point", cells: columns.slice(0, upTo).map((period) => ({ period, value: 1 })) });
    const data = { columns, groups: [{ rows: [row(12), row(11)] }] };
    const shown = shownColumns(data);
    expect(shown.at(-1)).toBe("2025-12");
    expect(shown).toHaveLength(12);
    expect(shownColumns({ columns, groups: [{ rows: [row(14)] }] }).at(-1)).toBe("2026-02");
  });
});

describe("Overview rows from tabs that end in different months", () => {
  const month = (i) => `${2025 + Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, "0")}`;
  const span = (from, to) => Array.from({ length: to - from + 1 }, (_, k) => month(from + k));
  // A tab whose grid is 12 months to `end`, with `earlier` more months in its cells, and a row with values to `through`
  const file = (series, end, through, earlier) => ({
    columns: span(end - 11, end),
    groups: [
      {
        id: "g",
        label: "G",
        rows: [
          {
            series,
            label: series,
            period_convention: "point",
            latest: { period: month(through), column: month(through), value: through },
            cells: span(end - 11 - earlier, end).map((period, k) => ({ period, value: end - 11 - earlier + k <= through ? k + 1 : null })),
          },
        ],
      },
    ],
  });
  // Prices ends in December 2026 on an early survey, but its picked row and Jobs reach November
  const overview = (earlier) => pickRows({ "heatmap/prices.json": file("cpi", 23, 22, earlier), "heatmap/jobs.json": file("unemp", 22, 22, earlier) }, { prices: ["cpi"], jobs: ["unemp"] }, []);
  const empty = (data) => shownColumns(data).filter((col) => data.groups.some((g) => g.rows.some((r) => r.cells.find((c) => c.period === col)?.value == null)));

  it("show 12 months, each with its value", () => {
    const data = overview(6);
    expect(shownColumns(data)).toEqual(span(11, 22));
    expect(empty(data)).toEqual([]);
  });

  it("start a month later, not on an empty month, with files that hold only their own 12", () => {
    const data = overview(0);
    expect(shownColumns(data)).toEqual(span(12, 22));
    expect(empty(data)).toEqual([]);
  });

  it("leave a single tab's months as they were", () => {
    for (const earlier of [0, 6]) expect(shownColumns(file("cpi", 23, 23, earlier))).toEqual(span(12, 23));
  });
});

it("prints a 12-month change in a rate signed and in points, with its tag, in the grid, popup and CSV", async () => {
  render(
    <RegistryContext.Provider value={{ registry: [{ id: "bank_rate", unit: "percent", transform: "change_12m" }] }}>
      <HeatMap tab="money_housing" label="Money and housing" />
    </RegistryContext.Provider>,
  );
  await settle();
  const row = rowOf(screen.getByRole("grid"), "Bank Rate");
  const [latest, average] = within(row).getAllByRole("gridcell");
  expect(latest).toHaveTextContent("0.00 pts");
  expect(latest).not.toHaveTextContent("%");
  expect(average).toHaveTextContent("+0.06");
  expect(average).toHaveAccessibleName(/\+0\.06 pts/);
  expect(within(row).getByRole("rowheader")).toHaveTextContent("Bank Rate12-month change");
  expect(infoOf(row)).toHaveAccessibleName(/12-month change.*Percentage points/);
  const file = readHeatmap(fixture("heatmap/money_housing.json"));
  const csv = heatmapCsv({ title: "t", rows: [{ row: file.groups[0].rows[0], group: file.groups[0] }], columns: file.columns, baseline: file.baseline });
  expect(csv).toContain('"Bank Rate, 12-month change"');
  expect(csv).toContain("Percentage points");
});
