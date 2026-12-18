import { afterEach, beforeEach, expect, it } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import ReleaseCards from "./ReleaseCards";
import { ReleasesProvider } from "../../utils/releases";
import { CountryProvider } from "../../utils/country";
import { serveFixtures, stopServing } from "../../test/fixtureFetch";

const release = (n, date, status, more = {}) => ({ id: `r${n}`, label: `Release ${n}`, date, time: "08:30", status, publisher: "BLS", tabs: ["prices", "jobs"], ...more });
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 0)));
const now = new Date("2026-12-18T15:00:00Z");

async function setup(releases, country = null) {
  const cards = (
    <ReleasesProvider value={{ releases }}>
      <ReleaseCards now={now} />
    </ReleasesProvider>
  );
  render(country ? <CountryProvider country={country}>{cards}</CountryProvider> : cards);
  await settle();
  return { next: screen.getByRole("article", { name: "Coming next" }), latest: screen.getByRole("article", { name: "Latest updates" }) };
}

beforeEach(() => serveFixtures());
afterEach(() => {
  cleanup();
  stopServing();
});

it("shows six of a longer list, then all of it, with times in the country's clock and links to its tabs", async () => {
  const { next } = await setup(Array.from({ length: 8 }, (_, i) => release(i, `2026-12-${19 + i}`, "upcoming", { provisional: i === 0 })), "us");
  expect(within(next).getAllByText(/^Release \d/)).toHaveLength(6);
  expect(next).toHaveTextContent("Tomorrow");
  expect(next).toHaveTextContent("BLS · 08:30 ET");
  expect(next).toHaveTextContent("Provisional date");
  expect(within(next).getAllByRole("link", { name: "Jobs" })[0]).toHaveAttribute("href", "?tab=jobs");
  fireEvent.click(within(next).getByRole("button", { name: "Show all 8" }));
  expect(within(next).getAllByText(/^Release \d/)).toHaveLength(8);
});

it("says a release is out but not in the tracker, never that it was updated", async () => {
  const { next, latest } = await setup([release(1, "2026-12-17", "awaiting")]);
  expect(latest).toHaveTextContent("Out, not in the tracker yet");
  expect(latest).toHaveTextContent("08:30 UK time");
  expect(next).toHaveTextContent("No more releases in the calendar.");
});

it("calls a date provisional only while the release is still to come", async () => {
  const { next, latest } = await setup([release(1, "2026-12-10", "in_dashboard", { provisional: true }), release(2, "2026-12-17", "awaiting", { provisional: true }), release(3, "2026-12-22", "upcoming", { provisional: true })]);
  expect(latest).not.toHaveTextContent("Provisional date");
  expect(next).toHaveTextContent("Provisional date");
});
