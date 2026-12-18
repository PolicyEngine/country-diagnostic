import { describe, expect, it } from "vitest";
import { byDay, comingNext, dayName, headlineReading, latestHeld, latestUpdates, zonedNow } from "./releaseLists";

const UK = { id: "Europe/London", label: "UK time" };
const US = { id: "America/New_York", label: "ET" };
const r = (label, date, time, status = "upcoming", more = {}) => ({ id: `${label}-${date}`, label, date, time, status, tabs: ["prices"], ...more });
const names = (rows) => rows.map((row) => row.label);

describe("zonedNow", () => {
  it("tells one moment in each country's own clock", () => {
    const now = new Date("2026-12-19T02:30:00Z");
    expect(zonedNow(now, UK)).toEqual({ day: "2026-12-19", time: "02:30" });
    expect(zonedNow(now, US)).toEqual({ day: "2026-12-18", time: "21:30" });
    // Summer time
    expect(zonedNow(new Date("2026-07-01T23:30:00Z"), UK)).toEqual({ day: "2026-07-02", time: "00:30" });
  });
});

describe("comingNext and latestUpdates", () => {
  const releases = [
    r("CPI", "2026-12-16", "07:00", "in_dashboard"),
    r("Bank Rate decision", "2026-12-17", "12:00", "awaiting", { tabs: ["money_housing"] }),
    r("Retail sales", "2026-12-18", "07:00", "in_dashboard"),
    r("Morning", "2026-12-18", "09:30"),
    r("Afternoon", "2026-12-18", "14:00"),
    r("Late", "2026-12-22", "09:30"),
    r("Early", "2026-12-22", "07:00"),
    r("Untracked", "2026-12-21", "07:00", "upcoming", { tracked: false }),
  ];
  const at = { day: "2026-12-18", time: "10:00" };

  it("lists what is still to come, soonest first, and nothing already out", () => {
    expect(names(comingNext({ releases, at }))).toEqual(["Afternoon", "Early", "Late"]);
  });

  it("lists what is out, newest first, and says which the tracker does not hold yet", () => {
    const rows = latestUpdates({ releases, at });
    expect(names(rows)).toEqual(["Morning", "Retail sales", "Bank Rate decision", "CPI"]);
    expect(rows.map((row) => row.held)).toEqual([false, true, false, true]);
  });

  it("moves a past date out of Coming next whatever the file says", () => {
    const later = { day: "2026-12-30", time: "00:00" };
    expect(comingNext({ releases, at: later })).toEqual([]);
    expect(latestUpdates({ releases, at: later })).toHaveLength(7);
  });

  it("adds a source dated by hand, marked, with the tabs it fed before", () => {
    const [row] = comingNext({ releases: releases.slice(0, 2), byHand: [{ label: "Bank Rate decision", publisher: "Bank of England", date: "2027-02-04" }], at });
    expect(row).toMatchObject({ byHand: true, date: "2027-02-04", tabs: ["money_housing"] });
  });
});

describe("days", () => {
  it("groups rows by day and names the near ones", () => {
    expect(byDay([r("a", "2026-12-22"), r("b", "2026-12-22"), r("c", "2026-12-23")]).map((d) => d.rows.length)).toEqual([2, 1]);
    expect(dayName("2026-12-18", "2026-12-18")).toBe("Today");
    expect(dayName("2027-01-01", "2026-12-31")).toBe("Tomorrow");
    expect(dayName("2026-12-25", "2026-12-18")).toBeNull();
  });
});

describe("headlineReading", () => {
  const row = (series, transform, value, last = "2026-12-16") => ({ series, short_label: series, label: series, unit: "percent", decimals: 1, transform, latest: { value, name: "November 2026" }, release: { last_release: last } });
  const held = { ...r("CPI", "2026-12-16", "07:00", "in_dashboard", { series: ["a", "b", "c"] }), held: true };

  it("takes a featured row first, then one shown as published, with what a growth rate is against", () => {
    const rows = { a: row("a", "pct_change_12m", 2), b: row("b", "level", 3.6), c: row("c", "pct_change_12m", 7.6) };
    expect(headlineReading(held, rows)).toMatchObject({ name: "b", value: "3.6%", period: "November 2026" });
    expect(headlineReading(held, rows, ["c"])).toMatchObject({ name: "c", value: "7.6%", since: " on a year earlier" });
  });

  it("gives none for another release's value, a rate's own change or a release not held", () => {
    expect(headlineReading(held, { a: row("a", "level", 2, "2026-11-18") })).toBeNull();
    expect(headlineReading(held, { a: row("a", "change_12m", 0) })).toBeNull();
    expect(headlineReading({ ...held, held: false }, { a: row("a", "level", 2) })).toBeNull();
  });
});

describe("latestHeld", () => {
  const manifest = {
    sources: { cpi: { data_through: "2026-11" }, emp: { data_through: "2026-09" } },
    dataThroughByTab: { jobs: "August to October 2026" },
    periodByTab: { jobs: "2026-09" },
  };

  it("lists each release held by the tracker once, newest first, with the period its data reaches", () => {
    const r = (id, label, date, status, more) => ({ id, label, date, status, publisher: "ONS", tabs: [], ...more });
    const rows = latestHeld({
      manifest,
      releases: [
        r("a", "CPI", "2026-11-18", "in_dashboard", { series: ["cpi"] }),
        r("b", "CPI", "2026-12-16", "in_dashboard", { series: ["cpi"] }),
        r("c", "Labour market", "2026-12-15", "in_dashboard", { series: ["emp"], tabs: ["jobs"] }),
        r("d", "Bank Rate", "2026-12-17", "awaiting"),
      ],
    });
    expect(rows.map((x) => [x.id, x.period])).toEqual([["b", "Nov 2026"], ["c", "Aug to Oct 2026"]]);
  });
});
