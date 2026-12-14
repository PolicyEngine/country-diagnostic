import { describe, expect, it } from "vitest";
import { buildChartCsv, fiscalYear, formatCsvNumber, unpublishedCsv } from "./chartCsv";

/** Lines of a CSV, without the byte-order mark and final line break. */
const lines = (text) => text.replace(/^﻿/, "").replace(/\r\n$/, "").split("\r\n");

describe("chart CSV downloads", () => {
  it("start with a title line, a units and source line, then the header", () => {
    const text = buildChartCsv({
      title: "A chart",
      units: "£bn",
      source: "Somewhere",
      columns: [
        { key: "label", label: "Label" },
        { key: "value", label: "Value", decimals: 1 },
      ],
      rows: [{ label: "One", value: 1.26 }],
    });
    expect(text.startsWith("﻿")).toBe(true);
    expect(lines(text)).toEqual([
      "# A chart",
      "# Units: £bn | Source: Somewhere",
      "Label,Value",
      "One,1.3",
    ]);
  });

  it("quote fields that hold commas and leave missing values blank", () => {
    const text = buildChartCsv({
      title: "Comma, in title",
      units: "x",
      columns: [
        { key: "name", label: "Name, full" },
        { key: "value", label: "Value", decimals: 2 },
      ],
      rows: [{ name: "Smith, J", value: null }],
    });
    const [title, , header, row] = lines(text);
    expect(title).toBe('"# Comma, in title"');
    expect(header).toBe('"Name, full",Value');
    expect(row).toBe('"Smith, J",');
  });

  it("round away floating-point noise and never print -0", () => {
    expect(formatCsvNumber(0.1 + 0.2, 4)).toBe("0.3");
    expect(formatCsvNumber(-0.00001, 2)).toBe("0");
    expect(formatCsvNumber(12345.678, 0)).toBe("12346");
    expect(formatCsvNumber(undefined)).toBe("");
    expect(formatCsvNumber("")).toBe("");
    expect(formatCsvNumber(" ")).toBe("");
  });

  it("label fiscal years", () => {
    expect(fiscalYear(2029)).toBe("2029-30");
    expect(fiscalYear("2030")).toBe("2030-31");
  });

});

describe("periods not yet published", () => {
  it("give a CSV its header and a not-published line, and no rows", () => {
    const text = unpublishedCsv(
      buildChartCsv({
        title: "CPI 12-month rate",
        units: "%",
        source: "ONS",
        columns: [
          { key: "period", label: "Period" },
          { key: "value", label: "Value" },
        ],
        rows: [{ period: "2026-11", value: 3.5 }],
      }),
    );
    expect(lines(text)).toEqual(["# CPI 12-month rate", "# Units: % | Source: ONS", "Period,Value", "# Not yet published"]);
  });
});
