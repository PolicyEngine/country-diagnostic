import { describe, expect, it } from "vitest";
import { readVintages } from "./dataContract";
import { followingPeriodStart, forecastDifferences, vintageRows, vintagesHeadline, vintagesInRange } from "./vintages";
import { fixture } from "../test/fixtureFetch";

const file = readVintages(fixture("vintages/cpi.json"));

describe("forecast vintages", () => {
  it("shows OBR forecasts since June 2010 by default, the last 10, or all with the Treasury's", () => {
    const since = vintagesInRange(file.vintages, "since2010");
    expect(since[0].id).toBe("2010-06");
    expect(since.every((v) => v.publisher === "OBR")).toBe(true);
    expect(vintagesInRange(file.vintages, "last10")).toHaveLength(10);
    expect(vintagesInRange(file.vintages, "all")[0].publisher).toBe("HM Treasury");
  });

  it("counts the following calendar or financial year", () => {
    expect(followingPeriodStart({ id: "2026-10" }, "calendar_year")).toBe(2027);
    expect(followingPeriodStart({ id: "2026-03" }, "fiscal_year")).toBe(2026);
    expect(followingPeriodStart({ id: "2026-10" }, "fiscal_year")).toBe(2027);
  });

  it("leaves out 2020 and 2021 and years without an outturn", () => {
    const { rows, count } = forecastDifferences(file);
    expect(count).toBe(rows.length);
    for (const r of rows) {
      expect([2020, 2021]).not.toContain(Number(r.period));
      expect(r.outturn).not.toBeNull();
    }
  });

  it("writes a neutral headline with the average size of the differences", () => {
    const text = vintagesHeadline(file, { measure: "CPI inflation" });
    expect(text).toMatch(/^Across the \d+ OBR forecasts since June 2010, the forecast for CPI inflation in the following calendar year differed from the latest estimate by [\d.]+ percentage points? on average, excluding 2020 and 2021\.$/);
    expect(text).not.toMatch(/wrong|error|miss/i);
  });

  it("starts each forecast's line in the year it was published", () => {
    const shown = vintagesInRange(file.vintages, "last10");
    const rows = vintageRows(file, shown);
    const latest = shown.at(-1);
    const before = rows.find((r) => Number(r.period) === Number(latest.id.slice(0, 4)) - 1);
    expect(before[latest.id]).toBeNull();
    const from = rows.find((r) => Number(r.period) === Number(latest.id.slice(0, 4)));
    expect(from[latest.id]).not.toBeNull();
  });
});
