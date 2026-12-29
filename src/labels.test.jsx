/**
 * What the page says a figure is: the months it covers, the measure drawn
 * and the table it was read from. Each case here once read wrongly beside a
 * right figure.
 */
import { readFileSync, readdirSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import SeriesCard from "./components/cards/SeriesCard";
import SeriesHistoryDialog from "./components/cards/SeriesHistoryDialog";
import YieldGapCard from "./components/cards/YieldGapCard";
import { BorrowingAgainstForecast } from "./components/cards/PublicFinanceCards";
import { withWindow as withBaselineWindow } from "./components/heatmap/HeatMap";
import { baselineNote, floorText, heatmapCsv, rowHasBaseline, sparkSentence } from "./components/heatmap/heatmapRows";
import { seriesRows } from "./components/methods/methodsData";
import { US_VIEWS } from "./countries/us";
import { readHeatmap } from "./utils/dataContract";
import { levelLabel } from "./utils/displayLabels";
import { downloadFile } from "./utils/downloadFile";
import { observationLabel, windowName, windowOffset, withWindow } from "./utils/periods";
import { headlineReading } from "./utils/releaseLists";
import { formatValue } from "./utils/values";
import { VIEWS } from "./utils/views";
import { serveFixtures, stopServing } from "./test/fixtureFetch";

vi.mock("./utils/downloadFile", async (importOriginal) => ({ ...(await importOriginal()), downloadFile: vi.fn(), downloadSvg: vi.fn() }));

const settle = async () => {
  for (let i = 0; i < 4; i += 1) await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
};
async function show(element, files) {
  serveFixtures(files);
  render(element);
  await settle();
}
async function csvText() {
  fireEvent.click(screen.getByRole("button", { name: /^Download / }));
  await settle();
  downloadFile.mockClear();
  fireEvent.click(screen.getByRole("button", { name: /^CSV/ }));
  await settle();
  return downloadFile.mock.calls[0][0];
}
async function openAbout() {
  fireEvent.click(screen.getByRole("button", { name: /About this chart/ }));
  await settle();
}
afterEach(() => {
  cleanup();
  stopServing();
});

const cardOf = (views, id) => views.flatMap((v) => [...(v.cards ?? []), ...(v.subTabs ?? []).flatMap((s) => s.cards ?? [])]).find((c) => [c.series].flat().includes(id) && c.kind !== "vintages");
const spec = (views, id) => ({ id: "card", ...cardOf(views, id) });

// Published files in small: awe (dated by its window's last month), the LFS (by its middle one), retail (a monthly index)
const awe = {
  id: "awe_regular", label: "Regular pay, 3-month average on a year earlier", short_label: "Regular pay", unit: "percent", decimals: 1, frequency: "M",
  period_convention: "end_month_of_3m_average", transform: "level",
  observations: [{ period: "2026-09", value: 3.6, label: "2026 SEP" }, { period: "2026-10", value: 3.4, label: "2026 OCT" }],
};
const lfs = {
  id: "unemp_rate", label: "Unemployment rate, 16 and over", short_label: "Unemployment rate", unit: "percent", decimals: 1, frequency: "M",
  period_convention: "middle_month_of_rolling_quarter", transform: "level",
  observations: [{ period: "2026-08", value: 4.9, label: "2026 JUL-SEP" }, { period: "2026-09", value: 4.7, label: "2026 AUG-OCT" }],
};
const threeOnThree = (id, values) => ({
  id, label: `${id}, 3 months on the previous 3 months`, short_label: id, unit: "index", decimals: 1, frequency: "M", period_convention: "point", transform: "pct_change_3m_on_3m", transformed_unit: "percent",
  observations: values.map(([period]) => ({ period, value: 100 })),
  transformed: values.map(([period, value]) => ({ period, value })),
});

describe("three-month figures name their three months", () => {
  it("names a window by its series' dating, across the new year too", () => {
    expect(windowName("2026-10", 0)).toBe("August to October 2026");
    expect(windowName("2026-09", 1, { short: true })).toBe("Aug-Oct 2026");
    expect(windowName("2027-01", 0)).toBe("November 2026 to January 2027");
    expect(windowName("2026-12", 1, { short: true })).toBe("Nov 2026 to Jan 2027");
    // A single month, and a quarter among windowed months, as they are
    expect(windowName("2026-10", windowOffset("point", "pct_change_12m"))).toBe("October 2026");
    expect(windowName("2026-Q3", 0)).toBe("July to September 2026");
    expect(windowOffset("point", "pct_change_3m_on_3m")).toBe(0);
    expect(observationLabel(withWindow([{ period: "2026-11", label: "Nov-26" }], 0)[0])).toBe("September to November 2026");
  });

  it("in a card's headline, dates, table and CSV", async () => {
    await show(<SeriesCard card={{ id: "pay", title: "Pay", line: "x", series: ["awe_regular"], name: "Pay growth" }} />, { "series/awe_regular.json": awe });
    // Past 15 words the second period is dropped (shortHeadline)
    expect(screen.getByText("Pay growth was 3.4% in August to October 2026, down from 3.6%.")).toBeInTheDocument();
    const csv = await csvText();
    expect(csv).toContain("Period (3-month windows by their last month)");
    expect(csv).toContain("2026-10,3.4");
    fireEvent.click(screen.getByRole("radio", { name: /table/i }));
    await settle();
    expect(screen.getByRole("cell", { name: "Aug-Oct 2026" })).toBeInTheDocument();
    expect(screen.queryByRole("cell", { name: "Oct 2026" })).toBeNull();
  });

  it("in both halves of the history dialog's sentence", async () => {
    await show(<SeriesHistoryDialog seriesId="awe_regular" title="Regular pay" onClose={() => {}} />, { "series/awe_regular.json": awe });
    expect(screen.getByText("Regular pay was 3.4% in August to October 2026, down from 3.6% in July to September 2026.")).toBeInTheDocument();
  });

  it("where the window comes from the transform: UK retail, US spending", async () => {
    await show(<SeriesCard card={{ id: "card", title: "Retail", line: "x", series: ["retail"], name: "Retail sales volume growth", transform: { retail: "pct_change_3m_on_3m" } }} />, { "series/retail.json": threeOnThree("retail", [["2026-10", 0.4], ["2026-11", 0.1]]) });
    expect(screen.getByText(/^Retail sales volume growth was 0\.1% in September to November 2026, down from 0\.4%/)).toBeInTheDocument();
    cleanup();
    await show(<SeriesCard card={{ id: "card", title: "Spending", line: "x", series: ["real_pce"], name: "Real consumer spending growth", transform: "as_file" }} />, { "series/real_pce.json": threeOnThree("real_pce", [["2026-10", 0.4], ["2026-11", 0.9]]) });
    expect(screen.getByText(/^Real consumer spending growth was 0\.9% in September to November 2026, up from 0\.4%/)).toBeInTheDocument();
  });

  it("in the Labour Force Survey card's table, not ONS's middle month", async () => {
    await show(<SeriesCard card={{ id: "jobs", title: "Jobs", line: "x", series: ["unemp_rate"], name: "The unemployment rate" }} />, { "series/unemp_rate.json": lfs });
    fireEvent.click(screen.getByRole("radio", { name: /table/i }));
    await settle();
    expect(screen.getByRole("cell", { name: "Aug-Oct 2026" })).toBeInTheDocument();
  });

  it("in the heat map's rows, its CSV, the release list and the series table", () => {
    const row = (series, period_convention, transform, source, column) => ({
      series, label: series, unit: "percent", decimals: 1, frequency: "M", period_convention, transform, release: { last_release: "2026-12-18" },
      latest: { period: source.at(-1), label: "2026 NOV", name: "November 2026", value: 0.1, z: 0 },
      baseline: { mean: 0, sd: 1, n: 48 },
      cells: source.map((p, i) => ({ period: column[i], source_period: p, value: i, z: 0 })),
    });
    const data = readHeatmap({
      columns: ["2026-10", "2026-11"],
      groups: [{ id: "g", rows: [
        row("retail", "point", "pct_change_3m_on_3m", ["2026-10", "2026-11"], ["2026-10", "2026-11"]),
        row("vacancies", "middle_month_of_rolling_quarter", "level", ["2026-09", "2026-10"], ["2026-10", "2026-11"]),
        row("cpi", "point", "pct_change_12m", ["2026-10", "2026-11"], ["2026-10", "2026-11"]),
      ] }],
    });
    const [retail, vacancies, cpi] = data.groups[0].rows;
    for (const r of [retail, vacancies]) {
      expect(observationLabel(r.latest)).toBe("September to November 2026");
      expect(sparkSentence(r, data.columns)).toBe("from 0.0% in August to October 2026 to 1.0% in September to November 2026");
    }
    expect(sparkSentence(cpi, data.columns)).toBe("from 0.0% in October 2026 to 1.0% in November 2026");
    const csv = heatmapCsv({ title: "t", rows: data.groups[0].rows.map((r) => ({ row: r, group: {} })), columns: data.columns, baseline: data.baseline });
    expect(csv.match(/September to November 2026/g)).toHaveLength(2);
    expect(headlineReading({ held: true, series: ["retail"], date: "2026-12-18" }, { retail }).period).toBe("September to November 2026");
    expect(seriesRows([{ ...lfs, data_through: "2026-09" }])[0].throughText).toBe("Aug-Oct 2026");
  });
});

describe("the heat map's baselines", () => {
  const quarterly = { series: "ias_expect", unit: "percent", frequency: "Q", coloured: true, latest: { period: "2026-11", value: 3.5, z: 1.53 }, baseline: { mean: 2.8, sd: 0.43, n: 16 }, flags: [] };

  it("counts a quarterly survey dated by month against the quarterly minimum", () => {
    expect(rowHasBaseline(quarterly)).toBe(true);
    expect(rowHasBaseline({ ...quarterly, baseline: { ...quarterly.baseline, n: 7 } })).toBe(false);
    expect(rowHasBaseline({ ...quarterly, frequency: "M" })).toBe(false);
  });

  it.each(["uk", "us"])("colours exactly the rows the %s files colour", (country) => {
    const dir = `public/data/${country}/heatmap`;
    for (const name of readdirSync(dir)) {
      for (const row of readHeatmap(JSON.parse(readFileSync(`${dir}/${name}`, "utf8"))).groups.flatMap((g) => g.rows)) {
        expect([row.series, rowHasBaseline(row)]).toEqual([row.series, row.coloured === true]);
      }
    }
  });

  it("says when a floor stands in for a smaller SD, and keeps it under another window", () => {
    const fix = { ...quarterly, frequency: "M", decimals: 2, transform: "level", cells: [], latest: { period: "2026-11", value: 5.3, z: 14.74 }, baseline: { mean: 1.6162, sd: 0.1606, n: 48, sd_floor: 0.25 } };
    expect(floorText(fix, "2016-19")).toBe("Scored with an SD floor of 0.25 pp: its 2016-19 SD was smaller");
    expect(baselineNote(fix, undefined)).toMatch(/SD 0\.16 pp\. Scored with an SD floor of 0\.25 pp/);
    expect(floorText({ ...fix, baseline: { ...fix.baseline, sd: 0.3 } }, "2016-19")).toBeNull();
    const other = { start: "2015-01", end: "2019-12" };
    const data = { baseline: { start: "2016-01", end: "2019-12" }, baselineWindows: { "2015-19": other }, groups: [{ rows: [{ ...fix, baselines: { "2015-19": { mean: 1.8, sd: 0.2, sd_floor: 0.25, n: 60 } } }] }] };
    expect(withBaselineWindow(data, "2015-19").groups[0].rows[0].latest.z).toBeCloseTo(14, 5);
  });

  it("prints a share of GDP with its sign", () => {
    expect(formatValue(3.7999, "percent_of_gdp", { decimals: 1 })).toBe("3.8%");
  });
});

describe("a chart of levels is not labelled as a change", () => {
  it.each(["uk", "us"])("drops the transform from every %s label that names one", (country) => {
    const dir = `public/data/${country}/series`;
    for (const name of readdirSync(dir)) {
      const series = JSON.parse(readFileSync(`${dir}/${name}`, "utf8"));
      if (series.transform === "level") expect(levelLabel(series)).toBe(series.label);
      else expect(levelLabel(series)).not.toMatch(/(12-month|4-quarter) change|earlier|to date|previous 3|percentage points|% of GDP/);
    }
  });

  const yields = (country) => ({ title: "Gap", line: "x", series: country === "us" ? ["fed_funds", "tsy_2y", "tsy_10y"] : ["bank_rate", "gilt_2y", "gilt_10y"] });
  it.each(["uk", "us"])("in the %s yield gap card's CSV and sources", async (country) => {
    const card = { id: "gap", ...yields(country) };
    const files = Object.fromEntries(card.series.map((id) => [`series/${id}.json`, {
      id, label: `${id} rate, change on a year earlier (percentage points)`, short_label: id, unit: "percent", frequency: "M", transform: "change_12m",
      source: { publisher: "P" }, observations: [{ period: "2026-10", value: 4 }, { period: "2026-11", value: 4.1 }],
    }]));
    await show(<YieldGapCard card={card} />, files);
    await openAbout();
    expect(screen.getByText(new RegExp(`P: ${card.series[0]} rate$`))).toBeInTheDocument();
    const csv = await csvText();
    expect(csv).toContain(`${card.series[1]} rate,`);
    expect(csv).not.toMatch(/change on a year earlier/);
  });

  it("in the borrowing card's sources, whose forecast is from the aggregates workbook", async () => {
    const publication = "OBR Economic and fiscal outlook, October 2026: detailed forecast tables, aggregates (28 Oct 2026)";
    const economy = publication.replace("aggregates", "economy");
    await show(<BorrowingAgainstForecast card={{ id: "b", title: "Borrowing", line: "x", series: "psnb", variable: "psnb" }} />, {
      "series/psnb.json": {
        id: "psnb", label: "Public sector net borrowing, 12 months to date, % of GDP", short_label: "Borrowing", unit: "gbp_m", frequency: "M", transform: "rolling_12m_sum_pct_gdp",
        source: { publisher: "ONS" }, observations: [{ period: "2026-04", value: 20000 }, { period: "2026-05", value: 18000 }],
      },
      "vintages/psnb.json": { variable: "psnb", vintages: [], source_files: [{ publication: "OBR historical official forecasts database" }, { publication }] },
      "obr_comparison.json": {
        vintage: "2026-10", publication: economy, rows: [],
        psnb: { fiscal_year: "2026-27", year_to_date_to: "2026-05", year_to_date_gbp_bn: 38, obr_full_year_gbp_bn: 133.196, forecast_source: "Table 6.5 sheet 6.5, row 'Net borrowing'" },
      },
    });
    await openAbout();
    expect(screen.getByText(`${publication}, Table 6.5`)).toBeInTheDocument();
    expect(screen.queryByText(new RegExp("tables, economy"))).toBeNull();
    expect(screen.getByText("ONS: Public sector net borrowing")).toBeInTheDocument();
  });
});
