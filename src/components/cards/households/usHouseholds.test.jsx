/** The US Households cards, from figures made up for the test: statuses and "about" follow the data's fields. */
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { ColaNow, FrozenCounts, FrozenThresholds, IrsIndexing, SnapAndPoverty, UsExampleFamily } from "../UsHouseholdCards";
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

const cola = (state, published) => ({
  social_security: {
    current: { year: 2031, cola_percent: 2.5, q3_average: 205, base_average: 200, base_year: 2029, state },
    next: { year: 2032, q3_year: 2031, state: "inputs_pending", latest_readings: { months: ["2030-09", "2030-10"], implied_cola_percent: 0.4 } },
    ssi: { year_before: 2030, year: 2031, rows: [{ label: "Individual, monthly", before: 1000, after_approx: 1025.4, published, source: "Notice", source_url: "https://example.org/notice" }] },
  },
});

describe("next January's COLA", () => {
  it("says announced only when the data does, and links the notice", async () => {
    await show(<ColaNow card={card} />, cola("announced", true));
    expect(document.querySelector(".answer")).toHaveTextContent(/^2\.5% Social Security and SSI payments rise from January 2031/);
    expect(screen.getByRole("link", { name: /Announced by SSA/ })).toHaveAttribute("href", "https://example.org/notice");
    const row = document.querySelector(".money-rows");
    expect(row).toHaveTextContent(/One person.*\$1,000.*\$1,025.*\+\$25 a month/);
    expect(row).not.toHaveTextContent("about");
  });

  it("marks a worked-out rise and its approximate amounts, and keeps the part-year reading off the card", async () => {
    await show(<ColaNow card={card} />, cola("input_known", undefined));
    expect(screen.getByText("Set by published CPI-W")).toBeInTheDocument();
    expect(screen.queryByText(/Announced/)).toBeNull();
    expect(document.querySelector(".money-rows")).toHaveTextContent(/about \$1,025.*about \+\$25 a month/);
    expect(document.querySelector(".next-strip")).toHaveTextContent("January 2032Not known yet");
    expect(document.body.textContent).not.toContain("0.4%");
  });
});

describe("tax amounts and SNAP", () => {
  const irs = { years: ["2030", "2031"], rows: [{ label: "Standard deduction, single", 2030: 1000, 2031: 1050 }] };
  it("names the IRS only for published amounts", async () => {
    await show(<IrsIndexing card={card} />, { indexing: { irs } });
    expect(screen.getByText("PolicyEngine values")).toBeInTheDocument();
    expect(screen.getByText("+$50 · +5.0%")).toBeInTheDocument();
    cleanup();
    await show(<IrsIndexing card={card} />, { indexing: { irs: { ...irs, published: true, source_url: "https://example.org/irs" } } });
    expect(screen.getByRole("link", { name: /Published by the IRS/ })).toHaveAttribute("href", "https://example.org/irs");
  });

  it("shows one household size at a time, four people first, and marks a projection per row", async () => {
    const snap = { fiscal_years: ["2030", "2031"], rows: [1, 4].map((n) => ({ household_size: n, fy2030: { value: 100 * n }, fy2031: { value: 110 * n, projected: n === 4 } })) };
    const poverty_guidelines = { year: 2030, rows: [1, 4].map((n) => ({ household_size: n, amount: 5000 * n })) };
    await show(<SnapAndPoverty card={card} />, { indexing: { snap, poverty_guidelines } });
    expect(document.body).toHaveTextContent("$440 a month in FY2031, +$40 on FY2030's $400");
    expect(screen.getByText("Projected")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: "1" }));
    expect(document.body).toHaveTextContent("$110 a month in FY2031");
    expect(screen.queryByText("Projected")).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: "Show as table" }));
    expect(within(screen.getByRole("table")).getAllByRole("row")).toHaveLength(3);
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

  it("leads with the change and the family in icons", async () => {
    await show(<UsExampleFamily card={card} />, { example_family: fam() });
    expect(document.querySelector(".answer")).toHaveTextContent("+$600 a year in net income: $38,700 in 2030, $39,300 in 2031");
    expect(familyFacts(fam().label).map((f) => f.text)).toEqual(["Married couple", "Children aged 5 and 8", "One earner, $30,000 a year", "Rent, $1,200 a month", "Columbus, Ohio"]);
  });
});

describe("amounts the law fixed in dollars", () => {
  const t = (id, label, set_year, loss) => ({ id, label, set_year, real_loss_percent: loss, amounts: [{ filing: "all", nominal: 100, if_indexed_to_cpi_u: 300 }] });
  const frozen = {
    thresholds: [t("niit", "Net investment income tax (3.8%)", 2013, 30), t("capital_loss_limit", "Capital losses", 1978, 80), t("federal_minimum_wage", "Federal minimum wage (per hour)", 2009, 35)],
    counts: { status: "pending", counterfactual: "internal (decided 17 December 2026)" },
    prices: { latest: "average of 2025-12 to 2026-11" },
  };
  it("puts the most eroded first, the wage apart, and no internal wording or empty card", async () => {
    await show(
      <>
        <FrozenThresholds card={card} />
        <FrozenCounts card={{ ...card, id: "n" }} />
      </>,
      {},
      frozen,
    );
    expect(document.querySelector(".answer")).toHaveTextContent("unchanged since 1978. Had the amount kept up with prices, it would be about $300");
    const lists = [...document.querySelectorAll(".frozen-rows")];
    expect(lists.map((l) => [...l.children].map((li) => li.querySelector(".frozen-loss").textContent))).toEqual([["80% lost", "30% lost"], ["35% lost"]]);
    expect(document.querySelectorAll(".ls-card, .card-state")).toHaveLength(1);
    expect(document.body.textContent).not.toMatch(/counterfactual|decided|internal/);
  });
});
