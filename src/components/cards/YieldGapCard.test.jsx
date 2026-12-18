import { describe, expect, it } from "vitest";
import { gapHeadline, gapRows } from "./YieldGapCard";
import { NBER_RECESSIONS } from "../../config/nberRecessions";

const s = (id, obs) => ({ id, observations: obs.map(([period, value]) => ({ period, value })) });

describe("YieldGapCard", () => {
  it("works out the gap, splits it at zero and keeps a missing month as a break", () => {
    const rows = gapRows([s("ff", [["2024-01", 5]]), s("y2", [["2024-01", 4.5], ["2024-03", 4]]), s("y10", [["2024-01", 4.2], ["2024-03", 4.3]])], { short: "y2", long: "y10" });
    expect(rows.map((r) => r.period)).toEqual(["2024-01", "2024-02", "2024-03"]);
    expect(rows[0]).toMatchObject({ gap: -0.3, above: 0, below: -0.3 });
    expect(rows[1].gap).toBeNull();
    expect(rows[2]).toMatchObject({ gap: 0.3, above: 0.3, below: 0 });
  });

  it("states the latest gap and its month, with no forecast", () => {
    const text = gapHeadline([{ period: "2026-11", gap: 0.29 }], { short: "2-year", long: "10-year" });
    expect(text).toBe("In November 2026 the 10-year yield was 0.29 percentage points above the 2-year yield.");
    expect(text).not.toMatch(/recession|predict|signal/i);
  });

  it("dates recessions peak to trough, in order", () => {
    for (const r of NBER_RECESSIONS) expect(r.peak < r.trough).toBe(true);
    expect(NBER_RECESSIONS.at(-1)).toEqual({ peak: "2020-02", trough: "2020-04" });
  });
});
