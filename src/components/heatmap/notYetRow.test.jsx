import { afterEach, expect, it } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import HeatMap from "./HeatMap";
import { fixture, serveFixtures, stopServing } from "../../test/fixtureFetch";

afterEach(() => {
  cleanup();
  stopServing();
});

it("promises a history only on rows that open one", async () => {
  const prices = fixture("heatmap/prices.json");
  serveFixtures({ "heatmap/prices.json": { ...prices, not_yet_available: [{ series: "retail_sales", label: "Retail sales", group: prices.groups[0].label, reason: "Needs a key" }] } });
  render(<HeatMap tab="prices" label="Prices" />);
  await act(() => new Promise((resolve) => setTimeout(resolve, 10)));
  const empty = screen.getByRole("rowheader", { name: /^Retail sales/ });
  fireEvent.focus(empty);
  fireEvent.keyDown(empty, { key: "Enter" });
  fireEvent.click(empty);
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(empty.getAttribute("aria-label")).not.toContain("history");
  expect(screen.getByRole("rowheader", { name: /^CPI, 12-month rate/ }).getAttribute("aria-label")).toContain("Press Enter for its history.");
});
