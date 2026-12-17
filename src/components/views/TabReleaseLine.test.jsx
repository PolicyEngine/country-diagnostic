/** A tab's opening line: data through, next update, "and N more", the last 7 days. */
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import TabReleaseLine from "./TabReleaseLine";
import { ReleasesProvider } from "../../utils/releases";

const RELEASES = [
  { id: "cpi-nov", date: "2026-12-16", time: "07:00", label: "CPI", tabs: ["prices"], status: "in_dashboard" },
  { id: "ppi-nov", date: "2026-12-16", time: "07:00", label: "Producer prices", tabs: ["prices"], status: "awaiting" },
  { id: "bank-rate", date: "2026-12-11", time: "12:00", label: "Bank Rate", tabs: ["money_housing"], status: "awaiting" },
  { id: "cpi-dec", date: "2027-01-20", time: "07:00", label: "CPI", tabs: ["prices"], status: "upcoming" },
  { id: "ppi-dec", date: "2027-01-21", time: "07:00", label: "Producer prices", tabs: ["prices"], status: "upcoming" },
];

const show = (tab, through = {}) =>
  render(
    <ReleasesProvider value={{ releases: RELEASES, today: "2026-12-17" }} dataThroughByTab={through}>
      <TabReleaseLine tab={tab} />
    </ReleasesProvider>,
  );

afterEach(cleanup);

describe("TabReleaseLine", () => {
  it("names the data's end, the next update and how many more follow", () => {
    show("prices", { prices: "November 2026" });
    const line = document.querySelector(".tab-release-line");
    expect(line).toHaveTextContent("Data through November 2026");
    expect(line).toHaveTextContent("Next update: CPI, Wed 20 Jan, 07:00");
    expect(screen.getByRole("button", { name: /^and 1 more: Producer prices/ })).toBeInTheDocument();
  });

  it("marks the last 7 days' releases in the tracker or due shortly", () => {
    show("prices");
    const line = document.querySelector(".tab-release-line");
    expect(line).toHaveTextContent("CPI, 16 Dec in the tracker");
    expect(line).toHaveTextContent("Producer prices, 16 Dec — due in the tracker shortly");
  });

  it("reads Bank Rate awaiting as upcoming data", () => {
    show("money_housing");
    expect(document.querySelector(".tab-release-line")).toHaveTextContent("Bank Rate, 11 Dec — upcoming data");
  });

  it("is absent on Households and Sources and methods", () => {
    show("households", { households: "2027-28" });
    expect(document.querySelector(".tab-release-line")).toBeNull();
  });
});
