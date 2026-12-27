import { describe, expect, it } from "vitest";
import { changeTag, changeUnit, formatValue, labelWithTag, spreadUnit, unitWords, usSpelling } from "./values";

describe("usSpelling", () => {
  it("writes the US page's words in American spelling and leaves names and other pages alone", () => {
    expect(usSpelling("Colours show per cent; not coloured. Paid licence.", "us")).toBe("Colors show percent; not colored. Paid license.");
    expect(usSpelling("A judgement (grey), least moved by ageing", "us")).toBe("A judgment (gray), least moved by aging");
    expect(usSpelling("Open Government Licence v3.0", "us")).toBe("Open Government Licence v3.0");
    expect(usSpelling("Colours show per cent", "uk")).toBe("Colours show per cent");
  });
});

describe("a 12-month change in a rate", () => {
  const unit = changeUnit("change_12m", "percent");

  it("prints signed, in points, and a change that rounds to none with no sign", () => {
    expect([0.9575, -0.25, 0, -0.001].map((v) => formatValue(v, unit, { decimals: 2 }))).toEqual(["+0.96 pts", "−0.25 pts", "0.00 pts", "0.00 pts"]);
    expect(formatValue(0.5, spreadUnit(unit), { decimals: 2 })).toBe("0.50 pts");
    expect(unitWords(unit)).toBe("percentage points");
  });

  it("keeps a count's unit and gains its sign; any other transform keeps its unit", () => {
    expect(formatValue(-121, changeUnit("change_12m", "thousands"))).toBe("−121,000");
    expect(formatValue(121, changeUnit("change_12m", "thousands"))).toBe("+121,000");
    expect(changeUnit("level", "percent")).toBe("percent");
  });
});

describe("changeTag", () => {
  it("tags changes in rates, and yearly percentage changes in counts and amounts", () => {
    expect(changeTag("change_12m", "percent")).toBe("12-month change");
    expect(changeTag("pct_change_12m", "thousands_saar")).toBe("12-month change");
    expect(changeTag("pct_change_12m", "gbp_m")).toBe("12-month change");
    expect(changeTag("pct_change_4q", "count")).toBe("4-quarter change");
  });

  it("leaves price indexes, pay and levels alone", () => {
    expect(changeTag("pct_change_12m", "index")).toBeNull();
    expect(changeTag("pct_change_12m", "dollars")).toBeNull();
    expect(changeTag("level", "thousands")).toBeNull();
    expect(changeTag("pct_change_12m", undefined)).toBeNull();
  });
});

describe("labelWithTag", () => {
  it("adds the row's tag unless the label already names a change", () => {
    expect(labelWithTag("Effective federal funds rate (monthly average)", "12-month change")).toBe("Effective federal funds rate (monthly average), 12-month change");
    expect(labelWithTag("Bank Rate, change on a year earlier", "12-month change")).toBe("Bank Rate, change on a year earlier");
    expect(labelWithTag("Unemployment rate", null)).toBe("Unemployment rate");
  });
});
