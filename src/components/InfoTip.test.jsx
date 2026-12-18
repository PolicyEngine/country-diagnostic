import { describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { TrendingDown } from "lucide-react";
import InfoTip from "./InfoTip";
import { CountryProvider } from "../utils/country";
import { sparkTrend } from "./heatmap/heatmapRows";

const ROWS = [
  ["Measure", "CPI"],
  ["Unit", "Per cent"],
  ["Last 12 months", "From 4% to 3%", TrendingDown],
  ["Note", null],
];

const open = (country) => {
  render(
    <CountryProvider country={country}>
      <InfoTip label="CPI" content={ROWS} />
    </CountryProvider>,
  );
  const button = screen.getByRole("button");
  fireEvent.mouseEnter(button.parentElement);
  return { button, tip: screen.getByRole("tooltip") };
};

describe("InfoTip", () => {
  it("draws a hidden icon before each filled term, a row's own icon first", () => {
    const { tip } = open("uk");
    expect([...tip.querySelectorAll("dt")].map((dt) => dt.textContent)).toEqual(["Measure", "Unit", "Last 12 months"]);
    expect(tip.querySelectorAll("dt svg[aria-hidden='true']")).toHaveLength(3);
    expect(tip.querySelector(".lucide-trending-down")).not.toBeNull();
  });

  it("writes Percent on the US page, in the tip and the accessible name", () => {
    const us = open("us");
    expect(us.tip).toHaveTextContent("Percent");
    expect(us.button).toHaveAccessibleName(/Unit: Percent\./);
  });

  it("keeps Per cent on the UK page", () => {
    const uk = open("uk");
    expect(uk.tip).toHaveTextContent("Per cent");
    expect(uk.button).toHaveAccessibleName(/Unit: Per cent\./);
  });
});

describe("sparkTrend", () => {
  const row = (a, b) => ({ unit: "percent", cells: [{ column: "2026-01", value: a }, { column: "2026-02", value: b }] });
  it.each([[1, 2, "up"], [2, 1, "down"], [2, 2, "flat"], [null, 2, null]])("%s to %s is %s", (a, b, want) => {
    expect(sparkTrend(row(a, b), ["2026-01", "2026-02"])).toBe(want);
  });
});
