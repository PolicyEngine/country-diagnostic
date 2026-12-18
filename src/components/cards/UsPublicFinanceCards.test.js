import { describe, expect, it } from "vitest";
import { usDeficitHeadline, usFiscalYearOf, usFiscalYearToDate, usMonthsInto } from "./UsPublicFinanceCards";
import { readHeatmap } from "../../utils/dataContract";
import { applyTransform } from "../../utils/transforms";

describe("US fiscal years", () => {
  it("names a fiscal year by the year it ends", () => {
    expect(usFiscalYearOf("2026-10")).toBe(2027);
    expect(usFiscalYearOf("2026-09")).toBe(2026);
    expect(usMonthsInto("2026-10")).toBe(1);
    expect(usMonthsInto("2026-09")).toBe(12);
  });

  it("adds up the year to date from October and drops a part year", () => {
    const obs = [
      { period: "2025-08", value: 5 },
      { period: "2025-09", value: 5 },
      { period: "2025-10", value: 100 },
      { period: "2025-11", value: 50 },
      { period: "2026-10", value: 120 },
      { period: "2026-11", value: 60 },
    ];
    const { rows, years } = usFiscalYearToDate(obs);
    expect(years).toEqual([2026, 2027]);
    expect(rows[0].month).toBeDefined();
    expect(rows[1][2026]).toBe(150);
    expect(rows[1][2027]).toBe(180);
    expect(usDeficitHeadline(rows, years, "November 2026")).toMatch(/^The deficit from October to November 2026 was \$180/);
  });
});

describe("US data files", () => {
  it("lists a heat map's not-yet-available rows in their group, uncoloured", () => {
    const file = readHeatmap({
      tab: "money_housing",
      groups: [{ id: "housing", label: "Housing", rows: [{ series: "case_shiller", label: "House prices", cells: [{ period: "2026-09", value: 1 }] }] }],
      not_yet_available: [{ series: "housing_starts", group: "housing", label: "Housing starts", reason: "Needs a Census API key" }],
    });
    const rows = file.groups[0].rows;
    expect(rows.map((r) => r.label)).toEqual(["House prices", "Housing starts (not yet available)"]);
    expect(rows[1].notYet).toBe("Needs a Census API key");
    expect(rows[1].cells).toEqual([]);
  });

  it("reads a series as its file gives it with as_file", () => {
    const series = {
      transform: "pct_change_12m",
      observations: [{ period: "2026-11", value: 330 }],
      transformed: [{ period: "2026-11", value: 2.9 }],
    };
    expect(applyTransform(series, "as_file").observations.at(-1).value).toBe(2.9);
    expect(applyTransform({ ...series, transform: "level", transformed: [] }, "as_file").observations.at(-1).value).toBe(330);
  });
});

describe("US heat-map order", () => {
  it("puts headline rows first by importance, in the file's order", async () => {
    const { orderRows } = await import("../heatmap/HeatMap");
    const groups = [
      { id: "a", rows: [{ series: "x", importance: 3 }, { series: "y" }] },
      { id: "b", rows: [{ series: "z", importance: 2 }, { series: "w", importance: 1 }] },
    ];
    expect(orderRows(groups, "importance").map(({ row }) => row.series)).toEqual(["y", "w", "z", "x"]);
  });
});
