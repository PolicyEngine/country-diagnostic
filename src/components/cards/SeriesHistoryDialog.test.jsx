import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import SeriesHistoryDialog, { DEFAULT_RANGE, givenBaseline, pointsInRange, shownValues } from "./SeriesHistoryDialog";
import { exactDecimals, historyAxis, historyTicks } from "./SeriesHistoryDialogChart";
import { readSeries } from "../../utils/dataContract";
import { tileTone } from "../../utils/deviation";
import { windowBaseline, zChipText, zOf } from "../dials/dialScale";
import { fixture, serveFixtures, stopServing } from "../../test/fixtureFetch";

const settle = async () => {
  for (let i = 0; i < 4; i += 1) await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
};

// The chip the fixture's latest CPI value should get, from the fixture itself
const cpi = readSeries(fixture("series/cpi.json"));
const cpiBase = windowBaseline(cpi.observations, undefined, { minCount: 24 });
const cpiZ = zOf(cpi.observations.at(-1).value, cpiBase);

/** A button that opens the dialog, and returns focus to it when it closes. */
function Opener({ seriesId = "cpi", title = "CPI, 12-month rate" }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Open history
      </button>
      {open && <SeriesHistoryDialog seriesId={seriesId} title={title} onClose={() => setOpen(false)} />}
    </>
  );
}

async function openDialog(props) {
  render(<Opener {...props} />);
  const opener = screen.getByRole("button", { name: "Open history" });
  act(() => opener.focus());
  fireEvent.click(opener);
  await settle();
  return { opener, dialog: screen.getByRole("dialog", { name: `${props?.title ?? "CPI, 12-month rate"}: history` }) };
}

beforeEach(() => serveFixtures());
afterEach(() => {
  cleanup();
  stopServing();
});

describe("the history dialog", () => {
  it("has one title, the headline once and the distance chip in the tile colours", async () => {
    const { dialog } = await openDialog();
    const title = dialog.querySelector(".history-dialog-title");
    expect(title.querySelector(".history-dialog-name")).toHaveTextContent(/^CPI, 12-month rate$/);
    expect(title.querySelector(".history-dialog-kicker")).toHaveTextContent("History");
    expect(within(dialog).getAllByRole("heading")).toHaveLength(1);
    expect(within(dialog).getAllByText(/^CPI, 12-month rate was 3\.6% in October 2026, broadly flat from 3\.5% in September 2026\.$/)).toHaveLength(1);
    // No claim about shading in the description
    expect(dialog).not.toHaveTextContent("with the 2016-19 baseline years shaded");
    const chip = dialog.querySelector(".history-dialog-chip");
    expect(chip).toHaveTextContent(zChipText(cpiZ, { signed: true }));
    expect(chip.textContent).toMatch(/^[+−]\d\.\d SD (above|below) 2016-19 avg$/);
    expect(chip.style.background).toBe(tileTone(cpiZ).backgroundVar);
    expect(chip.style.color).toBe(tileTone(cpiZ).textVar);
    // No logo on the page
    expect(dialog.querySelector(".chart-logo, img[alt='PolicyEngine']")).toBeNull();
  });

  it("opens on Since 2010, with the 2016-19 years shaded and the average, band and target drawn", async () => {
    const { dialog } = await openDialog();
    expect(DEFAULT_RANGE).toBe("2010");
    expect(within(dialog).getByRole("radio", { name: "Since 2010" })).toHaveAttribute("aria-checked", "true");
    expect(dialog.querySelector(".history-baseline-years")).not.toBeNull();
    expect(dialog).toHaveTextContent("2016-19 baseline");
    expect(dialog.querySelector(".history-sd-band")).not.toBeNull();
    expect(dialog.querySelector(".history-average")).not.toBeNull();
    // CPI's 2% target, from the dial for this series
    expect(dialog.querySelector(".history-target")).not.toBeNull();
    const legend = within(dialog).getByRole("group", { name: "CPI, 12-month rate: legend" });
    expect(within(legend).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["Outturn", "2016-19 average", "±1 SD band", "2% target"]);
  });

  it("draws the line in straight segments with a labelled dot on the latest value", async () => {
    const { dialog } = await openDialog();
    const line = dialog.querySelector(".history-line .recharts-line-curve");
    expect(line).not.toBeNull();
    // Linear: only straight segments (M and L), no curves (C)
    expect(line.getAttribute("d")).toMatch(/^M[\d.,\s-]+(L[\d.,\s-]+)+$/);
    expect(dialog.querySelector(".history-latest")).not.toBeNull();
    expect(dialog.querySelector(".history-latest-label")).toHaveTextContent("3.6% Oct 2026");
    // The y unit in the ticks
    expect([...dialog.querySelectorAll(".recharts-yAxis .recharts-cartesian-axis-tick-value")].every((t) => /%$/.test(t.textContent))).toBe(true);
  });

  it("puts the range on one row with chart/table and Download, and switches to a table", async () => {
    const { dialog } = await openDialog();
    const controls = dialog.querySelector(".history-dialog-controls");
    expect(within(controls).getAllByRole("radio").map((r) => r.textContent)).toEqual(["1y", "5y", "10y", "Since 2010", "All", "", ""]);
    expect(within(controls).getByRole("button", { name: "Download CPI, 12-month rate: history" })).toBeInTheDocument();
    fireEvent.click(within(controls).getByRole("radio", { name: "1 year" }));
    await settle();
    fireEvent.click(within(controls).getByRole("radio", { name: "Show as table" }));
    await settle();
    const table = within(dialog).getByRole("table");
    // 12 months, newest first
    expect(within(table).getAllByRole("row")).toHaveLength(13);
    expect(within(table).getAllByRole("row")[1]).toHaveTextContent("October 2026");
  });

  it("keeps About this chart in its footer, with the dates", async () => {
    const { dialog } = await openDialog();
    const footer = dialog.querySelector(".history-dialog-footer");
    const about = within(footer).getByRole("button", { name: /About this chart/ });
    fireEvent.click(about);
    await settle();
    expect(footer).toHaveTextContent("Data through October 2026");
  });

  it("closes on Escape and returns focus to where it was opened", async () => {
    const { opener, dialog } = await openDialog();
    fireEvent.keyDown(dialog, { key: "Escape" });
    await settle();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(opener);
  });

  it("closes on its close button", async () => {
    const { opener, dialog } = await openDialog();
    fireEvent.click(within(dialog).getByRole("button", { name: "Close" }));
    await settle();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(opener);
  });

  it("closes on a click on the backdrop", async () => {
    await openDialog();
    const overlay = document.querySelector("[data-slot='dialog-overlay']");
    expect(overlay).not.toBeNull();
    fireEvent.pointerDown(overlay);
    fireEvent.mouseDown(overlay);
    fireEvent.pointerUp(overlay);
    fireEvent.click(overlay);
    await settle();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("keeps focus inside while open", async () => {
    const { dialog } = await openDialog();
    expect(dialog.contains(document.activeElement)).toBe(true);
  });
});

describe("the history dialog's helpers", () => {
  it("keeps the range's points, counted back from the latest", () => {
    const points = cpi.observations;
    expect(pointsInRange(points, "1y")).toHaveLength(12);
    expect(pointsInRange(points, "2010")[0].period).toBe(points[0].period >= "2010-01" ? points[0].period : "2010-01");
    expect(pointsInRange(points, "all")).toHaveLength(points.length);
  });

  it("takes a heat-map row's or a dial's baseline, with the SD floor", () => {
    expect(givenBaseline({ mean: 2, sd: 0.5 })).toEqual({ mean: 2, sd: 0.5, low: 1.5, high: 2.5 });
    expect(givenBaseline({ mean: 2, sd: 0.1, sd_floor: 0.25 })).toEqual({ mean: 2, sd: 0.25, low: 1.75, high: 2.25 });
    expect(givenBaseline({ mean: 2, sd: 0 })).toBeNull();
    expect(givenBaseline(null)).toBeNull();
  });

  it("plots the heat map's transformed values for a transformed series", () => {
    const series = { transform: "pct_change_12m", unit: "gbp", transformed_unit: "percent", observations: [{ period: "2025-01", value: 1 }], transformed: [{ period: "2025-01", value: 2.5 }] };
    expect(shownValues(series)).toEqual({ points: [{ period: "2025-01", value: 2.5 }], unit: "percent", transformed: true, offset: null });
    expect(shownValues({ ...series, transform: "level" }).unit).toBe("gbp");
  });

  it("fits the y axis to the data, not from zero", () => {
    const { domain } = historyAxis([3.9, 4.2, 5.1, 7.8]);
    expect(domain[0]).toBeGreaterThan(0);
    expect(domain[0]).toBeLessThanOrEqual(3.9);
    expect(domain[1]).toBeGreaterThanOrEqual(7.8);
    expect(historyAxis([3.9, 4.2, 5.1, 7.8])).toEqual({ domain: [3.5, 8], ticks: [4, 5, 6, 7, 8] });
    // Never a tick at 2.5 printed as "3%"
    expect(exactDecimals([0, 2.5, 5])).toBe(1);
    expect(exactDecimals([0, 5, 10])).toBe(0);
  });

  it("ticks months on a short range and Januaries on a long one", () => {
    const jan2025 = 2025 * 12;
    const short = historyTicks(jan2025, jan2025 + 11, 700);
    expect(short.years).toBe(false);
    const long = historyTicks(2010 * 12, 2026 * 12 + 9, 700);
    expect(long.years).toBe(true);
    expect(long.ticks.every((t) => t % 12 === 0)).toBe(true);
  });
});
