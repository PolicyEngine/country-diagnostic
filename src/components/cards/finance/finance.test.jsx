import { afterEach, describe, expect, it } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { BorrowingAgainstForecast, BorrowingYearToDate, ForecastComparisonTable, fytdHeadline } from "../PublicFinanceCards";
import { forecastSentence, formatPts, monthsInto, outturnSentence, sameMonthShare, yearShares } from "./financeData";
import { ReleasesContext } from "../../../utils/releases";
import { serveFixtures, stopServing } from "../../../test/fixtureFetch";

const settle = async () => {
  for (let i = 0; i < 3; i += 1) await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
};

const OBR_NOTE = "No date for the next OBR forecast had been announced on 14 December 2026.";
const RELEASES = { releases: [], notes: [{ publisher: "Office for Budget Responsibility", label: "OBR forecast", note: OBR_NOTE }], today: "2026-12-17" };

async function show(element, overrides) {
  serveFixtures(overrides);
  render(<ReleasesContext.Provider value={RELEASES}>{element}</ReleasesContext.Provider>);
  await settle();
}
const openAbout = async () => {
  fireEvent.click(screen.getByRole("button", { name: /About this chart/ }));
  await settle();
};

const COMPARISON = {
  vintage: "2026-10",
  publication: "OBR Economic and fiscal outlook, October 2026",
  rows: [
    { measure: "CPI inflation, quarterly average of the 12-month rate", series: "cpi", period: "2026-Q3", period_name: "July to September 2026", outturn: 3.167, forecast: 3.052, unit: "percent", forecast_source: "Table 1.7" },
    { measure: "Unemployment rate (16 and over)", series: "unemp_rate", period: "2026-Q3", period_name: "July to September 2026", outturn: 4.6, forecast: 4.99, unit: "percent", forecast_source: "Table 1.6" },
    { measure: "Real GDP growth, quarter on quarter", series: "gdp_qoq", period: "2026-Q3", period_name: "July to September 2026", outturn: 0.7, forecast: 0.27, unit: "percent", forecast_source: "Table 1.1" },
  ],
  psnb: {
    measure: "Public sector net borrowing",
    fiscal_year: "2026-27",
    year_to_date_to: "2026-10",
    year_to_date_name: "April to October 2026",
    year_to_date_gbp_bn: 111.305,
    obr_full_year_gbp_bn: 133.196,
    note: "Year to date against the OBR's full-year forecast; the OBR's monthly profile is not used (no verified source).",
  },
};

afterEach(() => {
  cleanup();
  stopServing();
});

describe("public finance numbers", () => {
  it("counts the months of the financial year", () => {
    expect(monthsInto("2026-10")).toBe(7);
    expect(monthsInto("2027-03")).toBe(12);
    expect(monthsInto("2026-04")).toBe(1);
  });

  it("writes the borrowing sentence from the figures", () => {
    expect(forecastSentence({ ytd: 111.305, full: 133.196, months: 7, year: "2026-27" })).toBe(
      "£111.3bn borrowed in the first 7 months of 2026-27, against an OBR forecast of £133.2bn for the year.",
    );
  });

  it("finds last year's share by the same month only when last year is complete", () => {
    const rows = Array.from({ length: 12 }, (_, i) => ({ 2025: (i + 1) * 10, 2026: i < 7 ? (i + 1) * 10 : undefined }));
    expect(sameMonthShare(rows, [2025, 2026], 7)).toEqual({ year: "2025-26", share: (70 / 120) * 100, total: 120 });
    expect(sameMonthShare(rows.map((r, i) => (i === 11 ? {} : r)), [2025, 2026], 7)).toBeNull();
  });

  it("gives each month as a share of its year's total, falling in a month with a surplus", () => {
    const rows = [{ month: "Apr", 2025: 60, 2026: 50 }, { month: "May", 2025: 50, 2026: undefined }];
    expect(yearShares(rows, { year: 2026, full: 200, pastTotal: 50 })).toEqual([
      { month: "Apr", now: 25, past: 120 },
      { month: "May", now: null, past: 100 },
    ]);
  });

  it("names the measures well away from the forecast, in neutral words", () => {
    const rows = COMPARISON.rows.map((r) => ({ ...r, period: r.period_name }));
    expect(outturnSentence(rows)).toBe("Unemployment is lower and growth higher than the OBR expected for July to September 2026.");
    expect(outturnSentence([{ ...rows[0] }])).toBe("It is close to the OBR's forecast for July to September 2026.");
    expect(formatPts(-0.39)).toBe("−0.4 pts");
    expect(formatPts(0.43)).toBe("+0.4 pts");
  });

  it("calls a change under 1% about the same", () => {
    const rows = [{ month: "Apr", 2025: 100, 2026: 100.5 }];
    expect(fytdHeadline(rows, [2025, 2026], "April 2026")).toBe("Borrowing from April to April 2026 was £100.5bn, about the same as a year earlier.");
  });
});

describe("public finance cards", () => {
  it("compares borrowing so far this year with the same months last year", async () => {
    await show(<BorrowingYearToDate card={{ id: "fytd", title: "Borrowing so far this year", series: "psnb", line: "x" }} />);
    expect(screen.getByText(/^Borrowing from April to October 2026 was £[\d.]+bn, £[\d.]+bn more than a year earlier\.$/)).toBeInTheDocument();
    expect(screen.getByRole("group", { name: /legend/ })).toHaveTextContent("2025-26");
  });

  it("gives borrowing so far as a share of the full-year forecast, beside last year's", async () => {
    await show(<BorrowingAgainstForecast card={{ id: "bf", title: "Borrowing against the OBR forecast", series: "psnb", variable: "psnb", line: "x" }} />, { "obr_comparison.json": COMPARISON });
    expect(screen.getByText("£111.3bn borrowed in the first 7 months of 2026-27, against an OBR forecast of £133.2bn for the year.")).toBeInTheDocument();
    const figure = (label) => screen.getByText(label).closest("li");
    expect(figure("Borrowing so far in 2026-27")).toHaveTextContent("£111.3bn7 of 12 months, Apr to Oct");
    expect(figure("Share of the OBR's forecast")).toHaveTextContent("84%of £133.2bn for all of 2026-27");
    // Last year (2025-26) is complete in the fixture: each share says what it is of
    expect(figure("Same point last year")).toHaveTextContent(/\d+%of 2025-26's final borrowing, £[\d.]+bn$/);
    expect(screen.getByText(/one figure for the year, not a path to it/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: "Show as table" }));
    const rows = within(screen.getByRole("table")).getAllByRole("row");
    expect(rows).toHaveLength(13);
    expect(rows[12]).toHaveTextContent("Mar—100.0%");
    await openAbout();
    expect(screen.getByText(/Borrowing builds unevenly through the year/)).toBeInTheDocument();
  });

  it("shows outturns against the forecast with short names, difference chips and the OBR note", async () => {
    await show(<ForecastComparisonTable card={{ id: "o", title: "Outturn against the OBR forecast", line: "x" }} />, { "obr_comparison.json": COMPARISON });
    expect(screen.getByText("Unemployment is lower and growth higher than the OBR expected for July to September 2026.")).toBeInTheDocument();
    const table = screen.getByRole("table");
    for (const [name, chip] of [
      ["CPI inflation", "+0.1 pts"],
      ["Unemployment", "−0.4 pts"],
      ["GDP growth", "+0.4 pts"],
    ]) {
      const row = within(table).getByRole("row", { name: new RegExp(`^${name}`) });
      expect(within(row).getByText(chip)).toHaveClass("gap-chip");
      expect(within(row).getByText("July to September 2026")).toHaveClass("outturn-period");
    }
    expect(screen.getByRole("button", { name: /About Unemployment\. Measure: Unemployment rate \(16 and over\)/ })).toBeInTheDocument();
    await openAbout();
    expect(screen.getByText(OBR_NOTE)).toBeInTheDocument();
  });
});
