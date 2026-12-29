import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { bandBaseline, zChipText, zOf } from "../components/dials/dialScale";
import { readHeatmap } from "./dataContract";
import { formatZ } from "./deviation";

const row = (over) =>
  readHeatmap({
    groups: [{ id: "g", rows: [{ series: "s", baseline: { mean: 0.85, sd: 0.8407, sd_floor: null }, latest: { period: "2026-10", value: -0.2, z: -1.25 }, cells: [{ period: "2026-10", value: -0.2, z: -1.25 }], ...over }] }],
  }).groups[0].rows[0];

describe("a heat-map row's distance from its average", () => {
  it("is rounded once: -1.249 prints as 1.2, as on the dial, not 1.3 from the file's -1.25", () => {
    const dial = zOf(-0.2, bandBaseline([{ kind: "baseline_band", value: 0.85, low: 0.0093, high: 1.6907 }]));
    expect(zChipText(dial)).toBe("1.2 SD below 2016-19 avg");
    expect(formatZ(row().latest.z)).toBe("−1.2");
    expect(formatZ(row().cells[0].z)).toBe("−1.2");
  });

  it("uses the SD floor", () => {
    const z = row({ baseline: { mean: 0, sd: 0.1, sd_floor: 0.5 }, latest: { period: "2026-10", value: 1.124, z: 2.25 } }).latest.z;
    expect(z).toBeCloseTo(2.248);
  });

  it("keeps the file's z where there is none, or its value and baseline do not give it", () => {
    expect(row({ latest: { period: "2026-10", value: 1, z: null } }).latest.z).toBeNull();
    expect(row({ baseline: null }).latest.z).toBe(-1.25);
    expect(row({ latest: { period: "2026-10", value: 5, z: 1 } }).latest.z).toBe(1);
  });

  it.each(["uk", "us"])("prints the same distance as each %s dial of the same series and period", (country) => {
    const read = (path) => JSON.parse(readFileSync(resolve(__dirname, `../../public/data/${country}/${path}`), "utf8"));
    const rows = (country === "us" ? ["prices", "jobs", "growth"] : ["prices", "jobs", "pay", "growth"]).flatMap((tab) => readHeatmap(read(`heatmap/${tab}.json`)).groups.flatMap((g) => g.rows));
    let compared = 0;
    for (const dial of read("dials.json").dials) {
      const match = rows.find((r) => r.series === dial.series && r.latest?.value === dial.value);
      const base = bandBaseline(dial.references);
      if (!match || !base || match.latest.z == null) continue;
      compared += 1;
      expect([dial.id, formatZ(match.latest.z)]).toEqual([dial.id, formatZ(zOf(dial.value, base))]);
    }
    expect(compared).toBeGreaterThan(0);
  });
});
