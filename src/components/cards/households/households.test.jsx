import { afterEach, describe, expect, it } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { ExampleFamily, TripleLockHistory, TripleLockNow, UpratingHistory, UpratingNow, frozenLabel, tripleLockHeadline, upratingTiles } from "../HouseholdCards";
import { addsUp, exampleHouseholds, familyFacts, frozenRuns, publishedCheckText, ratePounds, signedPct, signedPounds, suspendedInputs, ukFamilyRows, upratingSentence, wholePounds, yearsText } from "./householdData";
import { serveFixtures, stopServing } from "../../../test/fixtureFetch";
import FIXTURE from "../../../test/fixtures/households.json";
import { PARSE } from "../../../utils/dataContract";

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

  it("labels each run of frozen years once, with its years", () => {
    expect(frozenLabel(["2016", "2019"])).toBe("UC frozen, 2016-19");
    expect(frozenLabel(["2016", "2016"])).toBe("UC frozen, 2016");
  });

  it("makes the UK family's lines add up to its net income in both years, with the reduction for earnings", () => {
    const rows = ukFamilyRows({
      description: "Couple, one adult earning £20,000 a year",
      rows: [
        { item: "Universal Credit standard allowance", values: [8000, 8300] },
        { item: "Universal Credit child element", values: [7000, 7500] },
        { item: "Universal Credit", values: [10000, 10500] },
        { item: "Child Benefit", values: [2300, 2400] },
        { item: "Local Housing Allowance cap", values: [9300, 9300] },
        { item: "Household net income", values: [31000, 31500] },
      ],
    });
    expect(addsUp(rows)).toBe(true);
    expect(rows.map((r) => r.label)).toEqual(["Earnings", "Universal Credit", "Standard allowance", "Child element", "Reduction for earnings", "Child Benefit", "Taxes and other amounts", "Net income"]);
    expect(rows.find((r) => r.key === "taper")).toMatchObject({ from: -5000, to: -5300, of: true });
    expect(rows.find((r) => r.key === "other")).toMatchObject({ from: -1300, to: -1400 });
  });

  it("lists the UK family's itemised amounts from the data, with no catch-all row when they add up", () => {
    const rows = ukFamilyRows({
      rows: [
        { item: "Universal Credit standard allowance", values: [8000, 8300] },
        { item: "Universal Credit child element", values: [7000, 7500] },
      ],
      lines: [
        { variable: "employment_income", label: "Earnings", kind: "income", values: [20000, 20000] },
        { variable: "universal_credit", label: "Universal Credit", kind: "income", values: [10000, 10500] },
        { variable: "household_energy_payment", label: "Household energy payment", kind: "income", values: [100, 0] },
        { variable: "income_tax", label: "Income tax", kind: "deduction", values: [-1200, -1200] },
        { variable: "hbai_household_net_income", label: "Net income", kind: "total", values: [28900, 29300] },
      ],
    });
    expect(addsUp(rows)).toBe(true);
    expect(rows.map((r) => r.label)).toEqual(["Earnings", "Universal Credit", "Standard allowance", "Child element", "Reduction for earnings", "Household energy payment", "Income tax", "Net income"]);
    expect(rows.find((r) => r.key === "household_energy_payment")).toMatchObject({ from: 100, to: 0 });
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

  it("leads with the rise and its CPI, then the rates as tiles and the Act's staircase from its own numbers", async () => {
    await show(<UpratingNow card={card} />);
    const u = FIXTURE.benefit_uprating;
    const april = Number(u.april);
    const cpi = u.september_cpi.find((r) => r.april === u.april).value;
    const e = u.uc_act_2025.explanation;
    const hero = document.querySelector(".uk-hero");
    expect(hero).toHaveTextContent(`${cpi.toFixed(1)}%Most working-age and disability benefits rise from April ${april}, set by CPI inflation for September ${april - 1}.Announced`);
    // The following April as a chip, its detail in the tooltip (and for screen readers)
    expect(hero.querySelector(".uk-next-chip")).toHaveTextContent(`April ${april + 1}: not known yet. It depends on the CPI rate for September ${april}, out in October ${april}.`);
    // A tile per published rate in the file; the standard allowance from last year's amount
    const tiles = [...document.querySelectorAll(".uk-tile")];
    const ids = new Set(u.dwp_comparison.items.map((i) => i.id));
    expect(tiles.length).toBe(["uc_sa_single_old", "uc_sa_couple_old", "uc_child", "child_benefit_eldest", "pc_smg_single"].filter((id) => ids.has(id)).length);
    const single = tiles[0];
    expect(single).toHaveTextContent(`${ratePounds(e.after)}a month+${ratePounds(Math.round((e.after - e.before) * 100) / 100)}`);
    expect(single).toHaveTextContent(`from ${ratePounds(e.before)} in ${april - 1}`);
    expect(single.querySelector(".uk-tile-tag")).toHaveTextContent(`+${e.rise_percent.toFixed(1)}%, above CPI`);
    // The staircase from the explanation's numbers, not its sentence
    const stair = single.querySelector(".uk-stair-caption");
    expect(stair).toHaveTextContent(`${ratePounds(e.start)}+${e.cpi}% CPI${ratePounds(e.after_cpi)}+${e.uplift}% UC Act uplift${ratePounds(e.after)}`);
    expect(document.querySelector(".uk-split").textContent).not.toContain(e.text);
    // No "how it's worked out" list repeating the rise
    expect(document.querySelector(".steps")).toBeNull();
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
    for (const name of ["September CPI", "UC standard allowance", "Basic State Pension"]) expect(within(legend).getByText(name)).toBeInTheDocument();
    // the pension's key is the diamond the chart draws
    expect(within(legend).getByText("Basic State Pension").parentElement.querySelector(".legend-swatch.is-diamond")).toBeTruthy();
    // The freeze is named once, on its shaded band, not again in the key
    expect(within(legend).queryByText(/frozen/)).toBeNull();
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
    const fam = FIXTURE.benefit_uprating.example_family;
    const [a, b] = Object.keys(fam.years);
    const total = fam.rows.find((r) => r.kind === "total");
    const net = Math.round(total[b]) - Math.round(total[a]);
    expect(document.querySelector(".uk-hero")).toHaveTextContent(`${signedPounds(net)}a year in net income: ${wholePounds(total[a])} in ${a}, ${wholePounds(total[b])} in ${b}, in cash terms, not adjusted for inflation`);
    expect(screen.getByText("Illustrations, not typical households. The family's pay is the same in both years.")).toBeInTheDocument();
    const facts = screen.getByRole("list", { name: "The family" });
    expect(within(facts).getByText("2 children aged 5 and 8")).toBeInTheDocument();
    expect(within(facts).getByText("Leeds")).toBeInTheDocument();
  });

  it("draws net income from one year to the next as a waterfall, with the full breakdown behind a disclosure", async () => {
    await show(<ExampleFamily card={card} />);
    const fam = FIXTURE.benefit_uprating.example_family;
    const [a, b] = Object.keys(fam.years);
    const lines = fam.rows.filter((r) => r.kind !== "total");
    const total = fam.rows.find((r) => r.kind === "total");
    const changed = lines.filter((r) => Math.round(r[b]) - Math.round(r[a]) !== 0);
    const rows = [...document.querySelectorAll(".uk-fall > li")];
    // The first year's total, each change, the next year's total: no net-change row repeated
    expect(rows.map((li) => li.querySelector(".uk-fall-name").textContent)).toEqual([`Net income, ${a}`, ...changed.map((r) => r.label), `Net income, ${b}`]);
    expect(rows.slice(1, -1).map((li) => li.querySelector(".uk-fall-value").textContent)).toEqual(changed.map((r) => signedPounds(Math.round(r[b]) - Math.round(r[a]))));
    expect(rows.at(-1)).toHaveTextContent(wholePounds(total[b]));
    expect(changed.reduce((sum, r) => sum + Math.round(r[b]) - Math.round(r[a]), Math.round(total[a]))).toBe(Math.round(total[b]));
    // Every amount next year, behind "Show the full breakdown"
    const details = document.querySelector("details.uk-breakdown");
    expect(details.open).toBe(false);
    expect(details.querySelector("summary")).toHaveTextContent("Show the full breakdown");
    for (const r of lines) expect(details).toHaveTextContent(r.label);
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("keeps every line, £0 ones too, in the table view, in whole pounds and without the cap row", async () => {
    await show(<ExampleFamily card={card} />);
    fireEvent.click(screen.getByRole("radio", { name: /table/i }));
    await settle();
    const fam = FIXTURE.benefit_uprating.example_family;
    const [a, b] = Object.keys(fam.years);
    const table = screen.getByRole("table");
    for (const r of fam.rows) {
      const row = within(table).getByRole("row", { name: new RegExp(r.label.replace(/[()]/g, "\\$&")) });
      expect(within(row).getAllByText(signedPounds(Math.round(r[b]) - Math.round(r[a]))).length).toBeGreaterThan(0);
    }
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

describe("example households", () => {
  const card = { id: "fam", title: "Example households", line: "x" };
  const others = FIXTURE.benefit_uprating.example_households;
  const read = () => PARSE.households(JSON.stringify(FIXTURE)).benefit_uprating;
  const choose = async (name) => {
    fireEvent.click(within(screen.getByRole("radiogroup", { name: "Household" })).getByRole("radio", { name }));
    await settle();
  };

  it("starts on the family, with a radio and an icon for each household", async () => {
    await show(<ExampleFamily card={card} />);
    const radios = within(screen.getByRole("radiogroup", { name: "Household" })).getAllByRole("radio");
    expect(radios.map((r) => r.textContent)).toEqual(["Family of four", ...others.map((h) => h.label)]);
    expect(radios.map((r) => r.getAttribute("aria-checked"))).toEqual(["true", "false", "false", "false"]);
    for (const r of radios) expect(r.querySelector("svg")).not.toBeNull();
    expect(screen.queryByRole("region", { name: "Counted" })).toBeNull();
  });

  it.each(others.map((h) => [h.label, h]))("shows %s: its change, facts and what is counted", async (label, h) => {
    await show(<ExampleFamily card={card} />);
    await choose(label);
    const total = h.rows.find((r) => r.kind === "total");
    const [a, b] = Object.keys(h.years);
    expect(document.querySelector(".uk-hero")).toHaveTextContent(`${signedPounds(Math.round(total[b]) - Math.round(total[a]))}a year in net income: ${wholePounds(total[a])} in ${a}, ${wholePounds(total[b])} in ${b}, in cash terms, not adjusted for inflation`);
    expect(screen.getByText("Illustrations, not typical households.")).toBeInTheDocument();
    const facts = screen.getByRole("list", { name: "The household" });
    for (const f of h.facts) expect(within(facts).getByText(f.text)).toBeInTheDocument();
    for (const [name, items] of [["Counted", h.counted], ["Not counted", h.not_counted]]) {
      const list = screen.getByRole("region", { name });
      for (const t of items) expect(within(list).getByText(t)).toBeInTheDocument();
    }
    expect(Boolean(document.querySelector(".rent-cap"))).toBe(Boolean(h.lha));
    // The choice stays when the view changes
    fireEvent.click(screen.getByRole("radio", { name: /as table/i }));
    await settle();
    expect(screen.getByRole("radio", { name: label })).toHaveAttribute("aria-checked", "true");
    expect(within(screen.getByRole("table")).getByRole("row", { name: /Net income/ })).toHaveTextContent(`${wholePounds(total[b])}${signedPounds(Math.round(total[b]) - Math.round(total[a]))}`);
  });

  it("shows the family without a selector where the file has no other households", async () => {
    const raw = structuredClone(FIXTURE);
    raw.benefit_uprating.example_households = [];
    await show(<ExampleFamily card={card} />, { "households.json": raw });
    expect(screen.queryByRole("radiogroup", { name: "Household" })).toBeNull();
    expect(screen.getByRole("list", { name: "The family" })).toBeInTheDocument();
    expect(document.querySelector(".uk-fall")).not.toBeNull();
    expect(document.querySelector(".rent-cap")).not.toBeNull();
    await openAbout();
    expect(document.body.textContent).not.toMatch(/Choose the household/);
  });

  it("moves between households with the arrow keys", async () => {
    await show(<ExampleFamily card={card} />);
    const group = screen.getByRole("radiogroup", { name: "Household" });
    fireEvent.keyDown(group, { key: "ArrowRight" });
    await settle();
    expect(within(group).getByRole("radio", { name: others[0].label })).toHaveAttribute("aria-checked", "true");
    expect(within(group).getAllByRole("radio").filter((r) => r.tabIndex === 0)).toHaveLength(1);
  });

  it("shows no internal note, from the family or the others", async () => {
    expect(JSON.stringify(read())).not.toMatch(/open_question|confirmation|PLAN\.md/);
    await show(<ExampleFamily card={card} />);
    for (const h of others) {
      await choose(h.label);
      expect(document.body.textContent).not.toMatch(/confirmation|PLAN\.md/);
    }
  });

  it("reads lines that add up to net income, and shows only the family where the file has no others", () => {
    const u = read();
    expect(exampleHouseholds(u)).toHaveLength(4);
    for (const h of exampleHouseholds(u)) expect(addsUp(ukFamilyRows(h))).toBe(true);
    expect(exampleHouseholds({ ...u, example_households: undefined }).map((h) => h.id)).toEqual(["family"]);
  });

  it("says which amounts differ from the published rates, and by how much", () => {
    const [pensioner, parent] = read().example_households;
    expect(publishedCheckText(pensioner.published_check)).toBe("Checked against the published rates: all 2 amounts match to the penny.");
    expect(publishedCheckText(parent.published_check)).toBe(
      "Checked against the published rates: 4 of 6 amounts match to the penny. Universal Credit child element, 2027-28: £314.58 a month × 12 is £3,774.96; PolicyEngine UK has £3,774.93, £0.03 less. Child Benefit, eldest or only child, 2027-28: £28.00 a week × 52 is £1,456.00; PolicyEngine UK has £1,455.83, £0.17 less.",
    );
    expect(publishedCheckText(read().example_family.published_check)).toBe(
      "Checked against the published rates: 1 of 2 amounts match to the penny. Child Benefit, two children, 2027-28: £46.55 a week × 52 is £2,420.60; PolicyEngine UK has £2,419.21, £1.39 less.",
    );
    expect(publishedCheckText([])).toBeNull();
  });

  it("shows DWP's published rate for last year, not the Act's unrounded arithmetic", () => {
    const u = read();
    const couple = upratingTiles(u, { year: 2027, fiscal: "2027-28", cpi: 3.5 }).find((t) => t.key === "uc_sa_couple_old");
    expect([couple.from, couple.to, couple.change]).toEqual(["£666.97", "£695.71", "+£28.74"]);
  });
});

describe("triple lock cards", () => {
  it("shows the rise, the inputs as a race on one scale and the weekly rates as tickets", async () => {
    await show(<TripleLockNow card={{ id: "t", title: "This April's State Pension rise", line: "x" }} />);
    const c = FIXTURE.triple_lock.current;
    const april = Number(c.april);
    const hero = document.querySelector(".uk-hero");
    expect(hero).toHaveTextContent(`${c.rise.toFixed(1)}%The State Pension rises from April ${april}, set by earnings growth.Announced`);
    expect(hero.querySelector(".uk-next-chip")).toHaveTextContent(
      `April ${april + 1}: not known yet. It depends on earnings growth for May to July ${april} and the CPI rate for September ${april}, both out in October ${april}.`,
    );
    const lanes = document.querySelectorAll(".uk-lane");
    expect(lanes).toHaveLength(3);
    expect(document.querySelectorAll(".uk-lane-floor")).toHaveLength(3);
    expect(document.querySelector(".uk-lane.is-winner")).toHaveTextContent(/Earnings growth.*May to July 2026.*sets the rise/);
    const [newRate, basicRate] = document.querySelectorAll(".uk-ticket");
    const from = c.new_state_pension_before;
    const to = c.new_state_pension_after_dwp;
    expect(newRate).toHaveTextContent(`Full new State Pension+${ratePounds(Math.round((to - from) * 100) / 100)} a week`);
    expect(newRate).toHaveTextContent(`${april - 1}${ratePounds(from)}${april}${ratePounds(to)}`);
    // A year's worth as a second line; how it is worked out in its info icon, not in prose
    expect(newRate.querySelector(".uk-ticket-year-line")).toHaveTextContent(`${ratePounds(from * 52)} → ${ratePounds(to * 52)} a year`);
    expect(newRate.textContent).not.toMatch(/52 × the weekly rate\)/);
    const basic = [april - 1, april].map((y) => FIXTURE.triple_lock.history.find((h) => Number(h.april) === y).basic_state_pension);
    expect(basicRate).toHaveTextContent(`${april - 1}${ratePounds(basic[0])}${april}${ratePounds(basic[1])}`);
    expect(document.body.textContent).not.toMatch(/Earnings out September|published in September/);
  });

  it("leaves the basic State Pension out where the file does not have it", async () => {
    const raw = structuredClone(FIXTURE);
    for (const h of raw.triple_lock.history) delete h.basic_state_pension;
    await show(<TripleLockNow card={{ id: "t", title: "This April's State Pension rise", line: "x" }} />, { "households.json": raw });
    expect(document.querySelectorAll(".uk-ticket")).toHaveLength(1);
    expect(document.body.textContent).not.toMatch(/basic State Pension\+/);
  });

  it("heads the history with how often each input set the rise, counted from the data", async () => {
    await show(<TripleLockHistory card={{ id: "th", title: "The three inputs each April", line: "x" }} />);
    const rows = FIXTURE.triple_lock.history;
    const n = (key) => rows.filter((h) => h.binding === key).length;
    const times = (k) => (k === 1 ? "once" : k === 2 ? "twice" : `${k} times`);
    expect(screen.getByText(`From ${rows[0].april} to ${rows.at(-1).april}, earnings set the rise ${times(n("earnings"))}, CPI ${times(n("cpi"))} and the floor ${times(n("floor"))}.`)).toBeInTheDocument();
    const legend = screen.getByRole("group", { name: /legend/ });
    expect(legend).toHaveTextContent("Rise, in the colour of the input that set it");
    expect(legend).toHaveTextContent(`${rows[0].floor}% floor`);
    expect(legend).toHaveTextContent("Input suspended that year");
    expect(legend).not.toHaveTextContent("Outlined");
  });

  it("marks a suspended input from the year's rule, not as having set the rise, and cites the law from the data", async () => {
    const rows = FIXTURE.triple_lock.history;
    const off = rows.filter((h) => h.rule !== "triple");
    expect(off.length).toBeGreaterThan(0);
    for (const h of off) {
      expect(suspendedInputs(h)).toEqual(["earnings"]);
      expect(h.binding).not.toBe("earnings");
    }
    expect(rows.filter((h) => h.rule === "triple").every((h) => suspendedInputs(h).length === 0)).toBe(true);
    await show(<TripleLockHistory card={{ id: "th", title: "The three inputs each April", line: "x" }} />);
    fireEvent.click(screen.getByRole("radio", { name: /table/i }));
    await settle();
    for (const h of off) expect(within(screen.getByRole("row", { name: new RegExp(`^${h.april}`) })).getByText(/\(suspended\)/)).toBeInTheDocument();
    await openAbout();
    for (const h of off) {
      expect(screen.getByText(new RegExp(h.note.replace(/[().]/g, "\\$&")))).toBeInTheDocument();
      expect(screen.getByRole("link", { name: new RegExp(h.citation.title.replace(/[().]/g, "\\$&")) })).toHaveAttribute("href", h.citation.url);
    }
  });
});
