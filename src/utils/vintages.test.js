import { describe, expect, it } from "vitest";
import { readVintages } from "./dataContract";
import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { followingPeriodStart, forecastDifferences, levelHeadline, vintageRows, vintageStarts, vintagesHeadline, vintagesInRange, vintagesMethod, yearSoFar } from "./vintages";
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

  it("writes one short, neutral headline with the average size of the gaps", () => {
    const text = vintagesHeadline(file, { measure: "CPI inflation" });
    expect(text).toMatch(/^OBR forecasts of next year's CPI inflation have been off by \d+\.\d points on average since 2010\.$/);
    expect(text.split(/\s+/).length).toBeLessThanOrEqual(17);
    expect(text).not.toMatch(/[()]|wrong|error|miss/i);
    expect(vintagesHeadline(file, { measure: "CPI inflation", range: "last10" })).toMatch(/^The last \d+ OBR forecasts of next year's CPI inflation were off by [\d.]+ points on average\.$/);
    expect(vintagesHeadline(file, { measure: "CPI inflation", range: "all" })).toMatch(/^Official forecasts of next year's CPI inflation have been off by [\d.]+ points on average since \d{4}\.$/);
    // The definition is in About this chart
    expect(vintagesMethod(file)).toMatch(/^The headline is the average size of the gap between each of the \d+ OBR forecasts since June 2010 for the next calendar year and the latest estimate for that year, leaving out 2020 and 2021\.$/);
  });

  it("starts every line on the year before its first forecast year, from today's outturn when the file gives no base", () => {
    const shown = vintagesInRange(file.vintages, "last10");
    const rows = vintageRows(file, shown);
    const latest = shown.at(-1);
    const year = Number(latest.id.slice(0, 4));
    const before = rows.find((r) => Number(r.period) === year - 1);
    // The fixture has no base: the line starts on the outturn
    expect(before[latest.id]).toBe(before.outturn);
    expect(rows.find((r) => Number(r.period) === year - 2)?.[latest.id] ?? null).toBeNull();
    expect(rows.find((r) => Number(r.period) === year)[latest.id]).not.toBeNull();
  });

  it("prefers the forecaster's own estimate of the base year when the vintage gives one", () => {
    const v = { id: "2026-10", label: "October 2026", publisher: "OBR", values: [{ period: "2025", value: 3.4 }, { period: "2026", value: 3.1 }, { period: "2027", value: 2.5 }], base: { period: "2025", value: 3.4 } };
    const own = { ...file, vintages: [v] };
    expect(vintageStarts(own, [v]).get(v.id)).toEqual({ period: "2025", value: 3.4, from: "base" });
    const rows = vintageRows(own, [v]);
    expect(rows.find((r) => r.period === "2025")[v.id]).toBe(3.4);
  });

  it("trims the rows to the periods with something drawn", () => {
    const rows = vintageRows(file, vintagesInRange(file.vintages, "since2010"));
    const keys = Object.keys(rows[0]).filter((k) => k !== "period");
    expect(keys.some((k) => rows[0][k] != null)).toBe(true);
    expect(keys.some((k) => rows.at(-1)[k] != null)).toBe(true);
  });
});

describe("every vintages file", () => {
  const dir = resolve(__dirname, "../../public/data/uk/vintages");
  const files = readdirSync(dir).filter((name) => name.endsWith(".json"));
  const loaded = [
    ...files.map((name) => [`public ${name}`, readVintages(JSON.parse(readFileSync(resolve(dir, name), "utf8")))]),
    ...["cpi", "gdp", "gdp_level"].map((name) => [`fixture ${name}`, readVintages(fixture(`vintages/${name}.json`))]),
  ];

  it.each(loaded)("%s: each line's first point is an outturn or the vintage's own base", (_, data) => {
    for (const range of ["since2010", "last10", "all"]) {
      const shown = vintagesInRange(data.vintages, range);
      const rows = vintageRows(data, shown);
      for (const v of shown.slice(-12)) {
        const first = rows.find((r) => r[v.id] != null);
        if (!first) continue;
        const isBase = v.base && v.base.period === first.period && v.base.value === first[v.id];
        const isOutturn = first.outturn != null && Math.abs(first.outturn - first[v.id]) < 0.05 * Math.max(1, Math.abs(first.outturn) / 100);
        expect(isBase || isOutturn, `${v.id} starts at ${first.period} on ${first[v.id]}`).toBe(true);
      }
      // The latest line always leaves from the year before its first forecast year
      const latest = shown.at(-1);
      const first = rows.find((r) => r[latest.id] != null);
      expect(first).toBeDefined();
      expect(Boolean((latest.base && latest.base.period === first.period) || first.outturn === first[latest.id] || latest.anchor_year != null)).toBe(true);
    }
  });

  it.each(loaded.filter(([name]) => name.startsWith("public")))("%s: the headline's number matches the pipeline's own summary", (_, data) => {
    if (!data.summary?.mean_abs_difference) return;
    const { meanAbs, count } = forecastDifferences(data);
    if (data.unit === "gbp_bn" && data.variable === "gdp_level") return;
    expect(count).toBe(data.summary.n_forecasts);
    expect(meanAbs).toBeCloseTo(data.summary.mean_abs_difference, 2);
  });

  it("writes the level headline as a share of today's estimate", () => {
    const level = { period_type: "calendar_year", unit: "gbp_bn", outturn: [{ period: "2012", value: 100 }], vintages: [{ id: "2011-03", label: "March 2011", values: [{ period: "2012", value: 102 }] }] };
    expect(levelHeadline(level, { measure: "real GDP" })).toBe("OBR forecasts of next year's real GDP level have been off by 2.0% on average since 2011.");
  });
});

describe("the year so far", () => {
  const months = (year, list) => list.map((value, i) => ({ period: `${year}-${String(i + 1).padStart(2, "0")}`, value }));
  const outturnTo = (year) => [{ period: String(year - 1), value: 1 }, { period: String(year), value: 2 }];

  it("takes CPI from the average index over the months so far, on the same months a year earlier", () => {
    const series = { observations: [...months(2025, Array(12).fill(100)), ...months(2026, Array(10).fill(103))] };
    const point = yearSoFar({ variable: "cpi", period_type: "calendar_year", outturn: outturnTo(2025) }, series);
    expect(point.period).toBe("2026");
    expect(point.value).toBeCloseTo(3, 6);
    expect(point.label).toBe("2026 so far, January to October");
  });

  it("averages unemployment over the calendar quarters so far (windows dated by their middle month)", () => {
    const series = { observations: months(2026, [4.9, 5.0, 4.9, 4.9, 4.9, 4.9, 4.7, 4.6, 4.7]) };
    const point = yearSoFar({ variable: "unemployment", period_type: "calendar_year", outturn: outturnTo(2025) }, series);
    expect(point.value).toBeCloseTo((5.0 + 4.9 + 4.6) / 3, 6);
    expect(point.months).toBe("January to September");
  });

  it("takes GDP growth from the quarters so far on the same quarters a year earlier, and none for a full year or borrowing", () => {
    const q = (year, list) => list.map((value, i) => ({ period: `${year}-Q${i + 1}`, value }));
    const series = { observations: [...q(2025, [100, 100, 100, 100]), ...q(2026, [101, 102, 103])] };
    const gdp = { variable: "gdp", period_type: "calendar_year", outturn: outturnTo(2025) };
    expect(yearSoFar(gdp, series).value).toBeCloseTo(2, 6);
    expect(yearSoFar({ ...gdp, variable: "gdp_level" }, series).value).toBeCloseTo((102 * 4) / 1000, 6);
    expect(yearSoFar({ ...gdp, outturn: outturnTo(2026) }, series)).toBeNull();
    expect(yearSoFar({ variable: "psnb", period_type: "fiscal_year", outturn: [] }, series)).toBeNull();
  });

  it("joins the year so far to the last outturn as its own line", () => {
    const rows = vintageRows(file, vintagesInRange(file.vintages, "last10"), { soFar: { period: "2026", value: 3.2 } });
    const last = file.outturn.filter((o) => o.value != null).at(-1);
    expect(rows.find((r) => r.period === last.period).soFar).toBe(last.value);
    expect(rows.find((r) => r.period === "2026").soFar).toBe(3.2);
    expect(rows.find((r) => r.period === "2026").outturn).toBeNull();
  });
});

describe("a level path", () => {
  it("starts at its anchor year, on the outturn it was built from", () => {
    const file = readVintages(fixture("vintages/gdp_level.json"));
    for (const v of file.vintages.filter((x) => x.anchor_year != null).slice(-12)) {
      const rows = vintageRows(file, [v]);
      const anchor = rows.find((r) => Number(r.period) === Number(v.anchor_year));
      expect(anchor[v.id]).not.toBeNull();
      // The anchor point is today's estimate of that year, so the path joins the outturn
      expect(anchor[v.id]).toBeCloseTo(anchor.outturn, 1);
      const before = rows.find((r) => Number(r.period) === Number(v.anchor_year) - 1);
      if (before) expect(before[v.id]).toBeNull();
    }
  });
});
