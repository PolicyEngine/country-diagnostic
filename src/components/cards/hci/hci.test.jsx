import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import HciGroupsCard from "../HciGroupsCard";
import { groupInfo, groupRows, hciCsv, hciHeadline, niceAxis, readSections, shownRows } from "./hciData";
import { fixture, serveFixtures, stopServing } from "../../../test/fixtureFetch";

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
    expect([1, 2, 3, 10].map((n) => groupInfo(`Income Decile ${n}`).short)).toEqual(["Lowest", "2nd", "3rd", "Highest"]);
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
    for (const name of ["Lowest", "Highest", "Social renters", "Mortgagors", "Outright owners", "Private renters", "Retired", "Not retired", "With children", "Without children"]) {
      expect(screen.getByText(name, { selector: ".row-name-text" })).toBeInTheDocument();
    }
    expect(document.body.textContent).not.toMatch(/social and other renter/i);
  });

  it("draws sections, reference lines for all households and CPI, and a provisional badge", async () => {
    await show();
    for (const label of ["Income tenth", "Housing", "Retirement", "Children"]) expect(screen.getByRole("group", { name: label })).toBeInTheDocument();
    // Each panel labels its reference lines once, short, at the lines:
    // all households from the groups file, CPI from the cpi series' same month
    const data = fixture("hci_groups.json");
    const all = data.groups.find((g) => g.group === "All Households").value;
    const cpi = fixture("series/cpi.json").observations.find((o) => o.period === data.period).value;
    expect(screen.getAllByText(`CPI ${cpi.toFixed(1)}%`)).toHaveLength(4);
    expect(screen.getAllByText(`All ${all.toFixed(1)}%`)).toHaveLength(4);
    for (const label of document.querySelectorAll(".hci-dots-ref-label")) expect(label.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
    // Each panel has its own axis under it
    expect(document.querySelectorAll(".hci-dots-section > .hci-dots-axis")).toHaveLength(4);
    // The income tenths are joined; the other panels give the gap in points
    expect(screen.getByRole("group", { name: "Income tenth" }).querySelector(".hci-dots-join")).not.toBeNull();
    const retirement = ["Retired", "Non-Retired"].map((n) => data.groups.find((g) => g.group === n).value);
    const gap = (Math.max(...retirement) - Math.min(...retirement)).toFixed(1);
    expect(screen.getByRole("group", { name: "Retirement" }).querySelector(".hci-dots-gap")).toHaveTextContent(`Gap${gap} pts`);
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

  it("marks no group highest or lowest when all shown are level, and says there is no gap", async () => {
    window.history.replaceState({}, "", "/economy-tracker/uk?tab=prices&hci-show=children");
    await show();
    // With and without children have the same rate in the fixture
    const data = fixture("hci_groups.json");
    const [withKids, without] = ["With Children", "Without Children"].map((n) => data.groups.find((g) => g.group === n).value);
    expect(withKids.toFixed(1)).toBe(without.toFixed(1));
    expect(document.querySelector(".hci-dots-row.is-highest, .hci-dots-row.is-lowest")).toBeNull();
    const gap = screen.getByRole("group", { name: "Children" }).querySelector(".hci-dots-gap");
    expect(gap).toHaveTextContent("GapNo gap");
    expect(gap.querySelector(".hci-dots-gap-line")).toBeNull();
  });

  it("labels the income tenths Lowest to Highest, each value in a column of its own", async () => {
    window.history.replaceState({}, "", "/economy-tracker/uk?tab=prices&hci-show=income");
    await show();
    const names = [...screen.getByRole("group", { name: "Income tenth" }).querySelectorAll(".row-name-text")].map((e) => e.textContent);
    expect(names).toEqual(["Lowest", "2nd", "3rd", "4th", "5th", "6th", "7th", "8th", "9th", "Highest"]);
    // A screen reader still hears the whole name
    const lowest = document.querySelector('[data-group="decile_1"]');
    expect(lowest.getAttribute("aria-label")).toMatch(/^Lowest-income tenth: /);
    // The value sits beside the track, not on it
    expect(lowest.querySelector(".hci-dots-track .hci-dots-value")).toBeNull();
    const value = fixture("hci_groups.json").groups.find((g) => g.group === "Income Decile 1").value;
    expect(lowest.querySelector(":scope > .hci-dots-value")).toHaveTextContent(`${value.toFixed(1)}%`);
  });

  it("gives the housing, retirement and children rows an icon of their own, hidden from screen readers", async () => {
    await show();
    const icons = ["mortgagor", "outright_owner", "private_renter", "social_renter", "retired", "not_retired", "with_children", "without_children"].map(
      (k) => document.querySelector(`[data-group="${k}"] .hci-dots-row-icon`),
    );
    for (const icon of icons) expect(icon).toHaveAttribute("aria-hidden", "true");
    expect(new Set(icons.map((i) => i.innerHTML)).size).toBe(icons.length);
    expect(document.querySelector('[data-group="decile_1"] .hci-dots-row-icon')).toBeNull();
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
