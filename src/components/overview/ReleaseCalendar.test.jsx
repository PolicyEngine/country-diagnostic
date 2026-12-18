import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import ReleaseCalendar from "./ReleaseCalendar";
import { ReleasesProvider } from "../../utils/releases";
import { CountryProvider } from "../../utils/country";
import { serveFixtures, stopServing } from "../../test/fixtureFetch";

const release = (n, date, status, more = {}) => ({ id: `r${n}`, label: `Release ${n}`, date, time: "08:30", status, publisher: "BLS", tabs: ["prices", "jobs"], ...more });
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 0)));
const now = new Date("2026-12-18T15:00:00Z");

async function setup(releases, country = null) {
  const cards = (
    <ReleasesProvider value={{ releases }}>
      <ReleaseCalendar now={now} />
    </ReleasesProvider>
  );
  render(country ? <CountryProvider country={country}>{cards}</CountryProvider> : cards);
  await settle();
}

/** The plain lists, from the calendar's switch. */
async function lists(releases, country) {
  await setup(releases, country);
  fireEvent.click(screen.getByRole("radio", { name: "Show as list" }));
  return { next: screen.getByRole("region", { name: "Coming next" }), latest: screen.getByRole("region", { name: "Latest updates" }) };
}

beforeEach(() => serveFixtures());
afterEach(() => {
  cleanup();
  stopServing();
});

it("shows six of a longer list, then all of it, with times in the country's clock and links to its tabs", async () => {
  const { next } = await lists(Array.from({ length: 8 }, (_, i) => release(i, `2026-12-${19 + i}`, "upcoming", { provisional: i === 0 })), "us");
  expect(within(next).getAllByText(/^Release \d/)).toHaveLength(6);
  expect(next).toHaveTextContent("Tomorrow");
  expect(next).toHaveTextContent("08:30 ET · BLS");
  expect(next).toHaveTextContent("Provisional date");
  expect(within(next).getAllByRole("link", { name: "Jobs" })[0]).toHaveAttribute("href", "?tab=jobs");
  fireEvent.click(within(next).getByRole("button", { name: "Show all 8" }));
  expect(within(next).getAllByText(/^Release \d/)).toHaveLength(8);
});

it("says a release is out but not in the tracker, never that it was updated", async () => {
  const { next, latest } = await lists([release(1, "2026-12-17", "awaiting")]);
  expect(latest).toHaveTextContent("Out, not in the tracker yet");
  expect(latest).toHaveTextContent("08:30 UK time");
  expect(next).toHaveTextContent("No more releases in the calendar.");
});

it("calls a date provisional only while the release is still to come", async () => {
  const { next, latest } = await lists([release(1, "2026-12-10", "in_dashboard", { provisional: true }), release(2, "2026-12-17", "awaiting", { provisional: true }), release(3, "2026-12-22", "upcoming", { provisional: true })]);
  expect(latest).not.toHaveTextContent("Provisional date");
  expect(next).toHaveTextContent("Provisional date");
});

it("opens on the next release day, with a countdown and that day's releases", async () => {
  await setup([release(1, "2026-12-16", "in_dashboard"), release(2, "2026-12-22", "upcoming")]);
  const ahead = screen.getByRole("list", { name: "Next release days" });
  expect(within(ahead).getAllByRole("listitem", { name: undefined })[0]).toHaveTextContent(/Tuesday22 Decin 4 days08:30Release 2BLS/);
  const agenda = screen.getByRole("region", { name: "The chosen day's releases" });
  expect(agenda).toHaveTextContent(/Tuesday,? 22 December in 4 days/);
  fireEvent.click(screen.getByRole("button", { name: /^Wednesday,? 16 December 2026: Release 1, in the tracker/ }));
  expect(agenda).toHaveTextContent("Release 1");
  expect(screen.getByRole("gridcell", { selected: true })).toHaveTextContent("16");
});

it("marks a release that is out but missing apart from those held and to come", async () => {
  await setup([release(1, "2026-12-16", "in_dashboard"), release(2, "2026-12-17", "awaiting"), release(3, "2026-12-22", "upcoming")]);
  const grid = screen.getByRole("grid");
  expect(within(grid).getByRole("button", { name: /out, not in the tracker yet/ }).querySelector(".is-missing")).not.toBeNull();
  expect(within(grid).getByRole("button", { name: /Release 1, in the tracker/ }).querySelector(".is-held")).not.toBeNull();
  expect(within(grid).getByRole("button", { name: /Release 3, to come/ }).querySelector(".is-next")).not.toBeNull();
});

it("starts weeks on Monday in the UK and Sunday in the US, and stays within its months", async () => {
  const rows = [release(1, "2026-12-16", "in_dashboard"), release(2, "2027-01-13", "upcoming")];
  await setup(rows);
  expect(screen.getAllByRole("columnheader")[0]).toHaveTextContent("Mon");
  expect(screen.getByRole("button", { name: "Next month" })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Previous month" }));
  expect(screen.getByRole("button", { name: "Previous month" })).toBeDisabled();
  cleanup();
  await setup(rows, "us");
  expect(screen.getAllByRole("columnheader")[0]).toHaveTextContent("Sun");
});

it("moves by day, week and month with the keyboard, one tab stop at a time", async () => {
  await setup([release(1, "2026-12-22", "upcoming"), release(2, "2027-01-13", "upcoming")]);
  const grid = screen.getByRole("grid");
  const stop = () => [...grid.querySelectorAll('[tabindex="0"]')].map((b) => b.dataset.day);
  expect(stop()).toEqual(["2026-12-22"]);
  for (const [key, day] of [["ArrowRight", "2026-12-23"], ["ArrowDown", "2026-12-30"], ["Home", "2026-12-28"], ["PageDown", "2027-01-28"], ["PageDown", "2027-01-28"]]) {
    fireEvent.keyDown(grid, { key });
    expect(stop()).toEqual([day]);
    expect(document.activeElement).toHaveAttribute("data-day", day);
  }
});

it("opens at the day a link names", async () => {
  await setup([release(1, "2026-12-22", "upcoming"), release(2, "2027-01-13", "upcoming")]);
  act(() => window.dispatchEvent(new CustomEvent("dashboard:open-view", { detail: { tab: "overview", anchor: "release-calendar-2027-01-13" } })));
  expect(screen.getByRole("region", { name: "The chosen day's releases" })).toHaveTextContent("Release 2");
});

describe("rate decision outcomes", () => {
  it("says what was decided, in words, from the calendar's outcome", async () => {
    const { outcomeText } = await import("./ReleaseCalendar");
    expect(outcomeText({ publisher: "Bank of England", outcome: { rate: 4, previous: 4, change: 0, decision: "held" } })).toBe("Bank Rate held at 4%");
    expect(outcomeText({ publisher: "Federal Reserve", outcome: { rate: [4, 4.25], previous: [3.75, 4], change: 0.25, decision: "raised" } })).toBe("Fed raised the target range to 4.00–4.25%");
    expect(outcomeText({ publisher: "Federal Reserve", outcome: null })).toBeNull();
  });
});

describe("the redesigned month", () => {
  it("shows two chips a day then +n more, rings today, mutes weekends, fades past days", async () => {
    await setup([release(1, "2026-12-22", "upcoming"), release(2, "2026-12-22", "upcoming"), release(3, "2026-12-22", "upcoming"), release(4, "2026-12-16", "in_dashboard")]);
    const grid = screen.getByRole("grid");
    const busy = grid.querySelector('[data-day="2026-12-22"]');
    expect(busy.querySelectorAll(".release-chip")).toHaveLength(2);
    expect(busy).toHaveTextContent("+1 more");
    expect(busy.querySelector(".release-chip.is-next.is-topic-prices")).not.toBeNull();
    expect(grid.querySelector('[data-day="2026-12-18"]')).toHaveClass("is-today");
    expect(grid.querySelector('[data-day="2026-12-19"]')).toHaveClass("is-weekend");
    expect(grid.querySelector('[data-day="2026-12-16"]')).toHaveClass("is-past");
    expect(grid.querySelector('[data-day="2026-12-16"] .release-chip.is-held .release-chip-tick')).not.toBeNull();
  });

  it("shows the three next release days as cards, and a hovered day in the panel", async () => {
    await setup([release(1, "2026-12-21", "upcoming"), release(2, "2026-12-22", "upcoming"), release(3, "2026-12-23", "upcoming"), release(4, "2026-12-29", "upcoming")]);
    const ahead = screen.getByRole("list", { name: "Next release days" });
    expect(within(ahead).getAllByRole("button")).toHaveLength(3);
    expect(ahead).toHaveTextContent("in 3 days");
    const agenda = screen.getByRole("region", { name: "The chosen day's releases" });
    expect(agenda).toHaveTextContent("Release 1");
    expect(agenda).toHaveTextContent("To come");
    fireEvent.mouseEnter(screen.getByRole("grid").querySelector('[data-day="2026-12-29"]'));
    expect(agenda).toHaveTextContent("Release 4");
    fireEvent.mouseLeave(screen.getByRole("grid"));
    expect(agenda).toHaveTextContent("Release 1");
    // A card picks its day
    fireEvent.click(within(ahead).getAllByRole("button")[2]);
    expect(screen.getByRole("gridcell", { selected: true })).toHaveTextContent("23");
  });

  it("gives a rate decision its own chip with the outcome, and goes back to today", async () => {
    await setup([
      release(1, "2026-12-17", "in_dashboard", { label: "Bank Rate decision", publisher: "Bank of England", tabs: ["money_housing"], outcome: { rate: 4, previous: 4, change: 0, decision: "held" } }),
      release(2, "2027-01-13", "upcoming"),
    ]);
    // Opens on the next release day, in January; Today goes back to December
    expect(screen.getByRole("grid")).toHaveAccessibleName("Releases in January 2027");
    fireEvent.click(screen.getByRole("button", { name: "Today" }));
    const chip = screen.getByRole("grid").querySelector('[data-day="2026-12-17"] .release-chip');
    expect(chip).toHaveClass("is-topic-rate");
    expect(chip).toHaveTextContent("Held at 4%");
    expect(screen.getByRole("grid")).toHaveAccessibleName("Releases in December 2026");
    expect(screen.getByRole("gridcell", { selected: true })).toHaveTextContent("18");
  });
});
