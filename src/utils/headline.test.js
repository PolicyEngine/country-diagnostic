import { describe, expect, it } from "vitest";
import { changeClause, dataThroughText, seriesHeadline, staleText, trendClause, verbFor } from "./headline";
import { flatThreshold, formatChange, formatValue, isFlat } from "./values";
import { columnOf, formatPeriod, formatPublisherLabel } from "./periods";

const obs = (pairs) => pairs.map(([period, value]) => ({ period, value }));

describe("the broadly flat rule", () => {
  it("uses 0.15 percentage points for rates unless the series sets its own", () => {
    expect(flatThreshold("percent")).toBe(0.15);
    expect(isFlat(3.5, 3.6, "percent")).toBe(true);
    expect(isFlat(3.5, 3.7, "percent")).toBe(false);
    expect(isFlat(3.5, 3.6, "percent", { flatThreshold: 0.05 })).toBe(false);
  });

  it("uses 1% of the level for levels", () => {
    expect(isFlat(100, 100.9, "gbp_bn", { level: 100 })).toBe(true);
    expect(isFlat(100, 101.5, "gbp_bn", { level: 100 })).toBe(false);
  });

  it("never writes a tiny move as a rise", () => {
    const text = seriesHeadline({ name: "CPI inflation", observations: obs([["2026-09", 3.5], ["2026-10", 3.6]]), unit: "percent" });
    expect(text).toBe("CPI inflation was 3.6% in October 2026, broadly flat from 3.5% in September 2026.");
    expect(changeClause({ period: "2026-10", value: 3.9 }, { period: "2026-09", value: 3.5 }, { unit: "percent" })).toBe("up from 3.5% in September 2026");
    expect(changeClause({ period: "2026-10", value: 3.1 }, { period: "2026-09", value: 3.5 }, { unit: "percent" })).toBe("down from 3.5% in September 2026");
  });

  it("states a trend in numbers", () => {
    const series = obs([["2025-10", 2.4], ["2026-04", 3.0], ["2026-10", 3.6]]);
    expect(trendClause(series, { unit: "percent", months: 12 })).toBe("up 1.2 percentage points over the 2 months to October 2026");
    expect(trendClause(obs([["2026-01", 3.6], ["2026-02", 3.65]]), { unit: "percent" })).toBe("broadly flat over the 1 month to February 2026");
  });
});

describe("Data through and stale notes", () => {
  it("names the latest period, and the earliest when series differ", () => {
    expect(dataThroughText([{ short_label: "CPI", observations: obs([["2026-10", 3.6]]) }])).toBe("Data through October 2026");
    expect(
      dataThroughText([
        { short_label: "CPI", observations: obs([["2026-10", 3.6]]) },
        { short_label: "labour market", observations: [{ period: "2026-08", value: 4.8, label: "2026 JUN-AUG" }] },
      ]),
    ).toBe("Data through October 2026; labour market June to August 2026");
    expect(dataThroughText([])).toBeNull();
  });

  it("writes a stale source as a plain grey note", () => {
    expect(staleText({ status: "stale", last_release: "2026-11-18" })).toBe("Not updated since 18 Nov 2026");
    expect(staleText({ status: "ok" })).toBeNull();
  });
});

describe("values and periods", () => {
  it("formats values and changes with a true minus sign", () => {
    expect(formatValue(-0.4, "percent")).toBe("−0.4%");
    expect(formatValue(2.1, "pp", { plus: true })).toMatch(/^\+2\.1/);
    expect(formatChange(-0.4, "percent")).toBe("0.4 percentage points");
    expect(formatChange(2.1, "gbp_bn")).toBe("£2.1 billion");
  });

  it("reads periods and the publisher's own labels", () => {
    expect(formatPeriod("2026-10")).toBe("October 2026");
    expect(formatPeriod("2026-Q3")).toBe("July to September 2026");
    expect(formatPublisherLabel("2026 JUL-SEP")).toBe("July to September 2026");
    // A window across the new year: the label's year is the end month's
    expect(formatPublisherLabel("2025 DEC-FEB")).toBe("December 2025 to February 2026");
    expect(formatPublisherLabel("Sep-2026 [p]")).toBe("September 2026 (provisional)");
    expect(formatPublisherLabel("Nov-26")).toBe("November 2026");
    expect(formatPublisherLabel("30 Nov 2026")).toBe("30 Nov 2026");
  });

  it("puts a value under the month its window ends in", () => {
    expect(columnOf({ period: "2026-Q3" })).toBe("2026-09");
    expect(columnOf({ period: "2026-08" }, "middle_month_of_rolling_quarter")).toBe("2026-09");
    expect(columnOf({ period: "2026-08", column: "2026-10" }, "middle_month_of_rolling_quarter")).toBe("2026-10");
    expect(columnOf({ period: "2026-08" })).toBe("2026-08");
  });
});

describe("verbFor", () => {
  it("agrees the verb with the measure's head noun", () => {
    for (const name of ["CPI inflation", "The number of payrolled employees", "Retail sales volume growth", "Vacancies per unemployed person", "Public sector net debt excluding the Bank of England", "HCI all households", "Services", "Borrowing so far this year"]) {
      expect(verbFor(name), name).toBe("was");
    }
    for (const name of ["House prices", "Retail sales", "Company insolvencies", "Income tax receipts", "Mortgage approvals", "Net financial liabilities"]) {
      expect(verbFor(name), name).toBe("were");
    }
  });

  it("writes a plural label with were in the headline", () => {
    const observations = [
      { period: "2026-09", value: 1.2 },
      { period: "2026-10", value: 1.9 },
    ];
    expect(seriesHeadline({ name: "House prices", observations, unit: "percent" })).toMatch(/^House prices were 1\.9% in October 2026/);
  });
});

describe("dateWord", () => {
  it("says on for a single day and in for a period", async () => {
    const { dateWord } = await import("./headline");
    expect(dateWord("30 Nov 2026")).toBe("on 30 Nov 2026");
    expect(dateWord("October 2026")).toBe("in October 2026");
    expect(dateWord("July to September 2026")).toBe("in July to September 2026");
  });
});
