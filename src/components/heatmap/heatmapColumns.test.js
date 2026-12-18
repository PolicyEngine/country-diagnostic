import { describe, expect, it } from "vitest";
import { heatmapColumns, TILE_GAP } from "./heatmapColumns";

const sum = (c, months) => c.name + c.latest + c.average + c.trend + months * c.month;

describe("heatmapColumns", () => {
  it.each([
    ["short values, short names", 1070, 35, 180, 85],
    ["short values, long names", 1070, 35, 262, 90],
    ["wide values, long names", 1070, 46, 215, 97],
    ["wider window", 1200, 46, 215, 97],
  ])("fills the width with room round every value: %s", (_, width, value, name, latest) => {
    const c = heatmapColumns({ width, months: 12, value, name, latest });
    expect(sum(c, 12)).toBe(width);
    expect(c.scrolls).toBe(false);
    // At least 4px between the widest value and its tile's edge
    expect((c.month - TILE_GAP - (value * c.font) / 12) / 2).toBeGreaterThanOrEqual(4);
    expect((c.latest - TILE_GAP - latest) / 2).toBeGreaterThanOrEqual(4);
  });

  it("steps the months' text down before it takes room from a name", () => {
    expect(heatmapColumns({ width: 1070, months: 12, value: 35, name: 180 }).font).toBe(12);
    expect(heatmapColumns({ width: 1070, months: 12, value: 46, name: 185 }).font).toBeLessThan(12);
  });

  it("scrolls at full size where the grid does not fit", () => {
    const c = heatmapColumns({ width: 700, months: 12, value: 46, name: 260 });
    expect(c.scrolls).toBe(true);
    expect(c.font).toBe(12);
    expect(c.name).toBeLessThanOrEqual(208);
  });

  it("keeps the phone's narrow pinned columns", () => {
    const c = heatmapColumns({ width: 309, months: 12, value: 35, name: 260, latestPhone: 60, phone: true });
    expect([c.name, c.latest, c.month, c.trend]).toEqual([120, 74, 50, 65]);
  });
});
