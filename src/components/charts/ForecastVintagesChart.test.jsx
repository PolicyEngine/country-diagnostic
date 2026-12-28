import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cloneElement } from "react";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import ForecastVintagesChart, { CHOSEN_DASH, EARLIER_DASH, clipLabel, clipNote, clippedPoints, layoutClipLabels, levelAxis, outturnSubtitle, shortFiscal, vintagesAxis, yearTicks } from "./ForecastVintagesChart";
import { ReleasesProvider } from "../../utils/releases";
import { readVintages } from "../../utils/dataContract";
import { vintageRows, vintagesInRange } from "../../utils/vintages";
import { fixture, serveFixtures, stopServing } from "../../test/fixtureFetch";
import { levelHeadline } from "../../utils/vintages";

// jsdom measures nothing: draw the chart at a fixed size so its SVG renders
vi.mock("recharts", async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, ResponsiveContainer: ({ children }) => cloneElement(children, { width: 800, height: 400 }) };
});

const card = { id: "prices-vintages-cpi", title: "Forecast vintages: CPI inflation", variable: "cpi", measure: "CPI inflation", line: "Each OBR forecast against the outturn." };

const settle = async () => {
  for (let i = 0; i < 3; i += 1) await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
};

async function renderChart(overrides) {
  serveFixtures(overrides);
  render(<ForecastVintagesChart card={card} />);
  await settle();
}

const publicFile = (name) => JSON.parse(readFileSync(resolve(__dirname, `../../../public/data/uk/${name}`), "utf8"));

async function openAbout() {
  fireEvent.click(screen.getByRole("button", { name: /About this chart/ }));
  await settle();
}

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

afterEach(() => {
  cleanup();
  stopServing();
});

describe("the forecast vintages chart", () => {
  beforeEach(() => serveFixtures());

  it("heads the card with one short sentence and keeps the outturn note in About this chart", async () => {
    await renderChart();
    expect(screen.getByRole("heading", { level: 3, name: card.title })).toBeInTheDocument();
    expect(screen.getByText(/^OBR forecasts of next year's CPI inflation have been off by \d\.\d points on average since 2010\.$/)).toBeInTheDocument();
    const note = outturnSubtitle(fixture("vintages/cpi.json"), "CPI inflation");
    // Not under the headline
    expect(screen.queryByText(note)).toBeNull();
    await openAbout();
    expect(screen.getByText((_, el) => el?.classList?.contains("info-source-note") && el.textContent.includes(note))).toBeInTheDocument();
    expect(screen.getByText(/^The headline is the average size of the gap between each of the \d+ OBR forecasts since June 2010 for the next calendar year and the latest estimate for that year, leaving out 2020 and 2021\.$/)).toBeInTheDocument();
    expect(screen.getByText("Lines start from today's estimate of the year before each forecast.")).toBeInTheDocument();
  });

  it("puts the legend in one box under the chart", async () => {
    await renderChart();
    const boxes = document.querySelectorAll(".chart-legend .legend-box");
    expect(boxes).toHaveLength(1);
    for (const label of ["Outturn", "Latest forecast, October 2026", "Earlier forecasts"]) expect(within(boxes[0]).getByText(label)).toBeInTheDocument();
    expect(document.querySelector(".chart-logo")).toBeNull();
  });

  it("names the next OBR forecast's status among the sources", async () => {
    serveFixtures();
    render(
      <ReleasesProvider value={{ notes: [{ publisher: "Office for Budget Responsibility", label: "OBR forecast", note: "No date for the next OBR forecast had been announced." }] }}>
        <ForecastVintagesChart card={card} />
      </ReleasesProvider>,
    );
    await settle();
    await openAbout();
    expect(screen.getByText(/No date for the next OBR forecast had been announced\./)).toBeInTheDocument();
  });

  it("adds the year so far as a hollow point, from the monthly series", async () => {
    // A small unemployment file whose outturn ends in 2025; the fixture's monthly series runs into 2026
    const unemployment = {
      variable: "unemployment",
      unit: "percent",
      period_type: "calendar_year",
      outturn: ["2022", "2023", "2024", "2025"].map((period, i) => ({ period, value: [3.8, 4.0, 4.3, 4.8][i] })),
      vintages: [
        { id: "2024-10", label: "October 2024", publisher: "OBR", values: [{ period: "2024", value: 4.2 }, { period: "2025", value: 4.3 }, { period: "2026", value: 4.1 }] },
        { id: "2025-11", label: "November 2025", publisher: "OBR", base: { period: "2024", value: 4.3 }, values: [{ period: "2025", value: 4.9 }, { period: "2026", value: 5.0 }, { period: "2027", value: 4.8 }] },
      ],
    };
    serveFixtures({ "vintages/unemployment.json": unemployment });
    render(<ForecastVintagesChart card={{ ...card, id: "jobs-vintages", title: "Forecast vintages: unemployment rate", variable: "unemployment", measure: "the unemployment rate" }} />);
    await settle();
    expect(screen.getByText(/^OBR forecasts of next year's unemployment have been off by \d\.\d points on average since 2024\.$/)).toBeInTheDocument();
    const legend = document.querySelector(".chart-legend .legend-box");
    const soFar = within(legend).getByText("2026 so far").closest(".legend-item");
    expect(soFar.getAttribute("title")).toMatch(/^2026 so far, January to (March|June|September)$/);
    // The hollow point is drawn, and the latest line leaves from its base
    expect(document.querySelectorAll("circle.vintages-so-far")).toHaveLength(1);
    fireEvent.click(screen.getByRole("radio", { name: /table/i }));
    await settle();
    expect(within(screen.getByRole("rowheader", { name: "Outturn" }).closest("tr")).getByText(/so far$/)).toBeInTheDocument();
    const latest = screen.getByRole("rowheader", { name: "November 2025" }).closest("tr");
    // Its first value is its own base, the forecaster's estimate of 2024
    expect(latest.querySelector("td.is-start")).toHaveTextContent("4.3%");
  });

  it("puts the unit in the y ticks, with no .0 on whole ticks and no unit title", async () => {
    await renderChart();
    const ticks = [...document.querySelectorAll(".recharts-yAxis .recharts-cartesian-axis-tick-value")].map((t) => t.textContent);
    expect(ticks.length).toBeGreaterThan(2);
    for (const tick of ticks) expect(tick).toMatch(/^−?\d+%$/);
    expect(screen.queryByText("per cent")).toBeNull();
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
    const plot = screen.getByRole("img", { name: new RegExp(`^${card.title}\\. OBR forecasts of next year's`) });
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
      const json = JSON.parse(readFileSync(resolve(__dirname, `../../../public/data/uk/vintages/${variable}.json`), "utf8"));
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
    const toggle = screen.getByRole("button", { name: "Show 2020 and 2021 in full" });
    await openAbout();
    expect(screen.getByText(/The scale leaves out the extremes of 2020 and 2021/)).toBeInTheDocument();
    fireEvent.click(toggle);
    await settle();
    expect(toggle).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByText(/The scale leaves out the extremes/)).toBeNull();
  });

  it("opens real GDP on its level as an index, with £ billion and growth a switch away", async () => {
    serveFixtures();
    const gdp = { ...card, id: "growth-vintages-gdp", title: "Forecast vintages: real GDP", variable: "gdp", measure: "GDP growth", levelVariable: "gdp_level", levelMeasure: "real GDP" };
    render(<ForecastVintagesChart card={gdp} />);
    await settle();
    const level = screen.getByRole("button", { name: "Level" });
    expect(level).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "Index (2019 = 100)" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText(/^OBR forecasts of next year's real GDP level have been off by \d\.\d% on average since 2010\.$/)).toBeInTheDocument();
    await openAbout();
    expect(screen.getAllByText(/each forecast's growth rates applied to today's estimate of GDP in the year before the forecast/)).toHaveLength(1);
    // A level runs through 2020 without a clip
    expect(screen.queryByRole("button", { name: /in full$/ })).toBeNull();
    // The table shows the index
    fireEvent.click(screen.getByRole("radio", { name: /table/i }));
    await settle();
    const outturn = screen.getByRole("rowheader", { name: "Outturn" }).closest("tr");
    expect(within(outturn).getAllByRole("cell").some((c) => /^100\.0$/.test(c.textContent))).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "£ billion" }));
    await settle();
    expect(within(screen.getByRole("rowheader", { name: "Outturn" }).closest("tr")).getAllByRole("cell").some((c) => /^£2,9\d\d\.\dbn$/.test(c.textContent))).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Growth" }));
    await settle();
    expect(screen.queryByRole("button", { name: "£ billion" })).toBeNull();
    expect(screen.getByText(/^OBR forecasts of next year's GDP growth have been off by \d\.\d points on average since 2010\.$/)).toBeInTheDocument();
  });

  it("computes the level headline as a share of today's estimate", () => {
    const file = { period_type: "calendar_year", outturn: [{ period: "2012", value: 100 }], vintages: [{ id: "2011-03", label: "March 2011", values: [{ period: "2012", value: 102 }] }] };
    expect(levelHeadline(file, { measure: "real GDP" })).toBe("OBR forecasts of next year's real GDP level have been off by 2.0% on average since 2011.");
  });

  it("fits a level's axis to its values, not from zero", () => {
    expect(levelAxis([81.2, 100, 108.4])).toEqual({ domain: [80, 110], ticks: [80, 90, 100, 110] });
  });

  it("stays on growth, with no switch, when the level file is not published", async () => {
    serveFixtures({ "vintages/gdp_level.json": null });
    render(<ForecastVintagesChart card={{ ...card, id: "growth-vintages-gdp", title: "Forecast vintages: real GDP", variable: "gdp", measure: "GDP growth", levelVariable: "gdp_level", levelMeasure: "real GDP" }} />);
    await settle();
    expect(screen.queryByRole("button", { name: "Level" })).toBeNull();
    expect(screen.getByText(/^OBR forecasts of next year's GDP growth have been off by \d\.\d points on average since 2010\.$/)).toBeInTheDocument();
  });

  it("keeps the switches in place while moving between level and growth", async () => {
    serveFixtures();
    render(<ForecastVintagesChart card={{ ...card, id: "growth-vintages-gdp", title: "Forecast vintages: real GDP", variable: "gdp", measure: "GDP growth", levelVariable: "gdp_level", levelMeasure: "real GDP" }} />);
    await settle();
    const growth = screen.getByRole("button", { name: "Growth" });
    act(() => growth.focus());
    fireEvent.click(growth);
    expect(screen.getByRole("button", { name: "Growth" })).toBe(growth);
    expect(document.activeElement).toBe(growth);
    expect(growth).toHaveAttribute("aria-pressed", "true");
  });
});

describe("GDP growth against the outturn as first published", () => {
  const gdpCard = { ...card, id: "growth-vintages-gdp", title: "GDP: past forecasts and what happened", variable: "gdp", measure: "GDP growth", levelVariable: "gdp_level", levelMeasure: "real GDP" };
  const gdp = publicFile("vintages/gdp.json");
  const withFirst = { "vintages/gdp.json": gdp, "series/gdp_level.json": publicFile("series/gdp_level.json") };
  const show = async (overrides = withFirst) => {
    serveFixtures(overrides);
    render(<ForecastVintagesChart card={gdpCard} />);
    await settle();
  };
  const press = async (name) => {
    fireEvent.click(screen.getByRole("button", { name }));
    await settle();
  };
  const firstOf = (year) => gdp.outturn_first_release.find((o) => o.period === year).value;

  it("offers the choice on growth, on the latest estimate, and never on the level", async () => {
    await show();
    expect(screen.queryByRole("group", { name: "Outturn" })).toBeNull();
    await press("Growth");
    const group = screen.getByRole("group", { name: "Outturn" });
    expect(within(group).getAllByRole("button").map((b) => [b.textContent, b.getAttribute("aria-pressed")])).toEqual([["Latest estimate", "true"], ["As first published", "false"]]);
    expect(screen.getByText(/^OBR forecasts of next year's GDP growth have been off by \d\.\d points on average since 2010\.$/)).toBeInTheDocument();
    await press("As first published");
    await press("Level");
    expect(screen.queryByRole("group", { name: "Outturn" })).toBeNull();
    expect(screen.getByText(/real GDP level have been off by \d\.\d% on average since 2010\.$/)).toBeInTheDocument();
    expect(screen.queryByText("Outturn, as first published")).toBeNull();
  });

  it("offers no choice where the file has no first published figures", async () => {
    const { outturn_first_release: _list, outturn_first_release_note: _note, ...without } = gdp;
    await show({ ...withFirst, "vintages/gdp.json": without });
    await press("Growth");
    expect(screen.queryByRole("group", { name: "Outturn" })).toBeNull();
  });

  it("moves the headline, legend, year so far, table and notes together", async () => {
    await show();
    await press("Growth");
    expect(document.querySelectorAll("circle.vintages-so-far")).toHaveLength(1);
    await press("As first published");
    // The average is worked out here from the file, not by the page's code
    const actual = new Map(gdp.outturn_first_release.map((o) => [o.period, o.value]));
    const gaps = gdp.vintages.flatMap((v) => {
      const year = String(Number(v.id.slice(0, 4)) + 1);
      const forecast = v.values.find((p) => p.period === year)?.value;
      return v.id < "2010-06" || ["2020", "2021"].includes(year) || forecast == null || !actual.has(year) ? [] : [Math.abs(forecast - actual.get(year))];
    });
    const mean = (gaps.reduce((a, b) => a + b, 0) / gaps.length).toFixed(1);
    expect(screen.getByText(`OBR forecasts of next year's GDP growth have been off by ${mean} points on average since 2010, against the figures first published.`)).toBeInTheDocument();
    expect(within(document.querySelector(".chart-legend .legend-box")).getByText("Outturn, as first published")).toBeInTheDocument();
    expect(document.querySelectorAll("circle.vintages-so-far")).toHaveLength(0);
    await openAbout();
    expect(screen.getByText(new RegExp(`between each of the ${gaps.length} OBR forecasts since June 2010 for the next calendar year and the figure first published for that year, leaving out 2020 and 2021`))).toBeInTheDocument();
    expect(screen.getByText(new RegExp(`^The first published figures run to ${gdp.outturn_first_release.at(-1).period}\\.`))).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /real-time database for UK GDP/ })).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/today's estimate/);
    fireEvent.click(screen.getByRole("radio", { name: /table/i }));
    await settle();
    const cells = () => {
      const heads = within(screen.getByRole("table")).getAllByRole("columnheader").map((h) => h.textContent).slice(1);
      const row = screen.getByRole("rowheader", { name: /^Outturn/ }).closest("tr");
      return Object.fromEntries(within(row).getAllByRole("cell").map((c, i) => [heads[i], c.textContent]));
    };
    expect(cells()["2012"]).toBe(`${firstOf("2012").toFixed(1)}%`);
    expect(cells()["2026"]).toBe("—");
    await press("Latest estimate");
    expect(cells()["2012"]).toBe(`${gdp.outturn.find((o) => o.period === "2012").value.toFixed(1)}%`);
    expect(cells()["2026"]).toMatch(/so far$/);
  });
});

describe("the borrowing chart's axes", () => {
  const psnb = readVintages(publicFile("vintages/psnb.json"));
  const shown = vintagesInRange(psnb.vintages, "since2010");
  const rows = vintageRows(psnb, shown);
  const keys = ["outturn", ...shown.map((v) => v.id)];

  it("has clean £bn ticks through zero, never the clipped extreme", () => {
    const scale = vintagesAxis(rows, keys, true, { zero: true });
    expect(scale.clips).toBe(true);
    const { ticks } = scale.trimmed;
    const step = ticks[1] - ticks[0];
    // Whole multiples of one round step, through zero (forecasts of a surplus go below it)
    expect([10, 20, 25, 50, 100]).toContain(step);
    for (const tick of ticks) expect(Math.abs(tick % step)).toBe(0);
    expect(ticks).toContain(0);
    // The clipped extreme is never a tick
    const extreme = rows.find((r) => r.period === "2020-21").outturn;
    expect(ticks.at(-1)).toBeLessThan(extreme);
    const marks = clippedPoints(rows, keys, scale.trimmed.domain);
    expect(marks.find((m) => m.period === "2020-21")?.outturn).toBeGreaterThan(300);
  });

  it("starts and ends the x axis on the data", () => {
    const lastDrawn = Math.max(...shown.flatMap((v) => v.values.filter((p) => p.value != null).map((p) => Number(p.period.slice(0, 4)))));
    expect(Number(rows.at(-1).period.slice(0, 4))).toBe(lastDrawn);
  });

  it("thins or shortens financial years so labels never touch at 1280, 1024, 768 and 375", () => {
    const periods = rows.map((r) => r.period);
    // The plot's width on each screen, less the y axis
    for (const plot of [1100, 860, 620, 260]) {
      const { ticks, short } = yearTicks(periods, plot, true);
      const per = plot / periods.length;
      const gap = Math.min(...ticks.slice(1).map((t, i) => (periods.indexOf(t) - periods.indexOf(ticks[i])) * per));
      expect(gap).toBeGreaterThanOrEqual(short ? 40 : 58);
    }
    expect(shortFiscal("2009-10")).toBe("09-10");
    expect(yearTicks(periods, 260, true).short).toBe(true);
  });
});

describe("the borrowing chart as drawn", () => {
  it("labels the off-scale triangle with its year and value, and ticks in whole £bn", async () => {
    serveFixtures({ "vintages/psnb.json": publicFile("vintages/psnb.json") });
    render(<ForecastVintagesChart card={{ ...card, id: "pf-vintages", title: "Forecast vintages: borrowing", variable: "psnb", measure: "borrowing" }} />);
    await settle();
    expect(screen.getByText(/^OBR forecasts of next year's borrowing have been off by £\d+bn on average since 2010\.$/)).toBeInTheDocument();
    const labels = [...document.querySelectorAll(".vintages-clip-marks text")].map((t) => t.textContent);
    expect(labels).toContainEqual(expect.stringMatching(/^2020-21: £\d+bn$/));
    const ticks = [...document.querySelectorAll(".recharts-yAxis .recharts-cartesian-axis-tick-value")].map((t) => t.textContent);
    for (const tick of ticks) expect(tick).toMatch(/^−?£\d+bn$/);
    expect(screen.getByRole("button", { name: "Show 2020-21 and 2021-22 in full" })).toBeInTheDocument();
  });

  it("says beside the button which years are cut and at what, from the data, and drops it in full", async () => {
    serveFixtures({ "vintages/psnb.json": publicFile("vintages/psnb.json") });
    render(<ForecastVintagesChart card={{ ...card, id: "pf-vintages", title: "Forecast vintages: borrowing", variable: "psnb", measure: "borrowing" }} />);
    await settle();
    const psnb = readVintages(publicFile("vintages/psnb.json"));
    const top = [...document.querySelectorAll(".recharts-yAxis .recharts-cartesian-axis-tick-value")].map((t) => t.textContent).at(-1);
    const outturn = psnb.outturn.find((o) => o.period === "2020-21").value;
    // The years named are those with a line off the scale (a forecast of 2021-22 runs off too)
    const cut = [...new Set([...document.querySelectorAll(".vintages-clip-marks text")].map((t) => t.textContent.split(":")[0]))];
    expect(cut[0]).toBe("2020-21");
    const years = cut.length > 1 ? `years ${cut.slice(0, -1).join(", ")} and ${cut.at(-1)}` : `year ${cut[0]}`;
    expect(document.querySelector(".vintages-clip-note")).toHaveTextContent(`Pandemic ${years} cut at ${top} so the rest stays readable`);
    expect([...document.querySelectorAll(".vintages-clip-marks text")].map((t) => t.textContent)).toContain(`2020-21: £${Math.round(outturn)}bn`);
    // Decoration only: the break, fades and labels are hidden from screen readers
    expect(document.querySelector(".vintages-clip-marks")).toHaveAttribute("aria-hidden", "true");
    expect(document.querySelectorAll(".vintages-axis-break")).toHaveLength(1);
    expect(document.querySelectorAll(".vintages-clip-fade").length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole("button", { name: "Show 2020-21 and 2021-22 in full" }));
    expect(document.querySelector(".vintages-clip-note")).toBeNull();
    expect(document.querySelector(".vintages-clip-marks")).toBeNull();
  });
});

describe("the clipped years' labels and note", () => {
  const uk = { fmt: (v) => `£${Math.round(v)}bn`, periodLabel: String, lineLabel: (key) => (key === "v1" ? "March 2021 forecast" : null) };
  const us = { fmt: (v) => `$${Math.round(v).toLocaleString("en-US")}bn`, periodLabel: (p) => `FY${p}` };

  it("labels every clipped point with its value: the outturn's, else the furthest-off forecast's, named", () => {
    const rows = [
      { period: "2019-20", outturn: 58, v1: 60, v2: 55 },
      { period: "2020-21", outturn: 311, v1: 250, v2: 220 },
      { period: "2021-22", outturn: 116, v1: 260, v2: 230 },
    ];
    const marks = clippedPoints(rows, ["outturn", "v1", "v2"], [-50, 200]);
    expect(marks.map((m) => clipLabel(m, uk))).toEqual(["2020-21: £311bn", "2021-22: £260bn, March 2021 forecast"]);
  });

  it("names the years cut and the cap, one year or several, either edge", () => {
    expect(clipNote([{ period: "2020-21", dir: "up" }], [-50, 200], uk)).toBe("Pandemic year 2020-21 cut at £200bn so the rest stays readable");
    expect(clipNote([{ period: "2020", dir: "up" }, { period: "2021", dir: "up" }], [-500, 2500], us)).toBe("Pandemic years FY2020 and FY2021 cut at $2,500bn so the rest stays readable");
    const pct = { fmt: (v) => `${v}%`, periodLabel: String };
    expect(clipNote([{ period: "2020", dir: "down" }, { period: "2021", dir: "up" }], [-5, 10], pct)).toBe("Pandemic years 2020 and 2021 cut at -5% and 10% so the rest stays readable");
    expect(clipNote([], [0, 1], pct)).toBeNull();
  });

  it("points neighbouring labels apart and keeps them inside the plot and off each other", () => {
    const text = "FY2020: $3,100bn";
    const w = text.length * 6.2;
    // Two years side by side: the first left of its triangle, the last right of it
    const [first, last] = layoutClipLabels([{ x: 400, dir: "up", text }, { x: 420, dir: "up", text }], { left: 50, right: 800 });
    expect(first).toEqual({ x: 400 - 10 - w, row: 0 });
    expect(last).toEqual({ x: 430, row: 0 });
    // Near the plot's left edge a label turns to the right, clear of the axis break
    expect(layoutClipLabels([{ x: 60, dir: "up", text }], { left: 50, right: 800 })[0]).toEqual({ x: 70, row: 0 });
    expect(layoutClipLabels([{ x: 200, dir: "up", text }], { left: 50, right: 800, reserve: 200 })[0].row).toBe(1);
    // Too long for either side: slid inside the plot, a row in, off the triangles
    const long = layoutClipLabels([{ x: 280, dir: "up", text: "2020-21: £311bn" }, { x: 300, dir: "up", text: "2021-22: £234bn, March 2021 forecast" }], { left: 50, right: 330 });
    expect(long[1].x + "2021-22: £234bn, March 2021 forecast".length * 6.2).toBeLessThanOrEqual(330);
    expect(long[1].row).toBe(1);
  });
});
