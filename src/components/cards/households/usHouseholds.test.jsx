/** The US Households cards, from figures made up for the test: statuses and "about" follow the data's fields. */
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { ColaNow, cpiWPoints, FrozenCounts, FrozenThresholds, IrsIndexing, SnapAndPoverty, UsExampleFamily } from "../UsHouseholdCards";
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
