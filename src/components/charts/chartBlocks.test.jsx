/**
 * The chart building blocks render from plain rows: the chart card with
 * its download and "About this chart", the headline KPI tile with its
 * sparkline, and the multi-line time-series card with its line chips and
 * chart/table switch.
 */
import { describe, expect, it } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { Percent } from "lucide-react";
import ChartCard from "../ChartCard";
import KpiTile from "../KpiTile";
import TimeSeriesCard from "./TimeSeriesCard";

const ROWS = [
  { period: "2022", cpi: 9.1, cpih: 7.9 },
  { period: "2023", cpi: 7.3, cpih: 6.8 },
  { period: "2024", cpi: 2.5, cpih: 3.3 },
  { period: "2025", cpi: 3.4, cpih: 4.0 },
];

const INFO = {
  shows: "Annual change in consumer prices.",
  how: ["Twelve-month change in the index."],
  definitions: [{ term: "CPI", meaning: "Consumer prices index." }],
  caveats: ["Figures are revised."],
  sources: [{ label: "ONS, Consumer price inflation", href: "https://www.ons.gov.uk/" }],
};

describe("ChartCard", () => {
  it("shows the title, headline, download menu and About this chart", () => {
    render(
      <ChartCard
        id="card"
        title="Inflation"
        summary="Inflation fell from its peak."
        info={INFO}
        download={{ filename: "inflation", csv: () => "a\n1" }}
      >
        <div className="chart-plot" />
      </ChartCard>,
    );
    expect(screen.getByRole("heading", { name: "Inflation" })).toBeInTheDocument();
    expect(screen.getByText("Inflation fell from its peak.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Download/i })).toBeInTheDocument();
    const about = screen.getByRole("button", { name: /About this chart/ });
    fireEvent.click(about);
    for (const heading of ["What it shows", "How it's calculated", "Definitions", "Caveats", "Source"]) {
      expect(screen.getByRole("heading", { name: heading })).toBeInTheDocument();
    }
  });
});

describe("KpiTile", () => {
  it("shows the figure, caption, sparkline and meaning", () => {
    render(
      <KpiTile
        icon={Percent}
        name="CPI inflation"
        value="3.4%"
        caption="Twelve months to October"
        trend={{
          rows: ROWS.map((row) => ({ label: row.period, value: row.cpi })),
          format: (v) => `${v.toFixed(1)}%`,
          seriesLabel: "Annual",
          highlight: "2025",
        }}
        meaning="Above the 2% target."
      />,
    );
    expect(screen.getByText("CPI inflation")).toBeInTheDocument();
    expect(screen.getByText("Twelve months to October")).toBeInTheDocument();
    expect(screen.getByRole("group", { name: /CPI inflation, Annual, 2022 to 2025/ })).toBeInTheDocument();
    expect(screen.getByText("Above the 2% target.")).toBeInTheDocument();
  });
});

describe("TimeSeriesCard", () => {
  const card = (
    <TimeSeriesCard
      id="prices-headline"
      title="Consumer price inflation"
      summary="Both measures are above target."
      rows={ROWS}
      series={[
        { key: "cpi", label: "CPI" },
        { key: "cpih", label: "CPIH", dash: "6 3" },
      ]}
      yFormat={(v) => `${v}%`}
      units="Annual change (%)"
      sourceText="ONS"
      info={INFO}
    />
  );

  it("draws one chip per line and hides a line from its chip", () => {
    render(card);
    const chips = screen.getByRole("group", { name: /Lines/ });
    const cpih = within(chips).getByRole("button", { name: /CPIH/ });
    expect(cpih).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(cpih);
    expect(cpih).toHaveAttribute("aria-pressed", "false");
  });

  it("switches to a table of the shown lines", () => {
    render(card);
    fireEvent.click(screen.getByRole("radio", { name: /Table/i }));
    const table = screen.getByRole("table");
    expect(within(table).getByRole("columnheader", { name: "CPI" })).toBeInTheDocument();
    expect(within(table).getAllByRole("row")).toHaveLength(ROWS.length + 1);
  });
});
