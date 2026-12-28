import { afterEach, describe, expect, it } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import SeriesCard from "./SeriesCard";
import GroupsCard from "./GroupsCard";
import HciGroupsCard, { groupName } from "./HciGroupsCard";
import { BorrowingYearToDate, ForecastComparisonTable, fytdHeadline } from "./PublicFinanceCards";
import { RegistryContext } from "../../utils/registryContext";
import { ExampleFamily, FiscalDragCounts, FiscalDragThresholds, TripleLockNow, UpratingHistory, UpratingNow, riseCounts } from "./HouseholdCards";
import { FAIL, serveFixtures, stopServing } from "../../test/fixtureFetch";

const settle = async () => {
  for (let i = 0; i < 3; i += 1) await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
};

async function show(element, overrides) {
  serveFixtures(overrides);
  render(element);
  await settle();
}

afterEach(() => {
  cleanup();
  stopServing();
});

describe("series cards", () => {
  const card = { id: "prices-cpi", title: "CPI, CPIH and RPI", line: "x", kind: "series", series: ["cpi", "cpih", "rpi"], name: "CPI inflation", target: { value: 2, label: "2% target" }, subtitle: "12-month rates." };

  it("heads the card with a sentence computed from the data; its caveat and dates in About this chart", async () => {
    await show(<SeriesCard card={card} />);
    expect(screen.getByText("CPI inflation was 3.6% in October 2026, broadly flat from 3.5% in September 2026.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /About this chart/ }));
    await settle();
    expect(screen.getByText("12-month rates.")).toBeInTheDocument();
    expect(screen.getByText(/Data through October 2026/)).toBeInTheDocument();
  });

  it("marks a stale source in grey words, not colour", async () => {
    await show(<SeriesCard card={card} />);
    expect(document.querySelector(".date-tags .is-late")).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /About this chart/ }));
    await settle();
    expect(screen.getAllByText(/Not updated since 15 Oct 2026/).length).toBeGreaterThan(0);
  });

  it("waits quietly when none of its files are published", async () => {
    await show(<SeriesCard card={{ ...card, series: ["nope"] }} />);
    expect(screen.getByText("Coming soon")).toBeInTheDocument();
  });

  it("words a level set in advance as is, and mentions no shaded average for a series without one", async () => {
    const cap = {
      id: "ofgem_cap",
      label: "Energy price cap in full",
      short_label: "Energy price cap",
      unit: "gbp",
      decimals: 0,
      frequency: "Q",
      notes: ["Use read from the file."],
      observations: [
        { period: "2026-Q4", value: 1723.36, label: "2026 OCT-DEC" },
        { period: "2027-Q1", value: 2166.36, label: "2027 JAN-MAR" },
      ],
    };
    const spec = { id: "cap", title: "Energy price cap", line: "x", series: ["ofgem_cap"], name: "The energy price cap for typical use", verb: "is", caveats: ["Not the total bill."] };
    await show(<SeriesCard card={spec} />, { "series/ofgem_cap.json": cap });
    expect(screen.getByText("The energy price cap for typical use is £2,166 in January to March 2027, up from £1,723.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /About this chart/ }));
    await settle();
    expect(screen.getByText("Not the total bill.")).toBeInTheDocument();
    expect(screen.getByText("Use read from the file.")).toBeInTheDocument();
    expect(screen.queryByText(/The shaded years are/)).toBeNull();
  });

  it("shows each group's latest rate", async () => {
    await show(<GroupsCard card={{ id: "hci", title: "Household Costs Indices", series: "hci_decile", line: "x" }} />);
    expect(screen.getByText("In July to September 2026, the 12-month rate ranged from 3.2% to 4.3% across groups.")).toBeInTheDocument();
  });

  it("puts different kinds of group in panels of their own, against the card's base", async () => {
    const one = (id, short_label, value) => ({ id, label: id, short_label, unit: "percent", decimals: 1, frequency: "M", observations: [{ period: "2026-11", value }] });
    const sections = [
      { key: "index", label: "Price index", series: ["a", "b"] },
      { key: "region", label: "Census region", series: ["c"] },
    ];
    await show(<GroupsCard card={{ id: "g", title: "Groups", series: ["a", "b", "c"], base: "a", sections, line: "x" }} />, {
      "series/a.json": one("a", "CPI-U", 3.65),
      "series/b.json": one("b", "Chained", 3.52),
      "series/c.json": one("c", "West", 3.2),
    });
    const index = screen.getByRole("group", { name: "Price index" });
    expect(index).toHaveTextContent("Chained");
    expect(index.querySelector(".hci-dots-gap")).toHaveTextContent("Gap0.2 pts");
    expect(index).not.toHaveTextContent("West");
    expect(screen.getByRole("group", { name: "Census region" })).toHaveTextContent("West");
  });
});

describe("Household Costs Indices by group", () => {
  it("reads hci_groups.json and heads the card with the tenths' rates", async () => {
    await show(<HciGroupsCard card={{ id: "hci", title: "Household Costs Indices", line: "x" }} />);
    expect(screen.getByText("Household costs rose 4.1% for the lowest-income tenth and 3.6% for the highest in the year to September 2026.")).toBeInTheDocument();
    expect(screen.getByText("Social renters", { selector: ".row-name-text" })).toBeInTheDocument();
  });

  it("puts ONS group names in sentence case", () => {
    expect(groupName("Income Decile 1")).toBe("Income decile 1");
    expect(groupName("Non-Retired")).toBe("Non-retired");
  });
});

describe("public finance cards", () => {
  it("compares borrowing so far this year with the same months last year", async () => {
    await show(<BorrowingYearToDate card={{ id: "fytd", title: "Borrowing so far this year", series: "psnb", line: "x" }} />);
    expect(screen.getByText(/^Borrowing from April to October 2026 was £[\d.]+bn, £[\d.]+bn more than a year earlier\.$/)).toBeInTheDocument();
  });

  it("calls a change under 1% about the same", () => {
    const rows = [{ month: "Apr", 2025: 100, 2026: 100.5 }];
    expect(fytdHeadline(rows, [2025, 2026], "April 2026")).toBe("Borrowing from April to April 2026 was £100.5bn, about the same as a year earlier.");
  });

  it("shows a failed forecast table as an error", async () => {
    await show(<ForecastComparisonTable card={{ id: "o", title: "Outturn against the OBR forecast", line: "x" }} />, { "obr_comparison.json": FAIL, "dials.json": FAIL });
    expect(screen.getByText("Not loaded")).toBeInTheDocument();
  });
});

describe("household cards", () => {
  it("shows September CPI and the uprating it sets, with its state", async () => {
    await show(<UpratingNow card={{ id: "u", title: "September CPI and the uprating it sets", line: "x" }} />);
    expect(document.querySelector(".uk-hero")).toHaveTextContent(/^3\.5%Most working-age and disability benefits rise from April 2027, set by CPI inflation for September 2026\.Announced/);
  });

  it("names the triple lock input that set the rise", async () => {
    await show(<TripleLockNow card={{ id: "t", title: "This April's State Pension rise", line: "x" }} />);
    expect(document.querySelector(".uk-hero")).toHaveTextContent(/^3\.9%The State Pension rises from April 2027, set by earnings growth\./);
    expect(document.querySelector(".uk-lane.is-winner")).toHaveTextContent(/Earnings growth.*sets the rise/);
  });

  it("describes the triple lock's earnings input as DWP uses it, in About this chart", async () => {
    await show(<TripleLockNow card={{ id: "t", title: "This April's State Pension rise", line: "x" }} />);
    fireEvent.click(screen.getByRole("button", { name: /About this chart/ }));
    await settle();
    expect(screen.getByText(/for May to July, as published in ONS's October release\. DWP uses these figures\./)).toBeInTheDocument();
    expect(screen.getByText(/April 2028: on the latest readings, not the inputs/)).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/first published in September/);
  });

  it("says in one quiet line, not an empty card each, that fiscal drag is pending", async () => {
    const c = { id: "f", title: "Extra taxpayers", line: "Income taxpayers under frozen thresholds." };
    await show(
      <>
        <FiscalDragThresholds card={{ ...c, id: "t" }} />
        <FiscalDragCounts card={c} />
      </>,
    );
    expect(document.querySelectorAll(".quiet-note")).toHaveLength(1);
    expect(document.querySelector(".card-state, .ls-card")).toBeNull();
  });

  const thresholdRow = (year, earnings, months, inForce = true) => ({
    year,
    personal_allowance: 100,
    higher_rate: 100,
    earnings_index: earnings,
    personal_allowance_gbp: 1000,
    higher_rate_gbp: 4000,
    earnings_gbp_week: earnings == null ? null : earnings * 5,
    earnings_months: months,
    in_force: inForce,
  });
  const partialFile = {
    status: "partial",
    tax_year: "2023-24",
    thresholds: [thresholdRow("2021-22", 100, 12), thresholdRow("2022-23", 110, 12), thresholdRow("2023-24", 115, 6), thresholdRow("2024-25", null, 0, false)],
    counterfactual_thresholds: {
      tax_year: "2023-24",
      personal_allowance_gbp: 1250,
      higher_rate_gbp: 5000,
      by_year: [
        { year: "2021-22", personal_allowance_gbp: 1000, higher_rate_gbp: 4000 },
        { year: "2022-23", personal_allowance_gbp: 1100, higher_rate_gbp: 4400 },
        { year: "2023-24", personal_allowance_gbp: 1250, higher_rate_gbp: 5000 },
      ],
    },
    extra: null,
  };
  const pair = (
    <>
      <FiscalDragThresholds card={{ id: "t", title: "Income tax thresholds against average earnings", line: "x" }} />
      <FiscalDragCounts card={{ id: "f", title: "Extra taxpayers", line: "x" }} />
    </>
  );

  it("shows the thresholds in full from a partial file, the counts as one quiet line", async () => {
    await show(pair, { "fiscal_drag.json": partialFile });
    // 1 - 1000 / 1250, from the fixture
    expect(screen.getByText("20%")).toBeInTheDocument();
    expect(screen.getByText(/lost to prices by 2023-24/)).toBeInTheDocument();
    expect(document.querySelectorAll(".quiet-note")).toHaveLength(1);
    expect(screen.getByText(/will come later from PolicyEngine UK/)).toBeInTheDocument();
    expect(screen.queryByText("Not loaded")).toBeNull();
    expect(document.querySelector(".card-state")).toBeNull();
    // The legislated years are named as plans, not outturn
    fireEvent.click(screen.getAllByRole("button", { name: /About this chart/ })[0]);
    expect(screen.getByText(/From 2024-25 the thresholds are as frozen in law, not yet in force/)).toBeInTheDocument();
  });

  it("shows the counts once the estimate is ready", async () => {
    await show(pair, { "fiscal_drag.json": { ...partialFile, status: "ready", extra: { taxpayers: 2000000, higher_rate_taxpayers: 1000000 } } });
    expect(document.querySelector(".quiet-note")).toBeNull();
    expect(screen.getByText("Extra income taxpayers")).toBeInTheDocument();
    expect(screen.getByText("20%")).toBeInTheDocument();
  });

  it("shows a failed fiscal drag file as an error, never coming soon", async () => {
    await show(<FiscalDragCounts card={{ id: "f", title: "Extra taxpayers", line: "Income taxpayers." }} />, { "fiscal_drag.json": FAIL });
    expect(screen.getByText("Not loaded")).toBeInTheDocument();
    expect(screen.queryByText("Coming soon")).toBeNull();
    expect(screen.queryByText(/coming soon/i)).toBeNull();
  });

  it("draws September CPI against the actual Universal Credit and State Pension rises", async () => {
    await show(<UpratingHistory card={{ id: "h", title: "September CPI and the April uprating", line: "x" }} />);
    expect(screen.getByText("UC rose with September CPI in 6 of the last 12 years; it was frozen in 2016-19 and rose faster in 2026 and 2027.")).toBeInTheDocument();
    // The years' notes are in the table view, not under the chart
    expect(document.querySelector(".figure-notes")).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: /table/i }));
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
    expect(screen.getByRole("rowheader", { name: "2027 (proposed)" })).toBeInTheDocument();
    expect(screen.getAllByRole("cell", { name: /Working-age benefits, including the UC standard allowance, were frozen\./ }).length).toBe(4);
  });
});

describe("riseCounts", () => {
  it("counts years a rise matched, was frozen below, or exceeded September CPI", () => {
    const history = [
      { year: "2016", september_cpi: -0.1, rise: 0 },
      { year: "2017", september_cpi: 1, rise: 0 },
      { year: "2020", september_cpi: 1.7, rise: 1.7 },
      { year: "2026", september_cpi: 3.8, rise: 6.19 },
    ];
    const c = riseCounts(history, "rise");
    expect([c.n, c.same.length, c.frozen.length, c.above.length]).toEqual([4, 1, 2, 1]);
  });
});

describe("example family and fiscal drag details", () => {
  it("shows the rent against the Local Housing Allowance cap and the amount not covered", async () => {
    await show(<ExampleFamily card={{ id: "fam", title: "An example family", line: "x" }} />);
    expect(screen.getByText("Cap £775, Leeds, 2 bedrooms")).toBeInTheDocument();
    expect(screen.getByText("Rent £950 a month")).toBeInTheDocument();
    expect(screen.getByText("£175 a month")).toBeInTheDocument();
  });

  it("labels a partial year of earnings once fiscal drag has data", async () => {
    const overrides = {
      "fiscal_drag.json": {
        status: "ready",
        tax_year: "2026-27",
        thresholds: [
          { year: "2025-26", personal_allowance: 100, higher_rate: 100, earnings_index: 118, personal_allowance_gbp: 12570, higher_rate_gbp: 50270, earnings_gbp_week: 720, earnings_months: 12 },
          { year: "2026-27", personal_allowance: 100, higher_rate: 100, earnings_index: 122, personal_allowance_gbp: 12570, higher_rate_gbp: 50270, earnings_gbp_week: 745, earnings_months: 7 },
        ],
        extra: { taxpayers: 4000000, higher_rate_taxpayers: 3000000 },
      },
    };
    await show(<FiscalDragThresholds card={{ id: "fd", title: "Thresholds against earnings", line: "x" }} />, overrides);
    // A caveat behind "About this chart", not a note on the card face
    expect(document.querySelector(".hci-note")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /About this chart/ }));
    expect(screen.getByText("Average earnings in 2026-27: partial year, 7 months.")).toBeInTheDocument();
  });
});
