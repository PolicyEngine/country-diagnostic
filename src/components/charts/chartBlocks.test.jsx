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

describe("line chart axes", () => {
  it("fits the y axis to the data with round ticks, not from zero", async () => {
    const { lineAxis } = await import("./HistoryChart");
    expect(lineAxis([85.1, 92.4, 97.8])).toEqual({ domain: [85, 100], ticks: [85, 90, 95, 100] });
    expect(lineAxis([81.3, 99.2])).toEqual({ domain: [80, 100], ticks: [80, 85, 90, 95, 100] });
    expect(lineAxis([3.6, 8.1]).ticks[0]).toBeGreaterThan(0);
    expect(lineAxis([3.6, 8.1], { zero: true }).ticks[0]).toBe(0);
    // Values either side of zero take zero as a tick
    expect(lineAxis([-2.1, 4.3]).ticks).toContain(0);
  });

  it("drops .0 when every tick is whole and sizes the axis to its widest label", async () => {
    const { tickWidth, wholeTicks } = await import("./HistoryChart");
    const fmt = wholeTicks([0, 5, 10], (v) => `${v.toFixed(1)}%`);
    expect([0, 5, 10].map(fmt)).toEqual(["0%", "5%", "10%"]);
    expect(wholeTicks([0, 2.5, 5], (v) => `${v.toFixed(1)}%`)(5)).toBe("5.0%");
    expect(tickWidth([0, 100], (v) => `${v}%`)).toBeGreaterThan(tickWidth([0, 5], (v) => `${v}%`));
  });

  it("leaves off a unit title the ticks already carry, and keeps an index's base", async () => {
    const { unitTitle } = await import("./HistoryChart");
    expect(unitTitle("Per cent", [0, 5], (v) => `${v}%`)).toBeNull();
    expect(unitTitle("£ billion", [0, 50], (v) => `£${v}bn`)).toBeNull();
    expect(unitTitle("Index, 2019 = 100", [90, 110], String)).toBe("Index, 2019 = 100");
  });

  it("labels a monthly axis in two levels where it fits, else by year, with labels never touching", async () => {
    const { monthAxisTicks } = await import("./HistoryChart");
    const months = [];
    for (let y = 2021; y <= 2026; y += 1) for (let m = 1; m <= 12; m += 1) months.push(`${y}-${String(m).padStart(2, "0")}`);
    const five = months.slice(-60);
    // The plot's width at 1280 (a paired card), 1024, 768 and 375
    for (const plot of [480, 880, 600, 250]) {
      const { ticks, twoLevel } = monthAxisTicks(five, plot);
      const per = plot / five.length;
      const gap = Math.min(...ticks.slice(1).map((t, i) => (five.indexOf(t) - five.indexOf(ticks[i])) * per));
      expect(gap).toBeGreaterThanOrEqual(twoLevel ? 34 : 40);
    }
    expect(monthAxisTicks(five, 480).twoLevel).toBe(true);
    expect(monthAxisTicks(five, 250).twoLevel).toBe(false);
    expect(monthAxisTicks(["2025-Q1", "2025-Q2", "2026-Q1"], 400)).toEqual({ ticks: ["2025-Q1", "2026-Q1"], twoLevel: false });
    // Monthly and quarterly rows together: the years come from the months alone
    const mixed = five.flatMap((p) => (p.endsWith("-02") ? [p, `${p.slice(0, 4)}-Q1`] : [p]));
    expect(monthAxisTicks(mixed, 250).ticks.length).toBeGreaterThan(1);
    expect(monthAxisTicks(["2025", "2026"], 400)).toBeNull();
  });
});

describe("chart legends", () => {
  it("draws one legend box under the plot, from either item shape, and no logo", async () => {
    const { ChartRows } = await import("./HistoryChart");
    render(
      <ChartRows
        height={200}
        legendItems={[
          { label: "Before", color: "currentColor", type: "line", dash: "6 4" },
          { key: "after", label: "After", colour: "currentColor", kind: "line" },
        ]}
      >
        <svg />
      </ChartRows>,
    );
    expect(document.querySelectorAll(".chart-legend .legend-box")).toHaveLength(1);
    expect(screen.getByText("Before")).toBeInTheDocument();
    expect(screen.getByText("After")).toBeInTheDocument();
    expect(document.querySelector(".chart-logo")).toBeNull();
  });

  it("keeps the line chips in one legend box with no captions", () => {
    render(
      <TimeSeriesCard
        id="x"
        title="Inflation"
        rows={ROWS}
        series={[
          { key: "cpi", label: "CPI", title: "CPI, 12-month rate" },
          { key: "cpih", label: "CPIH", title: "CPIH, 12-month rate" },
        ]}
        yFormat={(v) => `${v}%`}
      />,
    );
    expect(document.querySelectorAll(".legend-box")).toHaveLength(1);
    expect(screen.queryByText(/Show lines|Click to show or hide/)).toBeNull();
    expect(screen.getByRole("button", { name: "CPI" })).toHaveAttribute("title", "CPI, 12-month rate");
  });
});
