/** The US Households cards, from the published files (public/data/us): statuses, "about" and the date tags follow the data's fields. */
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { agencyShort, ColaNow, cpiWPoints, familySteps, FrozenCounts, FrozenThresholds, IrsIndexing, SnapAndPoverty, threeFigures, UsExampleFamily } from "../UsHouseholdCards";
import { addsUp, familyFacts, usFamilyRows } from "./householdData";
import { serveFixtures, stopServing } from "../../../test/fixtureFetch";

const settle = async () => {
  for (let i = 0; i < 3; i += 1) await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
};
async function show(element, households, frozen) {
  serveFixtures({ "households.json": households, "frozen_thresholds.json": frozen });
  render(element);
  await settle();
}
const card = { id: "c", title: "Card", line: "x", icon: "user" };

afterEach(() => {
  cleanup();
  stopServing();
});

// The published files, so no amount is written here
const HH = JSON.parse(readFileSync("public/data/us/households.json", "utf8"));
const CPI_W = JSON.parse(readFileSync("public/data/us/series/cpi_w.json", "utf8"));
const usd = (v) => `$${Math.round(v).toLocaleString("en-US")}`;
const plusUsd = (v) => `+${usd(v)}`;

const withCola = (state, published) => ({
  ...HH,
  social_security: {
    ...HH.social_security,
    current: { ...HH.social_security.current, state },
    ssi: { ...HH.social_security.ssi, rows: HH.social_security.ssi.rows.map((r) => ({ ...r, published })) },
  },
});

describe("next January's COLA", () => {
  const ss = HH.social_security;
  const [single, couple] = ss.ssi.rows;

  it("leads with the rise and its status, links SSA's notice, and pairs the SSI amounts", async () => {
    await show(<ColaNow card={card} />, withCola("announced", true));
    expect(document.querySelector(".cola-lead")).toHaveTextContent(`${ss.current.cola_percent.toFixed(1)}%Social Security and SSI payments rise from January ${ss.current.year}.`);
    expect(screen.getByRole("link", { name: /Announced by SSA/ })).toHaveAttribute("href", ss.current.source_url ?? single.source_url);
    const panels = [...document.querySelectorAll(".paired-bars > li")];
    expect(panels).toHaveLength(2);
    expect(panels[0]).toHaveTextContent(`One person${plusUsd(single.after_approx - single.before)} a month${ss.ssi.year_before}${usd(single.before)}${ss.ssi.year}${usd(single.after_approx)}`);
    expect(panels[1]).toHaveTextContent(`A couple${plusUsd(couple.after_approx - couple.before)} a month`);
    expect(document.querySelector(".paired-bars")).not.toHaveTextContent("about");
    // Zero-based, one scale: the couple's new amount is the full bar
    const fills = [...document.querySelectorAll(".paired-bars-fill")].map((f) => parseFloat(f.style.width));
    expect(fills.at(-1)).toBe(100);
    expect(fills[0]).toBeCloseTo((single.before / couple.after_approx) * 100, 5);
  });

  it("marks a worked-out rise and its approximate amounts, says what is not known yet, and keeps the part-year reading off the card", async () => {
    await show(<ColaNow card={card} />, withCola("input_known", undefined));
    expect(screen.getByText("Set by published CPI-W")).toBeInTheDocument();
    expect(screen.queryByText(/Announced/)).toBeNull();
    expect(document.querySelector(".paired-bars")).toHaveTextContent(`about ${plusUsd(single.after_approx - single.before)} a month`);
    expect(document.querySelector(".us-not-known")).toHaveTextContent(`January ${ss.next.year}: not known yet. It depends on CPI-W for July to September ${ss.next.q3_year}`);
    expect(document.querySelector(".cola-lead").textContent).not.toContain(`${ss.next.latest_readings.implied_cola_percent}%`);
    expect(document.querySelector(".next-strip")).toBeNull();
  });

  it("works out the two quarters from the CPI-W file, and keeps the averages when it is missing", async () => {
    const points = cpiWPoints(CPI_W, ss.current.base_year);
    const mean = (y) => points.filter((p) => p.period >= `${y}-07` && p.period <= `${y}-09`).reduce((sum, p) => sum + p.value, 0) / 3;
    expect(mean(ss.current.base_year)).toBeCloseTo(ss.current.base_average, 3);
    expect(mean(ss.current.year - 1)).toBeCloseTo(ss.current.q3_average, 3);
    expect(points[0].period).toBe(`${ss.current.base_year}-01`);
    serveFixtures({ "households.json": HH, "series/cpi_w.json": CPI_W });
    render(<ColaNow card={card} />);
    await settle();
    expect(screen.getByRole("img", { name: /CPI-W each month/ })).toBeInTheDocument();
    cleanup();
    await show(<ColaNow card={card} />, HH);
    expect(screen.queryByRole("img", { name: /CPI-W each month/ })).toBeNull();
    expect(document.querySelector(".steps")).toHaveTextContent(`${ss.current.base_average.toFixed(3)}`);
  });
});

describe("tax amounts and SNAP", () => {
  const irs = HH.indexing.irs;
  const [a, b] = irs.years;
  const pctOf = (r) => `+${(((r[b] - r[a]) / r[a]) * 100).toFixed(1)}%`;

  it("compares every amount's % change on one scale, with no headline repeating a row, and names the IRS only for published amounts", async () => {
    await show(<IrsIndexing card={card} />, HH);
    expect(document.querySelector(".answer")).toBeNull();
    const items = [...document.querySelectorAll(".change-bars > li")];
    expect(items).toHaveLength(irs.rows.length);
    irs.rows.forEach((r, i) => expect(items[i]).toHaveTextContent(`${r.label}${a} ${usd(r[a])} → ${b} ${usd(r[b])} · ${plusUsd(r[b] - r[a])}${pctOf(r)}`));
    const widths = [...document.querySelectorAll(".change-bars-fill")].map((f) => parseFloat(f.style.width));
    expect(Math.max(...widths)).toBe(100);
    expect(screen.getByRole("link", { name: /Published by the IRS/ })).toHaveAttribute("href", irs.source_url);
    expect(document.querySelector(".date-tag")).toHaveTextContent(new RegExp(`^Amounts for ${b}$`));
    cleanup();
    await show(<IrsIndexing card={card} />, { ...HH, indexing: { ...HH.indexing, irs: { ...irs, published: false } } });
    expect(screen.getByText("PolicyEngine values")).toBeInTheDocument();
  });

  it("draws SNAP for every size in one chart and the poverty guideline in its own panel on the same sizes, four people first", async () => {
    const snap = HH.indexing.snap;
    const pg = HH.indexing.poverty_guidelines;
    const [fyA, fyB] = snap.fiscal_years.map(String);
    const four = snap.rows.find((r) => r.household_size === 4);
    const one = snap.rows.find((r) => r.household_size === 1);
    await show(<SnapAndPoverty card={card} />, HH);
    const [snapCols, pgCols] = document.querySelectorAll(".size-cols");
    expect(snapCols.querySelectorAll(".size-col")).toHaveLength(snap.rows.length);
    expect(snapCols.querySelectorAll(".size-bar")).toHaveLength(snap.rows.length * 2);
    expect(pgCols.querySelectorAll(".size-bar")).toHaveLength(pg.rows.length);
    // Each panel on its own scale, from zero: the largest is the full height
    expect(Math.max(...[...pgCols.querySelectorAll(".size-bar")].map((b) => parseFloat(b.style.height)))).toBe(100);
    expect(document.querySelector(".is-chosen")).toHaveAttribute("data-size", "4");
    const [snapRead, pgRead] = document.querySelectorAll(".size-readout");
    expect(snapRead).toHaveTextContent(`4 people: ${usd(four[`fy${fyB}`].value)} a month in FY${fyB}, ${plusUsd(four[`fy${fyB}`].value - four[`fy${fyA}`].value)} on FY${fyA}'s ${usd(four[`fy${fyA}`].value)}`);
    expect(pgRead).toHaveTextContent(`4 people: ${usd(pg.rows.find((r) => r.household_size === 4).amount)} a year`);
    expect(screen.getByRole("link", { name: /Published \(Pennsylvania DHS\)/ })).toHaveAttribute("href", four[`fy${fyB}`].source_url);
    expect(document.querySelector(".date-tag")).toHaveTextContent(new RegExp(`^SNAP for fiscal year ${fyB}, poverty guideline for ${pg.year}$`));
    fireEvent.click(screen.getByRole("radio", { name: "1" }));
    expect(document.querySelector(".size-readout")).toHaveTextContent(`1 person: ${usd(one[`fy${fyB}`].value)} a month`);
    expect(document.querySelectorAll(".is-chosen")).toHaveLength(2);
    fireEvent.click(screen.getByRole("radio", { name: "Show as table" }));
    expect(within(screen.getByRole("table")).getAllByRole("row")).toHaveLength(snap.rows.length + 1);
  });

  it("marks a projected amount per size", async () => {
    const snap = HH.indexing.snap;
    const fyB = `fy${snap.fiscal_years[1]}`;
    const rows = snap.rows.map((r) => (r.household_size === 4 ? { ...r, [fyB]: { value: r[fyB].value, projected: true } } : r));
    await show(<SnapAndPoverty card={card} />, { ...HH, indexing: { ...HH.indexing, snap: { ...snap, rows } } });
    expect(screen.getByText("Projected")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: "1" }));
    expect(screen.queryByText("Projected")).toBeNull();
    expect(agencyShort(snap.rows[0][fyB].source)).toBe("Pennsylvania DHS");
  });
});

describe("the US example family", () => {
  const fam = (extra = []) => ({
    label: "Married couple, children aged 5 and 8, one earner on $30,000, renting for $1,200 a month in Columbus, Ohio",
    years: ["2030", "2031"],
    rows: [
      { variable: "employment_income", label: "Earnings", 2030: 30000, 2031: 30000 },
      { variable: "income_tax", label: "Federal income tax (after credits)", 2030: -9000, 2031: -9500 },
      { variable: "eitc", label: "Earned income tax credit", 2030: 5000, 2031: 5200 },
      { variable: "employee_payroll_tax", label: "Payroll tax (employee)", 2030: 2300, 2031: 2300 },
      { variable: "state_income_tax", label: "Ohio income tax", 2030: 0, 2031: 0 },
      ...extra,
      { variable: "household_net_income", label: "Net income", 2030: 38700, 2031: 39300 },
    ],
  });

  it("adds up to net income in both years, with credits inside the tax refund and taxes negative", () => {
    const rows = usFamilyRows(fam([{ variable: "free_school_meals", label: "Free school meals", 2030: 2000, 2031: 2100 }]));
    expect(addsUp(rows)).toBe(true);
    expect(rows.map((r) => r.label)).toEqual(["Earnings", "Federal tax refund", "Earned income tax credit", "Payroll tax (employee)", "Ohio income tax", "Free school meals", "Net income"]);
    expect(rows.find((r) => r.key === "income_tax")).toMatchObject({ from: 9000, to: 9500 });
    expect(rows.find((r) => r.key === "eitc").of).toBe(true);
    expect(rows.find((r) => r.key === "employee_payroll_tax").to).toBe(-2300);
  });

  it("adds up to net income in both years in the published data, with every line listed", () => {
    const rows = usFamilyRows(JSON.parse(readFileSync("public/data/us/households.json", "utf8")).example_family);
    expect(rows.length).toBeGreaterThan(4);
    expect(addsUp(rows)).toBe(true);
    expect(rows.some((r) => r.key === "other")).toBe(false);
    // ...and the check can fail
    expect(addsUp(usFamilyRows(fam()))).toBe(false);
  });

  it("lists the credits the family receives: together they are its tax refund, as it owes no tax before credits", () => {
    const { example_family: family } = HH;
    const rows = usFamilyRows(family);
    const line = (key) => rows.find((r) => r.key === key);
    expect(rows.filter((r) => r.of).map((r) => r.label)).toEqual(["Earned income tax credit", "Child tax credit"]);
    for (const y of family.years) expect(family.totals[y].income_tax_before_credits).toBe(0);
    for (const key of ["from", "to"]) expect(line("eitc")[key] + line("ctc_value")[key]).toBe(line("income_tax")[key]);
    expect(family.note).toContain("the part this family receives");
  });

  it("leads with the net change, steps to it through the lines that change, shows next year adding up, and keeps every line for the table", async () => {
    const f = HH.example_family;
    const [a, b] = f.years;
    const net = f.rows.find((r) => r.variable === "household_net_income");
    const change = Math.round(net[b]) - Math.round(net[a]);
    const rows = usFamilyRows(f);
    const steps = familySteps(rows);
    // The steps add up to the change, with no credit counted twice
    expect(Math.abs(steps.reduce((sum, s) => sum + s.change, 0) - change)).toBeLessThanOrEqual(1);
    expect(steps.some((s) => ["eitc", "ctc_value"].includes(s.key))).toBe(false);
    await show(<UsExampleFamily card={card} />, HH);
    expect(document.querySelector(".answer")).toHaveTextContent(`${plusUsd(change)} a year in net income: ${usd(net[a])} in ${a}, ${usd(net[b])} in ${b}`);
    const items = [...document.querySelectorAll(".waterfall > li")];
    expect(items).toHaveLength(steps.length + 1);
    expect(items.at(-1)).toHaveTextContent(`Net income${plusUsd(change)}`);
    // From zero: the total's bar starts at the left edge when nothing goes below zero
    expect(items.at(-1).querySelector(".waterfall-bar").style.left).toBe("0%");
    expect(document.querySelector(".adds-up-key")).toHaveTextContent(`Net income ${usd(net[b])}`);
    expect(document.querySelector(".date-tag")).toHaveTextContent(new RegExp(`^Rules for ${a} and ${b}$`));
    expect(screen.queryByRole("table")).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: "Show as table" }));
    expect(within(screen.getByRole("table")).getAllByRole("row")).toHaveLength(rows.length + 1);
    expect(screen.getByRole("table")).toHaveTextContent("Ohio income tax");
  });

  it("reads the family in icons", () => {
    expect(familyFacts(fam().label).map((f) => f.text)).toEqual(["Married couple", "Children aged 5 and 8", "One earner, $30,000 a year", "Rent, $1,200 a month", "Columbus, Ohio"]);
  });
});

describe("amounts the law fixed in dollars", () => {
  const FROZEN = JSON.parse(readFileSync("public/data/us/frozen_thresholds.json", "utf8"));
  const byId = (id) => FROZEN.thresholds.find((t) => t.id === id);
  const sorted = (list) => [...list].sort((x, y) => y.real_loss_percent - x.real_loss_percent);
  const tax = sorted(FROZEN.thresholds.filter((t) => t.id !== "federal_minimum_wage"));
  const lostText = (t) => `${Math.round(t.real_loss_percent)}% lost`;

  it("rounds to 3 significant figures", () => {
    for (const t of FROZEN.thresholds)
      for (const x of t.amounts) {
        const r = threeFigures(x.if_indexed_to_cpi_u);
        expect(Math.abs(r - x.if_indexed_to_cpi_u) / x.if_indexed_to_cpi_u).toBeLessThan(0.005);
        expect(String(r).replace(/[-.]|0+$/g, "").replace(/^0+/, "").length).toBeLessThanOrEqual(3);
      }
  });

  it("draws one bar per limit, the full bar kept up and the filled part left, the most eroded first and the wage apart, with no internal wording or empty card", async () => {
    await show(
      <>
        <FrozenThresholds card={card} />
        <FrozenCounts card={{ ...card, id: "n" }} />
      </>,
      {},
      FROZEN,
    );
    const lead = tax[0].amounts[0];
    expect(document.querySelector(".answer")).toHaveTextContent(`unchanged since ${tax[0].set_year}. Had the amount kept up with prices, it would be about ${usd(threeFigures(lead.if_indexed_to_cpi_u))}`);
    const groups = [...document.querySelectorAll(".frozen-bars-group")];
    expect(groups.map((g) => [...g.querySelectorAll("li .frozen-bars-lost")].map((n) => n.textContent))).toEqual([tax.map(lostText), [lostText(byId("federal_minimum_wage"))]]);
    // Column headings once
    expect(document.querySelectorAll(".frozen-bars-row.is-head")).toHaveLength(1);
    const fills = [...document.querySelectorAll(".frozen-bars-fill")].map((f) => parseFloat(f.style.width));
    expect(fills[0]).toBeCloseTo(100 - tax[0].real_loss_percent, 5);
    expect(document.querySelectorAll(".ls-card, .card-state")).toHaveLength(1);
    expect(document.body.textContent).not.toMatch(/counterfactual|decided|internal/);
    // The prices' last month, read as "Data through Nov 2026", not "Data through Prices through ..."
    const tag = document.querySelector(".date-tag.is-data");
    expect(tag).toHaveTextContent(/^Data through \w{3} \d{4}$/);
  });

  it("switches between single and joint amounts, keeping exact values for the table", async () => {
    await show(<FrozenThresholds card={card} />, {}, FROZEN);
    const niit = byId("niit");
    const [single, joint] = ["single", "joint"].map((f) => niit.amounts.find((x) => x.filing === f));
    const row = () => [...document.querySelectorAll("li.frozen-bars-row")].find((li) => li.textContent.startsWith("Net investment income tax"));
    expect(row()).toHaveTextContent(`${usd(single.nominal)}`);
    expect(row()).toHaveTextContent(`about ${usd(threeFigures(single.if_indexed_to_cpi_u))}`);
    fireEvent.click(screen.getByRole("radio", { name: "Joint" }));
    expect(row()).toHaveTextContent(`By law: ${usd(joint.nominal)}`);
    expect(row()).toHaveTextContent(`about ${usd(threeFigures(joint.if_indexed_to_cpi_u))}`);
    fireEvent.click(screen.getByRole("radio", { name: "Show as table" }));
    expect(screen.getByRole("table")).toHaveTextContent(usd(joint.if_indexed_to_cpi_u));
  });
});
