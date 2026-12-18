/**
 * The release calendar's helpers (utils/releases.js) and the band's
 * status line (utils/updateStatus.js).
 */
import { describe, expect, it } from "vitest";
import { isUpcoming, nextReleaseFor, missingReleases, releaseState, tabReleases } from "./releases";
import { CHECK_EXPLAINER, STALE_HOURS, checkLine, formatCheck, isStale, newestData, newestLine, nextCheck, slotText, timeAgo } from "./updateStatus";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { UK } from "../countries/uk";
import { US } from "../countries/us";

const TODAY = "2026-12-17";
const RELEASES = [
  { id: "cpi-nov", date: "2026-12-16", time: "07:00", label: "CPI", tabs: ["prices"], series: ["cpi"], status: "in_dashboard" },
  { id: "ppi-nov", date: "2026-12-16", time: "07:00", label: "Producer prices", tabs: ["prices"], series: ["ppi_output"], status: "awaiting" },
  { id: "bank-rate", date: "2026-12-17", time: "12:00", label: "Bank Rate", tabs: ["money_housing"], series: ["bank_rate"], status: "awaiting" },
  { id: "rents", date: "2026-12-17", time: "07:00", label: "Private rents", tabs: ["money_housing"], series: ["rents"], status: "upcoming" },
  { id: "old", date: "2026-12-01", time: "07:00", label: "Old", tabs: ["prices"], series: ["cpi"], status: "in_dashboard" },
  { id: "cpi-dec", date: "2027-01-20", time: "07:00", label: "CPI", tabs: ["prices"], series: ["cpi"], status: "upcoming" },
  { id: "ppi-dec", date: "2027-01-20", time: "07:00", label: "Producer prices", tabs: ["prices"], series: ["ppi_output"], status: "upcoming" },
];

describe("releases", () => {
  it("counts a release as upcoming after today, or today before it reaches the tracker", () => {
    expect(isUpcoming(RELEASES[5], TODAY)).toBe(true);
    expect(isUpcoming(RELEASES[3], TODAY)).toBe(true);
    expect(isUpcoming(RELEASES[0], TODAY)).toBe(false);
    expect(isUpcoming(RELEASES[2], TODAY)).toBe(true);
  });

  it("finds a series' next release from its list of series", () => {
    expect(nextReleaseFor({ seriesIds: ["cpi"], releases: RELEASES, registry: [], today: TODAY })).toMatchObject({ id: "cpi-dec" });
    expect(nextReleaseFor({ seriesIds: ["nothing"], releases: RELEASES, registry: [], today: TODAY })).toBeNull();
    expect(nextReleaseFor({ seriesIds: ["cpi"], releases: RELEASES, registry: [], today: null })).toBeNull();
  });

  it("gives a tab its next releases, and those out but missing", () => {
    const mine = tabReleases(RELEASES, "prices");
    expect(mine.filter((r) => r.upcoming(TODAY)).map((r) => r.release.id)).toEqual(["cpi-dec", "ppi-dec"]);
    expect(missingReleases(RELEASES, TODAY).map((r) => r.id)).toEqual(["ppi-nov"]);
    expect(missingReleases(RELEASES, "2026-12-18").map((r) => r.id)).toEqual(["ppi-nov", "bank-rate"]);
    expect(missingReleases(RELEASES, null)).toEqual([]);
  });

  it("reads a Bank Rate decision awaiting its series as upcoming data, not overdue", () => {
    expect(releaseState(RELEASES[0])).toBe("in_dashboard");
    expect(releaseState(RELEASES[1])).toBe("awaiting");
    expect(releaseState(RELEASES[2])).toBe("upcoming");
    expect(releaseState({ status: "upcoming" })).toBeNull();
  });
});

describe("update status", () => {
  it("formats a check in London time", () => {
    expect(formatCheck("2026-12-17T07:05:00Z")).toBe("17 Dec 2026, 07:05");
    expect(formatCheck("2026-07-01T06:30:00Z")).toBe("1 Jul 2026, 07:30");
    expect(formatCheck("2026-12-16", { time: false })).toBe("16 Dec 2026");
    expect(formatCheck(null)).toBeNull();
    expect(formatCheck("not a date")).toBeNull();
  });

  it(`calls a check more than ${STALE_HOURS} hours old stale`, () => {
    const now = new Date("2026-12-17T12:00:00Z");
    expect(isStale("2026-12-17T07:00:00Z", now)).toBe(false);
    expect(isStale("2026-12-15T13:00:00Z", now)).toBe(false);
    expect(isStale("2026-12-15T11:00:00Z", now)).toBe(true);
    expect(isStale(null, now)).toBe(false);
  });

  it("names the newest data", () => {
    expect(newestData({ label: "CPI", date: "2026-12-16" })).toBe("CPI, 16 Dec 2026");
    expect(newestData({ label: "CPI" })).toBe("CPI");
    expect(newestData(null)).toBeNull();
    expect(CHECK_EXPLAINER).toBe("The tracker checks every source each morning and again shortly after each scheduled release.");
  });
});

describe("the header's check time", () => {
  const uk = { id: "Europe/London", label: "UK time" };
  const us = { id: "America/New_York", label: "ET" };
  const now = new Date("2026-12-18T12:00:00Z");
  it("says how long ago, in steps", () => {
    expect(timeAgo("2026-12-18T11:57:00Z", now, uk)).toBe("just now");
    expect(timeAgo("2026-12-18T11:55:00Z", now, uk)).toBe("5 minutes ago");
    expect(timeAgo("2026-12-18T11:00:30Z", now, uk)).toBe("59 minutes ago");
    expect(timeAgo("2026-12-18T11:00:00Z", now, uk)).toBe("1 hour ago");
    expect(timeAgo("2026-12-17T12:30:00Z", now, uk)).toBe("23 hours ago");
    expect(timeAgo("2026-12-17T07:00:00Z", now, uk)).toBe("yesterday");
    expect(timeAgo("2026-12-16T07:00:00Z", now, uk)).toBeNull();
    expect(timeAgo(null, now, uk)).toBeNull();
    expect(timeAgo("2026-12-18T11:00:00Z", null, uk)).toBeNull();
  });
  it("writes the line in the country's clock, the year only when it differs", () => {
    expect(checkLine("2026-12-18T07:24:00Z", new Date("2026-12-18T09:30:00Z"), uk)).toEqual({ ago: "2 hours ago", stamp: "18 Dec, 07:24 UK time" });
    expect(checkLine("2026-12-18T12:24:00Z", new Date("2026-12-18T12:30:00Z"), us)).toEqual({ ago: "6 minutes ago", stamp: "18 Dec, 07:24 ET" });
    expect(checkLine("2026-12-14T07:24:00Z", now, uk)).toEqual({ ago: null, stamp: "14 Dec, 07:24 UK time" });
    expect(checkLine("2025-12-31T07:24:00Z", new Date("2026-01-03T09:00:00Z"), uk).stamp).toBe("31 Dec 2025, 07:24 UK time");
    expect(checkLine("2026-12-18T07:24:00Z", null, uk)).toEqual({ ago: null, stamp: "18 Dec, 07:24 UK time" });
  });
  it("finds the next scheduled check: the daily one, or a weekday slot after a release due", () => {
    const checks = { daily: "07:20", afterRelease: ["07:05", "07:30", "09:00", "12:00"] };
    // Friday 18 Dec, after the morning check, no release left today
    expect(nextCheck(checks, [], { day: "2026-12-18", time: "12:42" })).toEqual({ day: "2026-12-19", time: "07:20" });
    // Before the daily check
    expect(nextCheck(checks, [], { day: "2026-12-18", time: "06:00" })).toEqual({ day: "2026-12-18", time: "07:20" });
    // A 09:30 release today: the 12:00 slot
    expect(nextCheck(checks, [{ date: "2026-12-18", time: "09:30" }], { day: "2026-12-18", time: "09:40" })).toEqual({ day: "2026-12-18", time: "12:00" });
    // A 07:00 release on Tuesday: 07:05 comes before the 07:20 daily check
    expect(nextCheck(checks, [{ date: "2026-12-22", time: "07:00" }], { day: "2026-12-21", time: "08:00" })).toEqual({ day: "2026-12-22", time: "07:05" });
    // A 07:00 release still missing at 07:25: the 07:30 slot, not tomorrow
    expect(nextCheck(checks, [{ date: "2026-12-18", time: "07:00" }], { day: "2026-12-18", time: "07:25" })).toEqual({ day: "2026-12-18", time: "07:30" });
    expect(nextCheck(checks, [{ date: "2026-12-18", time: "07:00" }], { day: "2026-12-18", time: "09:10" })).toEqual({ day: "2026-12-18", time: "12:00" });
    // A release already held, or on a Saturday, adds no slot
    expect(nextCheck(checks, [{ date: "2026-12-18", time: "09:30", held: true }, { date: "2026-12-19", time: "07:00" }], { day: "2026-12-18", time: "09:40" })).toEqual({ day: "2026-12-19", time: "07:20" });
    expect(slotText({ day: "2026-12-19", time: "07:20" }, "2026-12-18")).toBe("tomorrow, 07:20");
    expect(slotText({ day: "2026-12-18", time: "12:00" }, "2026-12-18")).toBe("today, 12:00");
    expect(slotText({ day: "2026-12-22", time: "07:05" }, "2026-12-18")).toBe("22 Dec, 07:05");
  });
  it("names the newest data by its day (latest_release has no time)", () => {
    expect(newestLine({ label: "Company insolvencies", date: "2026-12-18" })).toBe("Company insolvencies, 18 Dec");
    expect(newestLine({ label: "CPI" })).toBe("CPI");
    expect(newestLine(null)).toBeNull();
  });
  it("keeps each country's check slots in step with the data job's schedule", () => {
    const workflow = readFileSync(resolve(__dirname, "../../.github/workflows/refresh-data.yml"), "utf8");
    const times = new Set([...workflow.matchAll(/cron: "[^"]+"\s+#\s*(\d\d:\d\d)/g)].map((m) => m[1]));
    for (const country of [UK, US]) for (const t of [country.checks.daily, ...country.checks.afterRelease]) expect(times).toContain(t);
  });
});
