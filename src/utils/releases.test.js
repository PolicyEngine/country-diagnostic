/**
 * The release calendar's helpers (utils/releases.js) and the band's
 * status line (utils/updateStatus.js).
 */
import { describe, expect, it } from "vitest";
import { isUpcoming, nextReleaseFor, missingReleases, releaseState, tabReleases } from "./releases";
import { CHECK_EXPLAINER, STALE_HOURS, formatCheck, isStale, newestData } from "./updateStatus";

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
