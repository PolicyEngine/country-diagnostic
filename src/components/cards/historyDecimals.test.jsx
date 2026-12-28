// The history dialog prints a transformed series as the heat-map row or dial
// it opens from does, not with the decimals of the level in the series file.
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import HeatMap from "../heatmap/HeatMap";
import Dial from "../dials/Dial";
import SeriesHistoryDialogChart from "./SeriesHistoryDialogChart";
import { readDials } from "../../utils/dataContract";
import { DIALS } from "../../utils/views";
import { fixture, serveFixtures, stopServing } from "../../test/fixtureFetch";

// Recharts opens a tooltip only on a real layout: draw its content at one point
const hovered = vi.hoisted(() => ({ value: null }));
vi.mock("recharts", async (importOriginal) => {
  const real = await importOriginal();
  const Tooltip = ({ content }) =>
    hovered.value == null ? null : <foreignObject>{content({ active: true, label: 24322, payload: [{ dataKey: "value", name: "Row", value: hovered.value }] })}</foreignObject>;
  return { ...real, Tooltip: Object.assign(Tooltip, { displayName: "Tooltip", defaultProps: real.Tooltip.defaultProps }) };
});

const settle = async () => {
  for (let i = 0; i < 4; i += 1) await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
};

afterEach(() => {
  hovered.value = null;
  cleanup();
  stopServing();
});

/** A series file whose level has `decimals` and whose change is the last two values. */
const file = (id, decimals, values) => ({
  id,
  label: id,
  unit: "count",
  decimals,
  frequency: "M",
  transform: "pct_change_12m",
  transformed_unit: "percent",
  observations: [{ period: "2026-09", value: 30000000 }],
  transformed: values.map((value, i) => ({ period: `2026-${String(9 + i).padStart(2, "0")}`, value })),
});

const headlineOf = () => screen.getByRole("dialog").querySelector(".history-dialog-headline").textContent;
const firstRow = () => {
  const dialog = screen.getByRole("dialog");
  fireEvent.click(within(dialog).getByRole("radio", { name: "Show as table" }));
  return within(dialog).getByRole("table").querySelector("tbody tr").children[1].textContent;
};

describe("the history dialog's decimals", () => {
  it("are the heat-map row's for a change, in the headline, chart and table", async () => {
    const hpi = fixture("heatmap/money_housing.json").groups.flatMap((g) => g.rows).find((r) => r.series === "hpi");
    expect(hpi.decimals).toBe(1);
    serveFixtures({ "series/hpi.json": file("hpi", 0, [1.4, hpi.latest.value]) });
    render(<HeatMap tab="money_housing" label="Money and housing" />);
    await settle();
    const row = screen.getByRole("rowheader", { name: new RegExp(`^${hpi.label.slice(0, 20)}`) }).closest("tr");
    expect(row.querySelector("td.heatmap-latest").getAttribute("aria-label")).toContain(": 1.2%");
    fireEvent.click(row.querySelector("td.heatmap-latest"));
    await settle();
    expect(headlineOf()).toMatch(/was 1\.2% in October 2026, down from 1\.4% in September 2026\.$/);
    expect(screen.getByRole("dialog").querySelector(".history-latest-label")).toHaveTextContent("1.2% Oct 2026");
    expect(firstRow()).toBe("1.2%");
  });

  it("are the dial's for a change, not the level's three", async () => {
    const dials = readDials(fixture("dials.json"));
    serveFixtures({ "series/cpi.json": file("cpi", 3, [3.5, 3.7502]) });
    render(<Dial spec={DIALS.find((d) => d.key === "prices")} dial={{ ...dials.prices, decimals: 1 }} />);
    fireEvent.click(screen.getByRole("button", { name: /^History/ }));
    await settle();
    expect(headlineOf()).toContain("was 3.8% in October 2026, up from 3.5%");
    expect(firstRow()).toBe("3.8%");
  });
});

describe("the history dialog's tooltip", () => {
  const draw = (value, unit, decimals) => {
    hovered.value = value;
    const { container } = render(
      <SeriesHistoryDialogChart
        rows={[
          { x: 24321, period: "2026-10", value: 1 },
          { x: 24322, period: "2026-11", value },
        ]}
        unit={unit}
        decimals={decimals}
        base={null}
        target={null}
        latestZ={null}
        name="Row"
        label="Row"
        baseline={{ start: "2016-01", end: "2019-12" }}
        baselineText="2016-19"
        animate={false}
      />,
    );
    return container.querySelector(".chart-tooltip-value")?.textContent;
  };

  it("gives a fall in a count one sign, as the headline does", () => {
    expect(draw(-121, "change:thousands", 0)).toBe("−121,000");
  });

  it("prints no change as a value", () => {
    expect(draw(0, "change:percent", 2)).toBe("0.00 pts");
  });
});
