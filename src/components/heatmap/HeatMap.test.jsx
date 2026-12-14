import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import HeatMap, { heatmapHeadline, orderRows, rowFlags, rowHasBaseline, shownColumns } from "./HeatMap";
import { readHeatmap } from "../../utils/dataContract";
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
  return screen.getByRole("grid", { name: "Prices: heat map" });
}

// Choose an option in the card's Options popover
async function choose(name) {
  if (!screen.queryByRole("radio", { name })) fireEvent.click(screen.getByRole("button", { name: /^Options:/ }));
  await settle();
  fireEvent.click(screen.getByRole("radio", { name }));
  await settle();
}

const rowOf = (grid, name) => within(grid).getByRole("rowheader", { name: new RegExp(`^${name}`) }).closest("tr");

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
    expect(latest.style.background).toBe("var(--c-dev-above-2)");
    expect(latest.style.color).toBe("var(--c-dev-text)");
    expect(latest).toHaveAttribute("aria-label", "CPI, 12-month rate, October 2026: 3.6%, 2.0 SD above the 2016-19 average");
  });

  it("leaves a row without a baseline unshaded, with its note", async () => {
    const grid = await renderHeatMap();
    const row = rowOf(grid, "Household inflation expectations");
    expect(within(row).getByText("No pre-2020 baseline")).toBeInTheDocument();
    for (const cell of within(row).getAllByRole("gridcell")) expect(cell).not.toHaveAttribute("data-step");
    expect(within(grid).getByText("Short baseline: 2017-19")).toBeInTheDocument();
  });

  it("prints a dash in a month with no value", async () => {
    const grid = await renderHeatMap();
    const core = rowOf(grid, "Core CPI, 12-month rate");
    const empty = within(core).getByRole("gridcell", { name: /February 2026: no value published/ });
    expect(empty).toHaveTextContent("—");
    expect(empty).not.toHaveAttribute("data-step");
  });

  it("shows the legend with seven steps and says neither colour is good or bad", async () => {
    await renderHeatMap();
    for (const label of ["3 SD or more below", "Within 0.5 SD", "3 SD or more above"]) expect(screen.getByText(label)).toBeInTheDocument();
    expect(screen.getByText("Below the 2016-19 average")).toBeInTheDocument();
    expect(screen.getByText("Above the 2016-19 average")).toBeInTheDocument();
    expect(screen.getAllByText(/Teal is below the average and grey-purple above it\. Neither colour means good or bad\./).length).toBeGreaterThan(0);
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
    expect(document.activeElement).toHaveAttribute("aria-label", expect.stringMatching(/^Core CPI, 12-month rate, October 2026: 3\.1%/));
    expect(document.activeElement).toHaveAttribute("tabindex", "0");
    fireEvent.keyDown(grid, { key: "Home", ctrlKey: true });
    await settle();
    expect(document.activeElement).toHaveTextContent("CPI, 12-month rate");
  });

  it("sorts by distance and shows the distance in SD on request", async () => {
    const grid = await renderHeatMap();
    await choose("By distance from average");
    const names = within(grid).getAllByRole("rowheader").map((h) => h.querySelector(".heatmap-measure-label")?.textContent).filter(Boolean);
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
    return screen.getByRole("grid", { name: "Money and housing: heat map" });
  }

  it("puts a very large distance in the end step and prints it cleanly", async () => {
    const grid = await renderMoney();
    const gilt = within(rowOf(grid, "2-year gilt yield")).getAllByRole("gridcell")[0];
    expect(gilt).toHaveAttribute("data-step", "3");
    expect(gilt.style.color).toBe("var(--c-dev-text-strong)");
    expect(gilt.getAttribute("aria-label")).toMatch(/16\.4 SD above the 2016-19 average$/);
    await choose("Distance in SD");
    expect(gilt.querySelector(".heatmap-value")).toHaveTextContent(/^\+16\.4$/);
  });

  it("keeps the other baselines under Advanced options, with Reset to baseline", async () => {
    await renderMoney();
    fireEvent.click(screen.getByRole("button", { name: /^Options:/ }));
    await settle();
    expect(screen.getByText("Advanced options")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Reset to baseline (2016-19)" })).toBeDisabled();
    fireEvent.click(screen.getByRole("radio", { name: "2010-19" }));
    await settle();
    expect(screen.getByRole("button", { name: /^Options:/ })).toHaveTextContent(/Baseline 2010-19/);
    fireEvent.click(screen.getByRole("button", { name: "Reset to baseline (2016-19)" }));
    await settle();
    expect(screen.getByRole("button", { name: /^Options:/ })).not.toHaveTextContent(/Baseline/);
  });

  it("resets shading too, and offers Reset whenever either differs from the default", async () => {
    const grid = await renderMoney();
    const gilt = () => within(grid).getAllByRole("gridcell").find((c) => /^2-year gilt yield/.test(c.getAttribute("aria-label")));
    await choose("Off");
    expect(gilt()).not.toHaveAttribute("data-step");
    const reset = await screen.findByRole("button", { name: "Reset to baseline (2016-19)" });
    // The baseline is still the default, but shading is off: Reset is live
    expect(reset).toBeEnabled();
    fireEvent.click(reset);
    await settle();
    expect(gilt()).toHaveAttribute("data-step", "3");
    // (the popover may close as the button, now disabled, drops focus)
    if (!screen.queryByRole("button", { name: "Reset to baseline (2016-19)" })) {
      fireEvent.click(screen.getByRole("button", { name: /^Options:/ }));
      await settle();
    }
    expect(await screen.findByRole("button", { name: "Reset to baseline (2016-19)" })).toBeDisabled();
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
    expect(within(rowOf(grid, "2-year gilt yield")).getByText("Not updated since 2 Nov 2026")).toBeInTheDocument();
  });
});

describe("the heat map on real pipeline output (jobs)", () => {
  it("prints a count in the unit its label names, and the full figure for screen readers", async () => {
    serveFixtures({ "heatmap/jobs.json": jobsHeatmap });
    render(<HeatMap tab="jobs" label="Jobs" />);
    await settle();
    const grid = screen.getByRole("grid", { name: "Jobs: heat map" });
    const latest = within(rowOf(grid, "Vacancies \\(thousands\\)")).getAllByRole("gridcell")[0];
    expect(latest.querySelector(".heatmap-value")).toHaveTextContent(/^690$/);
    expect(latest.getAttribute("aria-label")).toMatch(/690,000/);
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
