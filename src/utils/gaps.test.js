import { describe, expect, it } from "vitest";
import { fillPeriods, gapCaveats, gapLabel, gapNote, gapRuns, nextPeriod, withBridges } from "./gaps";
import { US } from "../countries/us";
import { UK } from "../countries/uk";

describe("gaps", () => {
  it("steps months and quarters", () => {
    expect(nextPeriod("2025-12")).toBe("2026-01");
    expect(nextPeriod("2025-Q4")).toBe("2026-Q1");
    expect(nextPeriod("2025")).toBeNull();
  });

  it("adds a missing month as an empty row and leaves mixed rows alone", () => {
    const rows = fillPeriods([{ period: "2025-09", a: 1 }, { period: "2025-11", a: 2 }]);
    expect(rows.map((r) => r.period)).toEqual(["2025-09", "2025-10", "2025-11"]);
    expect(rows[1].a).toBeUndefined();
    const mixed = [{ period: "2025-09" }, { period: "2025-Q4" }];
    expect(fillPeriods(mixed)).toBe(mixed);
  });

  it("joins a break with its own connector and nothing else", () => {
    const rows = fillPeriods([{ period: "2025-08", a: 1 }, { period: "2025-09", a: 2 }, { period: "2025-11", a: 4 }]);
    expect(gapRuns(rows, "a")).toEqual([{ before: 1, after: 3, periods: ["2025-10"] }]);
    const out = withBridges(rows, [{ key: "a" }]);
    expect(out.rows.map((r) => r.a__gap0 ?? null)).toEqual([null, 2, null, 4]);
    expect(out.periods).toEqual(["2025-10"]);
    // Leading and trailing empty rows are not breaks
    expect(gapRuns([{ period: "2025-01" }, { period: "2025-02", a: 1 }, { period: "2025-03", a: 2 }, { period: "2025-04" }], "a")).toEqual([]);
  });

  it("explains a break from the country's list, once per chart", () => {
    expect(gapLabel(["2025-10"], US)).toBe("No Oct 2025 data: government shutdown");
    expect(gapLabel(["2025-10", "2026-10"], US)).toMatch(/so no Oct 2026 change/);
    expect(gapNote("2025-10", US)).toMatch(/shutdown/);
    expect(gapCaveats(["2025-10", "2026-10"], US)).toHaveLength(2);
    expect(gapLabel(["2019-03"], UK)).toBe("No data for Mar 2019");
    expect(gapLabel([], US)).toBeNull();
  });
});
