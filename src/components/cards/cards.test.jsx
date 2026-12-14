import { afterEach, describe, expect, it } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import SeriesCard from "./SeriesCard";
import GroupsCard from "./GroupsCard";
import HciGroupsCard, { groupName } from "./HciGroupsCard";
import { BorrowingYearToDate, ForecastComparisonTable, fytdHeadline } from "./PublicFinanceCards";
import CardFoot from "./CardFoot";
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

  it("heads the card with a sentence computed from the data, and its caveat", async () => {
    await show(<SeriesCard card={card} />);
    expect(screen.getByText("CPI inflation was 3.6% in October 2026, broadly flat from 3.5% in September 2026.")).toBeInTheDocument();
    expect(screen.getByText("12-month rates.")).toBeInTheDocument();
    expect(screen.getByText("Data through October 2026")).toBeInTheDocument();
  });

  it("marks a stale source in grey words, not colour", async () => {
    await show(<SeriesCard card={card} />);
    const note = screen.getByText(/Not updated since 15 Oct 2026/);
    expect(note).toHaveClass("card-stale");
  });

  it("waits quietly when none of its files are published", async () => {
    await show(<SeriesCard card={{ ...card, series: ["nope"] }} />);
    expect(screen.getByText("Coming soon")).toBeInTheDocument();
  });

  it("shows each group's latest rate", async () => {
    await show(<GroupsCard card={{ id: "hci", title: "Household Costs Indices", series: "hci_decile", line: "x" }} />);
    expect(screen.getByText("In July to September 2026, the 12-month rate was highest for Lowest income decile (4.3%) and lowest for Highest income decile (3.2%).")).toBeInTheDocument();
  });
});

describe("Household Costs Indices by group", () => {
  it("reads hci_groups.json and names the highest and lowest group", async () => {
    await show(<HciGroupsCard card={{ id: "hci", title: "Household Costs Indices", line: "x" }} />);
    expect(
      screen.getByText(
        "In September 2026 (provisional), the 12-month rate was highest, at 4.1%, for income decile 1, income decile 2 and social and other renter; and lowest, at 3.6%, for income decile 10. For all households it was 3.9%.",
      ),
    ).toBeInTheDocument();
  });

  it("puts ONS group names in sentence case", () => {
    expect(groupName("Income Decile 1")).toBe("Income decile 1");
    expect(groupName("Non-Retired")).toBe("Non-retired");
  });
});

describe("public finance cards", () => {
  it("compares borrowing so far this year with the same months last year", async () => {
    await show(<BorrowingYearToDate card={{ id: "fytd", title: "Borrowing so far this year", series: "psnb", line: "x" }} />);
    expect(screen.getByText(/^Borrowing from April to October 2026 was £[\d.]+bn, £[\d.]+bn more than in the same months of 2025-26\.$/)).toBeInTheDocument();
  });

  it("calls a change under 1% broadly the same", () => {
    const rows = [{ month: "Apr", 2025: 100, 2026: 100.5 }];
    expect(fytdHeadline(rows, [2025, 2026], "April 2026")).toBe("Borrowing from April to April 2026 was £100.5bn, broadly the same as in the same months of 2025-26.");
  });
});

describe("household cards", () => {
  it("shows September CPI and the uprating it sets, with its state", async () => {
    await show(<UpratingNow card={{ id: "u", title: "September CPI and the uprating it sets", line: "x" }} />);
    expect(screen.getByText("September's CPI rate of 3.5% sets the rise in most benefits from April 2027.")).toBeInTheDocument();
    expect(screen.getByText("Announced")).toBeInTheDocument();
  });

  it("names the triple lock input that set the rise", async () => {
    await show(<TripleLockNow card={{ id: "t", title: "This April's State Pension rise", line: "x" }} />);
    expect(screen.getByText(/Earnings growth \(May to July 2026\): 3\.9% — sets the rise/)).toBeInTheDocument();
  });

  it("reads the triple lock history and the next April's projection", async () => {
    await show(<TripleLockNow card={{ id: "t", title: "This April's State Pension rise", line: "x" }} />);
    expect(screen.getByText("The new and basic State Pension rise by 3.9% from April 2027, the highest of the three inputs.")).toBeInTheDocument();
    expect(screen.getByText(/April 2028: inputs pending\. On the latest readings/)).toBeInTheDocument();
  });

  it("notes the Universal Credit uplift and the check against DWP's rates", async () => {
    await show(<UpratingNow card={{ id: "u", title: "September CPI and the uprating it sets", line: "x" }} />);
    expect(screen.getByText(/Universal Credit standard allowance: September CPI, then a further 3\.1% uplift in 2027-28/)).toBeInTheDocument();
    expect(screen.getByText(/match DWP's published rates for \d+ of 10 amounts checked/)).toBeInTheDocument();
  });

  it("shows fiscal drag as coming soon while its file is pending", async () => {
    await show(<FiscalDragCounts card={{ id: "f", title: "Extra taxpayers", line: "Income taxpayers under frozen thresholds." }} />);
    expect(screen.getByText("Coming soon")).toBeInTheDocument();
    expect(screen.getByText(/The PolicyEngine UK estimate is coming soon\./)).toBeInTheDocument();
  });
  it("shows a failed fiscal drag file as an error, never coming soon", async () => {
    await show(<FiscalDragCounts card={{ id: "f", title: "Extra taxpayers", line: "Income taxpayers." }} />, { "fiscal_drag.json": FAIL });
    expect(screen.getByText("Not loaded")).toBeInTheDocument();
    expect(screen.queryByText("Coming soon")).toBeNull();
    expect(screen.queryByText(/coming soon/i)).toBeNull();
  });

  it("shows a failed forecast table as an error", async () => {
    await show(<ForecastComparisonTable card={{ id: "o", title: "Outturn against the OBR forecast", line: "x" }} />, { "obr_comparison.json": FAIL, "dials.json": FAIL });
    expect(screen.getByText("Not loaded")).toBeInTheDocument();
  });

  it("gives the September CPI tile its next input date", async () => {
    await show(<UpratingNow card={{ id: "u", title: "September CPI and the uprating it sets", line: "x" }} />);
    expect(screen.getByText("Next input: September 2027 CPI, published in October 2027. It sets the rise from April 2028.")).toBeInTheDocument();
  });

  it("describes the triple lock's earnings input as DWP uses it", async () => {
    await show(<TripleLockNow card={{ id: "t", title: "This April's State Pension rise", line: "x" }} />);
    expect(screen.getByText(/The inputs are May to July 2027 earnings growth and September 2027 CPI, both published in October 2027\./)).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/first published in September/);
  });

  it("draws September CPI against the actual Universal Credit and State Pension rises", async () => {
    await show(<UpratingHistory card={{ id: "h", title: "September CPI and the April uprating", line: "x" }} />);
    expect(
      screen.getByText(
        "The Universal Credit standard allowance rose by September CPI in 6 of the 12 years from April 2016. It was frozen in 2016 to 2019 and rose by more than CPI in 2026 and 2027.",
      ),
    ).toBeInTheDocument();
    expect(screen.getByText("Data through September 2026")).toBeInTheDocument();
    // The years' notes are in the table view, not under the chart
    expect(document.querySelector(".figure-notes")).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: /table/i }));
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
    expect(screen.getByRole("cell", { name: "2027 (proposed)" })).toBeInTheDocument();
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

describe("card foot", () => {
  it("puts Updated beside Data through on every card", () => {
    render(
      <RegistryContext.Provider value={{ registry: [], updated: "14 Dec 2026", checked: null }}>
        <CardFoot text="Data through October 2026" />
      </RegistryContext.Provider>,
    );
    expect(screen.getByText("Data through October 2026 · Updated 14 Dec 2026")).toBeInTheDocument();
  });
});

describe("example family and fiscal drag details", () => {
  it("shows the Local Housing Allowance cap, the rent it leaves uncovered and the freeze", async () => {
    await show(<ExampleFamily card={{ id: "fam", title: "An example family", line: "x" }} />);
    expect(screen.getByText(/Local Housing Allowance cap \(Leeds, 2 bedrooms, 2027-28\): £775\.00 a month/)).toBeInTheDocument();
    expect(screen.getByText(/^Rent: £950\.00 a month/)).toBeInTheDocument();
    expect(screen.getByText(/Rent above the cap, not covered by Universal Credit: £175\.00 a month/)).toBeInTheDocument();
    // The freeze caveat is the file's own text, with its legislation link
    expect(screen.getByText(/held at their April 2024 level since April 2025/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Modification\) Order 2026/ })).toHaveAttribute("href", "https://www.legislation.gov.uk/uksi/2026/5/made");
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
    expect(screen.getByText("Average earnings in 2026-27: partial year, 7 months.")).toBeInTheDocument();
  });
});
