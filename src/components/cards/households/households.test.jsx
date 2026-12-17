import { afterEach, describe, expect, it } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { ExampleFamily, TripleLockHistory, TripleLockNow, UpratingHistory, UpratingNow, tripleLockHeadline } from "../HouseholdCards";
import { familyFacts, familyHeadline, frozenRuns, ratePounds, signedPct, signedPounds, upratingSentence, wholePounds, yearsText } from "./householdData";
import { familyTableRows } from "./HouseholdVisuals";
import { serveFixtures, stopServing } from "../../../test/fixtureFetch";

const settle = async () => {
  for (let i = 0; i < 3; i += 1) await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
};
async function show(element, overrides) {
  serveFixtures(overrides);
  render(element);
  await settle();
}
const openAbout = async () => {
  fireEvent.click(screen.getByRole("button", { name: /About this chart/ }));
  await settle();
};

afterEach(() => {
  cleanup();
  stopServing();
});

describe("household numbers", () => {
  it("rounds money to whole pounds, keeping pence only on official rates that have them", () => {
    expect(wholePounds(38861.64)).toBe("£38,862");
    expect(signedPounds(680.62)).toBe("+£681");
    expect(signedPounds(-12.4)).toBe("−£12");
    expect(signedPounds(0.2)).toBe("£0");
    expect(signedPct(1.7826)).toBe("+1.8%");
    expect(ratePounds(250.7)).toBe("£250.70");
    expect(ratePounds(775)).toBe("£775");
  });

  it("states the family's change in one sentence", () => {
    expect(familyHeadline({ values: [38181.02, 38861.64] }, ["2026-27", "2027-28"])).toBe("This family is £681 a year better off in 2027-28, up 1.8%.");
    expect(familyHeadline({ values: [100, 90] }, ["a", "b"])).toBe("This family is £10 a year worse off in b, down 10.0%.");
  });

  it("reads the family's facts from its description", () => {
    const facts = familyFacts("Couple, two children aged 8 and 5, one adult earning £20,000 a year, renting privately for £950 a month in Leeds");
    expect(facts.map((f) => f.text)).toEqual(["2 adults", "2 children aged 5 and 8", "One earner, £20,000 a year", "Private rent, £950 a month", "Leeds"]);
  });

  it("puts years in words, with runs as ranges and not as fiscal years", () => {
    expect(yearsText(["2016", "2017", "2018", "2019"])).toBe("2016-19");
    expect(yearsText(["2026", "2027"])).toBe("2026 and 2027");
  });

  it("computes the uprating history's sentence and the frozen years", () => {
    const history = [
      { year: "2015", september_cpi: 1.2, uc_standard_allowance: null },
      ...["2016", "2017", "2018", "2019"].map((year) => ({ year, september_cpi: 1, uc_standard_allowance: 0 })),
      { year: "2020", september_cpi: 1.7, uc_standard_allowance: 1.7 },
      { year: "2026", september_cpi: 3.8, uc_standard_allowance: 6.19 },
    ];
    expect(upratingSentence(history)).toBe("UC rose with September CPI in 1 of the last 6 years; it was frozen in 2016-19 and rose faster in 2026.");
    expect(frozenRuns(history)).toEqual([["2016", "2019"]]);
  });

  it("leaves the housing cap out of the family table and gives each change", () => {
    const rows = familyTableRows([
      { item: "Universal Credit standard allowance", values: [8003.64, 8348.53] },
      { item: "Local Housing Allowance cap", values: [9300, 9300] },
      { item: "Household net income", values: [38181.02, 38861.64] },
    ]);
    expect(rows.map((r) => r.label ?? r.section)).toEqual(["Universal Credit", "Standard allowance", "Net income"]);
    expect(Math.round(rows.at(-1).change)).toBe(681);
  });

  it("counts which input set each triple lock rise", () => {
    const history = [
      { year: "2012", set_by: "cpi" },
      { year: "2013", set_by: "floor" },
      { year: "2014", set_by: "earnings" },
      { year: "2015", set_by: "earnings" },
    ];
    expect(tripleLockHeadline(history)).toBe("From 2012 to 2015, earnings set the rise twice, CPI once and the floor once.");
  });
});

describe("benefit uprating cards", () => {
  const card = { id: "u", title: "September CPI and the uprating it sets", line: "x" };

  it("shows September CPI, an arrow to the April rise, and the UC chip", async () => {
    await show(<UpratingNow card={card} />);
    expect(screen.getByText("September's CPI rate of 3.5% sets the rise in most benefits from April 2027.")).toBeInTheDocument();
    expect(screen.getByText("September 2026 CPI")).toBeInTheDocument();
    expect(screen.getByText("3.5% rise")).toBeInTheDocument();
    expect(screen.getByText("From April 2027")).toBeInTheDocument();
    // The actual rise on last April's rate (4.3%), from CPI and the year's uplift
    expect(screen.getByText("Universal Credit standard allowance: 4.3% rise, from 3.5% CPI then a 3.1% uplift")).toBeInTheDocument();
    expect(screen.getByText("Next input: September 2027 CPI, out in October 2027, for April 2028.")).toBeInTheDocument();
    expect(screen.getByText("Announced")).toBeInTheDocument();
    // The check against DWP is in About this chart, not on the card face
    expect(screen.queryByText(/match DWP's published rates/)).toBeNull();
  });

  it("puts the Act and the check against DWP in About this chart", async () => {
    await show(<UpratingNow card={card} />);
    await openAbout();
    expect(screen.getByText(/How it's checked: PolicyEngine UK's 2027-28 rates match DWP's published rates for \d+ of 10 amounts/)).toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: /Universal Credit Act 2025/ })[0]).toHaveAttribute("href", "https://www.legislation.gov.uk/ukpga/2025/22/section/1");
    expect(screen.getByText(/so the rise on last April's rate is 4\.3%, not 6\.7%/)).toBeInTheDocument();
  });

  it("heads the history with a computed sentence and draws a table in the shared style", async () => {
    await show(<UpratingHistory card={{ id: "h", title: "September CPI and the April uprating", line: "x" }} />);
    expect(screen.getByText("UC rose with September CPI in 6 of the last 12 years; it was frozen in 2016-19 and rose faster in 2026 and 2027.")).toBeInTheDocument();
    const legend = screen.getByRole("group", { name: /legend/ });
    for (const name of ["September CPI", "UC standard allowance", "Basic State Pension", "UC frozen"]) expect(within(legend).getByText(name)).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/Per cent/);
    fireEvent.click(screen.getByRole("radio", { name: /table/i }));
    await settle();
    expect(document.querySelector("table.data-table")).not.toBeNull();
    expect(screen.getByRole("rowheader", { name: "2027 (proposed)" })).toBeInTheDocument();
  });
});

describe("example family", () => {
  const card = { id: "fam", title: "An example family", line: "x" };

  it("heads the card with the change in whole pounds and lists the family", async () => {
    await show(<ExampleFamily card={card} />);
    expect(screen.getByText("This family is £681 a year better off in 2027-28, up 1.8%.")).toBeInTheDocument();
    const facts = screen.getByRole("list", { name: "The family" });
    expect(within(facts).getByText("2 children aged 5 and 8")).toBeInTheDocument();
    expect(within(facts).getByText("Leeds")).toBeInTheDocument();
  });

  it("compares the two years in whole pounds with a signed change, without the cap row", async () => {
    await show(<ExampleFamily card={card} />);
    const table = screen.getByRole("table");
    const net = within(table).getByRole("row", { name: /Net income/ });
    expect(within(net).getByText("£38,181")).toBeInTheDocument();
    expect(within(net).getByText("£38,862")).toBeInTheDocument();
    expect(within(net).getByText("+£681")).toBeInTheDocument();
    expect(within(net).getByText("+1.8%")).toBeInTheDocument();
    expect(within(table).getByRole("rowheader", { name: /Housing element/ })).toBeInTheDocument();
    expect(within(table).queryByText(/Local Housing Allowance cap/)).toBeNull();
    expect(table.textContent).not.toMatch(/\.\d\d/);
  });

  it("draws the rent against the housing cap and moves the freeze note to About this chart", async () => {
    await show(<ExampleFamily card={card} />);
    expect(screen.getByRole("img", { name: "Rent £950 a month; the cap is £775; £175 a month is not covered by Universal Credit." })).toBeInTheDocument();
    expect(screen.getByText("Cap £775, Leeds, 2 bedrooms")).toBeInTheDocument();
    expect(screen.getByText("Rent £950 a month")).toBeInTheDocument();
    expect(screen.getByText("£175 a month")).toBeInTheDocument();
    await openAbout();
    expect(screen.getByText(/held at their April 2024 level since April 2025/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Modification\) Order 2026/ })).toHaveAttribute("href", "https://www.legislation.gov.uk/uksi/2026/5/made");
  });
});

describe("triple lock cards", () => {
  it("shows the rise, the new weekly rate and the input that set it", async () => {
    await show(<TripleLockNow card={{ id: "t", title: "This April's State Pension rise", line: "x" }} />);
    expect(screen.getByText("The State Pension rises 3.9% from April 2027, set by earnings growth.")).toBeInTheDocument();
    expect(screen.getByText("£250.70")).toBeInTheDocument();
    expect(screen.getByText("Up from £241.30")).toBeInTheDocument();
    const deciding = document.querySelector(".input-bars li.is-deciding");
    expect(deciding).toHaveTextContent(/Earnings growth.*May to July 2026.*3\.9%.*Sets the rise/);
    expect(screen.getByText("April 2028: inputs pending. May to July 2027 earnings and September 2027 CPI, both out in October 2027.")).toBeInTheDocument();
    // DWP uses the earnings figure as published in October, with September CPI
    expect(document.body.textContent).not.toMatch(/Earnings out September|published in September/);
  });

  it("heads the history with how often each input set the rise", async () => {
    await show(<TripleLockHistory card={{ id: "th", title: "The three inputs each April", line: "x" }} />);
    expect(screen.getByText("From 2012 to 2027, earnings set the rise 7 times, CPI 5 times and the floor 4 times.")).toBeInTheDocument();
    expect(screen.getByRole("group", { name: /legend/ })).toHaveTextContent("Outlined: set the rise");
  });
});
