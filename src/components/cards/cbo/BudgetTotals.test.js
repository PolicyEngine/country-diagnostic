import { describe, expect, it } from "vitest";
import { budgetRows, budgetSentence, cumulativeChange, measureSeries } from "./BudgetTotals";

const s = (id, label, old, nu) => ({
  id,
  label,
  old: old.map(([period, value]) => ({ period, value })),
  new: nu.map(([period, value]) => ({ period, value })),
  change: old.filter(([p]) => nu.some(([q]) => q === p)).map(([p, v]) => ({ period: p, abs: nu.find(([q]) => q === p)[1] - v })),
});
const file = {
  old: { label: "January 2025" },
  new: { label: "February 2026" },
  series: [s("deficit_total", "Deficit", [["2025", 100], ["2026", 200]], [["2025", 110], ["2026", 230], ["2027", 300]]), s("revenue_total", "Revenue", [["2025", 50]], [["2025", 40]])],
};

describe("budget totals", () => {
  it("sums the dollar change over the years both baselines cover and says it first", () => {
    expect(cumulativeChange(file.series[0])).toMatchObject({ sum: 40, from: "2025", to: "2026" });
    expect(budgetSentence(file, measureSeries(file, "deficit"))).toBe(
      "Summed over FY2025–FY2026, CBO's February 2026 baseline projects $40bn more in deficits (+13.3% on the FY2025–FY2026 total) than its January 2025 baseline.",
    );
  });

  it("keeps a year only one baseline covers, with no gap or change", () => {
    const rows = budgetRows(measureSeries(file, "deficit"));
    expect(rows.at(-1)).toMatchObject({ period: "2027", deficit_total_old: null, deficit_total_new: 300, deficit_total_gap: null, deficit_total_change: null });
    expect(rows[0].deficit_total_gap).toEqual([100, 110]);
  });

  it("falls back to the deficit for an unknown measure", () => {
    expect(measureSeries(file, "nope").map((x) => x.id)).toEqual(["deficit_total"]);
  });
});
