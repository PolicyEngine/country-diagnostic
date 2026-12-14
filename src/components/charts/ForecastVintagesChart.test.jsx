import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import ForecastVintagesChart, { CHOSEN_DASH, EARLIER_DASH, clippedPoints, outturnSubtitle, vintagesAxis } from "./ForecastVintagesChart";
import { fixture, serveFixtures, stopServing } from "../../test/fixtureFetch";

const card = { id: "prices-vintages-cpi", title: "Forecast vintages: CPI inflation", variable: "cpi", measure: "CPI inflation", line: "Each OBR forecast against the outturn." };

const settle = async () => {
  for (let i = 0; i < 3; i += 1) await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
};

async function renderChart(overrides) {
  serveFixtures(overrides);
  render(<ForecastVintagesChart card={card} />);
  await settle();
}

async function choose(name) {
  if (!screen.queryByRole("radio", { name })) fireEvent.click(screen.getByRole("button", { name: /^Options:/ }));
  await settle();
  fireEvent.click(screen.getByRole("radio", { name }));
  await settle();
}

afterEach(() => {
  cleanup();
  stopServing();
});

describe("the forecast vintages chart", () => {
  beforeEach(() => serveFixtures());

  it("states the forecast differences as a fact and names the outturn it uses", async () => {
    await renderChart();
    expect(screen.getByRole("heading", { level: 3, name: card.title })).toBeInTheDocument();
    expect(screen.getByText(/^Across the \d+ OBR forecasts since June 2010, the forecast for CPI inflation/)).toBeInTheDocument();
    expect(screen.getByText(outturnSubtitle(fixture("vintages/cpi.json"), "CPI inflation"))).toBeInTheDocument();
  });

  it("lists each forecast as a table row, newest first, with the outturn above", async () => {
    await renderChart();
    fireEvent.click(screen.getByRole("radio", { name: /table/i }));
    await settle();
    const table = screen.getByRole("table");
    const heads = within(table).getAllByRole("rowheader").map((h) => h.textContent);
    expect(heads[0]).toBe("Outturn");
    expect(heads[1]).toBe("October 2026");
    expect(heads.at(-1)).toBe("June 2010");
    expect(heads).not.toContain("March 2008");
  });

  it("shows the last 10 or every forecast, Treasury ones included", async () => {
    await renderChart();
    fireEvent.click(screen.getByRole("radio", { name: /table/i }));
    await settle();
    await choose("Last 10");
    expect(within(screen.getByRole("table")).getAllByRole("rowheader")).toHaveLength(11);
    await choose("All");
    expect(within(screen.getByRole("table")).getAllByRole("rowheader").map((h) => h.textContent)).toContain("March 2008");
  });

  it("highlights the forecast chosen on the slider", async () => {
    await renderChart();
    const slider = screen.getByRole("slider", { name: "Highlight a forecast" });
    expect(slider).toHaveAttribute("aria-valuetext", "October 2026 forecast");
    fireEvent.change(slider, { target: { value: "0" } });
    await settle();
    expect(slider).toHaveAttribute("aria-valuetext", "June 2010 forecast");
    fireEvent.click(screen.getByRole("radio", { name: /table/i }));
    await settle();
    expect(screen.getByRole("rowheader", { name: "June 2010" }).closest("tr")).toHaveClass("is-selected");
  });

  it("gives the plot a text equivalent and the chosen forecast its own dash", async () => {
    await renderChart();
    const plot = screen.getByRole("img", { name: new RegExp(`^${card.title}\\. Across the`) });
    expect(plot).toBeInTheDocument();
    fireEvent.change(screen.getByRole("slider", { name: "Highlight a forecast" }), { target: { value: "0" } });
    await settle();
    // The legend keys: latest solid, chosen dash-dot, earlier short dashes
    expect(CHOSEN_DASH).not.toBe(EARLIER_DASH);
    expect(screen.getByText("June 2010 forecast")).toBeInTheDocument();
    expect(document.querySelector(`.chart-legend [stroke-dasharray="${CHOSEN_DASH}"]`)).not.toBeNull();
  });

  it("waits quietly for an unpublished file", async () => {
    cleanup();
    await renderChart({ "vintages/cpi.json": null });
    expect(screen.getByText("Coming soon")).toBeInTheDocument();
    expect(screen.getByText(/This chart appears once its data is published\./)).toBeInTheDocument();
  });
});

describe("the outturn subtitle", () => {
  it("is each file's own note, with a neutral line when a file has none", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    for (const variable of ["gdp", "cpi", "unemployment", "psnb"]) {
      const json = JSON.parse(readFileSync(resolve(__dirname, `../../../public/data/vintages/${variable}.json`), "utf8"));
      expect(outturnSubtitle(json, variable)).toBe(json.outturn_note);
    }
    expect(outturnSubtitle({ variable: "psnb" }, "borrowing")).toMatch(/^Outturn is the latest ONS estimate of borrowing/);
  });
});

describe("the pandemic years on the scale", () => {
  const rows = [
    { period: "2018", outturn: 1.4, a: 1.5 },
    { period: "2019", outturn: 1.6, a: 1.4 },
    { period: "2020", outturn: -10.3, a: 1.2 },
    { period: "2021", outturn: 8.6, a: 1.6 },
    { period: "2022", outturn: 4.8, a: 3.1 },
  ];

  it("clips 2020 and 2021 when they would flatten the other years, and marks where lines run off", () => {
    const scale = vintagesAxis(rows, ["outturn", "a"], false);
    expect(scale.clips).toBe(true);
    expect(scale.trimmed.domain[0]).toBeGreaterThan(-10.3);
    const marks = clippedPoints(rows, ["outturn", "a"], scale.trimmed.domain);
    expect(marks.map((m) => `${m.period} ${m.dir}`)).toEqual(["2020 down", "2021 up"]);
    expect(marks[0].outturn).toBe(-10.3);
  });

  it("leaves a scale alone when the pandemic years sit inside it", () => {
    const calm = rows.map((r) => ({ ...r, outturn: r.period === "2020" ? 0.9 : r.period === "2021" ? 2.6 : r.outturn }));
    expect(vintagesAxis(calm, ["outturn", "a"], false).clips).toBe(false);
  });

  it("offers the full scale on the GDP chart and says the extremes are left out", async () => {
    serveFixtures();
    render(<ForecastVintagesChart card={{ ...card, id: "growth-vintages-gdp", title: "Forecast vintages: real GDP growth", variable: "gdp", measure: "GDP growth" }} />);
    await settle();
    const toggle = screen.getByRole("button", { name: "Show 2020-21 in full" });
    expect(screen.getByText(/The scale leaves out the extremes of 2020 and 2021/)).toBeInTheDocument();
    fireEvent.click(toggle);
    await settle();
    expect(toggle).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByText(/The scale leaves out the extremes/)).toBeNull();
  });
});
