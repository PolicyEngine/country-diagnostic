import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import HciGroupsCard from "../HciGroupsCard";
import { groupInfo, groupRows, hciCsv, hciHeadline, niceAxis, readSections, shownRows } from "./hciData";
import { serveFixtures, stopServing } from "../../../test/fixtureFetch";

const settle = async () => {
  for (let i = 0; i < 4; i += 1) await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
};

// A monthly history for one group: flat at `value`, from 2015 to September 2026
const months = (value) => {
  const out = [];
  for (let y = 2015; y <= 2026; y += 1) for (let m = 1; m <= 12; m += 1) if (y < 2026 || m <= 9) out.push({ period: `${y}-${String(m).padStart(2, "0")}`, value });
  return out;
};
const series = (id, value) => ({ id, label: id, unit: "percent", decimals: 1, frequency: "M", observations: months(value) });
const HISTORY = {
  "series/hci_all.json": series("hci_all", 3.9),
  "series/hci_decile_1.json": series("hci_decile_1", 4.1),
  "series/hci_decile_10.json": series("hci_decile_10", 3.6),
  "series/hci_private_renter.json": series("hci_private_renter", 3.9),
  "series/hci_retired.json": series("hci_retired", 3.7),
};

const card = { id: "hci", title: "Household Costs Indices", line: "x", icon: "users" };

async function show(overrides = {}) {
  serveFixtures({ ...HISTORY, ...overrides });
  render(<HciGroupsCard card={card} />);
  await settle();
}

beforeEach(() => window.history.replaceState({}, "", "/economy-tracker/uk?tab=prices"));
afterEach(() => {
  cleanup();
  stopServing();
});

const fmt = (v) => `${v.toFixed(1)}%`;

describe("HCI data helpers", () => {
  it("names every ONS group in plain words", () => {
    expect(groupInfo("Income Decile 1").label).toBe("Lowest-income tenth");
    expect(groupInfo("Income Decile 10").label).toBe("Highest-income tenth");
    expect(groupInfo("Income Decile 2").label).toBe("2nd income tenth");
    expect(groupInfo("Social and other renter").label).toBe("Social renters");
    expect(groupInfo("Mortgagor and other owner occupier").label).toBe("Mortgagors");
    expect(groupInfo("Outright owner occupier").label).toBe("Outright owners");
    expect(groupInfo("Private renter").label).toBe("Private renters");
    expect(groupInfo("Retired").label).toBe("Retired");
    expect(groupInfo("Non-Retired").label).toBe("Not retired");
    expect(groupInfo("With Children").label).toBe("With children");
    expect(groupInfo("Without Children").label).toBe("Without children");
  });

  it("computes the headline from the tenths, without claiming a tie is the fastest", () => {
    const groups = [
      { group: "All Households", value: 3.9 },
      { group: "Income Decile 1", value: 4.1 },
      { group: "Income Decile 10", value: 3.6 },
      { group: "Social and other renter", value: 4.1 },
    ];
    const { rows } = groupRows(groups);
    expect(hciHeadline(rows, "September 2026", fmt)).toBe("Household costs rose 4.1% for the lowest-income tenth and 3.6% for the highest in the year to September 2026.");
    // Without the tenths: the highest and lowest groups shown, ties named
    const housing = shownRows(rows, ["housing"]);
    expect(hciHeadline([...housing, { ...groupInfo("Retired"), value: 3.7 }], "September 2026", fmt)).toBe(
      "Household costs rose most for social renters, 4.1%, and least for retired households, 3.7%, in the year to September 2026.",
    );
  });

  it("fits the axis to the data, not from zero", () => {
    const axis = niceAxis([3.5, 3.6, 4.1]);
    expect(axis.domain).toEqual([3, 4.5]);
    expect(axis.ticks.length).toBeGreaterThanOrEqual(3);
  });

  it("reads only known sections from the address", () => {
    expect(readSections("housing,nonsense,income")).toEqual(["income", "housing"]);
    expect(readSections("")).toEqual(["income", "housing", "retirement", "children"]);
  });

  it("writes a CSV of exactly the groups shown, in the chosen measure", () => {
    const { all, rows } = groupRows([
      { group: "All Households", value: 3.9 },
      { group: "Income Decile 1", value: 4.1 },
      { group: "Retired", value: 3.7 },
    ]);
    const text = hciCsv({ title: "HCI", view: "latest", measure: "diff", period: "September 2026", rows: shownRows(rows, ["retirement"]), all, cpi: 3.5 });
    expect(text).toContain("Difference from all households, September 2026");
    expect(text).toContain("Retirement,Retired,Retired,-0.2");
    expect(text).not.toContain("Lowest-income tenth");
    expect(text).toContain("Reference,CPI");
  });
});

describe("Household Costs Indices card", () => {
  it("heads the card with a computed sentence and plain group names", async () => {
    await show();
    expect(screen.getByText("Household costs rose 4.1% for the lowest-income tenth and 3.6% for the highest in the year to September 2026.")).toBeInTheDocument();
    for (const name of ["Lowest-income tenth", "Highest-income tenth", "Social renters", "Mortgagors", "Outright owners", "Private renters", "Retired", "Not retired", "With children", "Without children"]) {
      expect(screen.getByText(name, { selector: ".row-name-text" })).toBeInTheDocument();
    }
    expect(document.body.textContent).not.toMatch(/social and other renter/i);
  });

  it("draws sections, reference lines for all households and CPI, and a provisional badge", async () => {
    await show();
    for (const label of ["Income tenth", "Housing", "Retirement", "Children"]) expect(screen.getByRole("group", { name: label })).toBeInTheDocument();
    // CPI from the cpi series' same month (September 2026: 3.5%)
    // Labelled over each column of panels
    expect(screen.getAllByText("CPI 3.5%")).toHaveLength(2);
    expect(screen.getAllByText("All households 3.9%")).toHaveLength(2);
    // The income tenths are joined; the other panels give the gap in points
    expect(screen.getByRole("group", { name: "Income tenth" }).querySelector(".hci-dots-join")).not.toBeNull();
    expect(screen.getByRole("group", { name: "Retirement" })).toHaveTextContent(/Gap0\.2 pts$/);
    expect(screen.getByLabelText("Provisional")).toHaveTextContent("P");
    // Highest and lowest marked (the three tied at 4.1% all marked)
    expect(document.querySelectorAll(".hci-dots-row.is-highest")).toHaveLength(3);
    expect(document.querySelector('.hci-dots-row.is-lowest[data-group="decile_10"]')).not.toBeNull();
    // The mortgage-interest note is in About this chart, not on the face
    expect(screen.queryByText(/mortgage interest/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /About this chart/ }));
    await settle();
    expect(screen.getByText(/include mortgage interest payments, which CPI leaves out/)).toBeInTheDocument();
  });

  it("keeps the options in the address and resets them", async () => {
    await show();
    fireEvent.click(screen.getByRole("button", { name: /^Options:/ }));
    const dialog = screen.getByRole("dialog");
    const housing = within(dialog).getByRole("button", { name: "Housing tenure" });
    expect(housing).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(housing);
    await settle();
    expect(housing).toHaveAttribute("aria-pressed", "false");
    expect(window.location.search).toContain("hci-show=income%2Cretirement%2Cchildren");
    expect(screen.queryByText("Social renters", { selector: ".row-name-text" })).toBeNull();
    fireEvent.click(within(dialog).getByRole("radio", { name: "Difference from all households" }));
    await settle();
    expect(window.location.search).toContain("hci-measure=diff");
    expect(window.location.search).toContain("tab=prices");
    // A single choice closes the panel after its slide (150ms)
    await act(() => new Promise((resolve) => setTimeout(resolve, 200)));
    expect(screen.getByRole("button", { name: /^Options:/ })).toHaveAccessibleName(/3 of 4 groups · Latest · Difference/);
    fireEvent.click(screen.getByRole("button", { name: /^Options:/ }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Reset" }));
    await settle();
    expect(window.location.search).toBe("?tab=prices");
    expect(screen.getByText("Social renters", { selector: ".row-name-text" })).toBeInTheDocument();
  });

  it("opens from the address and shows the groups over time with the baseline band", async () => {
    window.history.replaceState({}, "", "/economy-tracker/uk?tab=prices&hci-view=time&hci-show=children");
    await show();
    // Children have no history: only all households, and a caveat saying so
    expect(document.querySelector(".hci-note")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /About this chart/ }));
    expect(screen.getByText("No monthly history yet for with / without children.")).toBeInTheDocument();
    const legend = screen.getByRole("group", { name: "Household Costs Indices legend" });
    expect(within(legend).getByText("All households")).toBeInTheDocument();
    expect(within(legend).getByText("2016-19 average period")).toBeInTheDocument();
    expect(within(legend).queryByText("Lowest-income tenth")).toBeNull();
  });

  it("marks no group highest or lowest when all shown are level, and puts a value away from the all-households line", async () => {
    window.history.replaceState({}, "", "/economy-tracker/uk?tab=prices&hci-show=children");
    await show();
    // With and without children are both 3.9%
    expect(document.querySelector(".hci-dots-row.is-highest, .hci-dots-row.is-lowest")).toBeNull();
    window.history.replaceState({}, "", "/economy-tracker/uk?tab=prices");
    cleanup();
    await show();
    // The highest-income tenth (3.6%) sits left of all households (3.9%): its value is on the left
    expect(document.querySelector('[data-group="decile_10"] .hci-dots-value')).toHaveClass("is-left");
    expect(document.querySelector('[data-group="decile_1"] .hci-dots-value')).not.toHaveClass("is-left");
  });

  it("follows the selection in the table view", async () => {
    window.history.replaceState({}, "", "/economy-tracker/uk?tab=prices&hci-show=retirement");
    await show();
    fireEvent.click(screen.getByRole("radio", { name: /table/i }));
    await settle();
    const table = screen.getByRole("table");
    expect(within(table).getByText("Retired")).toBeInTheDocument();
    expect(within(table).queryByText("Lowest-income tenth")).toBeNull();
    expect(within(table).getByText("CPI")).toBeInTheDocument();
  });
});
