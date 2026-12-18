/** A card's dates as tags: the data's period, the next release and any release out but missing. */
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import CardFoot, { TabDatesContext, tagWords, useCardDates } from "./CardFoot";
import { ReleasesProvider } from "../../utils/releases";

const RELEASES = [
  { id: "ppi-nov", date: "2026-12-16", time: "07:00", label: "Producer prices", tabs: ["prices"], series: ["ppi"], status: "awaiting" },
  { id: "cpi-dec", date: "2027-01-20", time: "07:00", label: "CPI", tabs: ["prices"], series: ["cpi"], status: "upcoming" },
  { id: "ppi-dec", date: "2027-01-21", time: "07:00", label: "Producer prices", tabs: ["prices"], series: ["ppi"], status: "upcoming" },
];

function Foot({ series }) {
  const dates = useCardDates({ text: "Data through August to October 2026", series });
  return (
    <>
      <CardFoot dates={dates} />
      <output>{tagWords(dates).map((w) => w.text).join(" | ")}</output>
    </>
  );
}

const show = (series, tab = null) =>
  render(
    <ReleasesProvider value={{ releases: RELEASES, today: "2026-12-18" }} dataThroughByTab={{ prices: "November 2026" }}>
      <TabDatesContext.Provider value={tab}>
        <Foot series={series} />
      </TabDatesContext.Provider>
    </ReleasesProvider>,
  );

afterEach(cleanup);

describe("a card's date tags", () => {
  it("name the period and the next release, which opens its day in the calendar", () => {
    show(["cpi"]);
    expect(document.querySelector(".is-data")).toHaveTextContent("Aug-Oct 2026");
    const next = screen.getByRole("link", { name: /^Next release: CPI, Wed 20 Jan 2027, 07:00 UK time/ });
    expect(next).toHaveTextContent("Next 20 Jan");
    expect(next).toHaveAttribute("href", "?tab=overview#release-calendar-2027-01-20");
    expect(document.querySelector(".is-missing")).toBeNull();
    expect(screen.getByRole("status")).toHaveTextContent("Aug-Oct 2026 | Next 20 Jan");
  });

  it("show the first alone where no next date is known", () => {
    show([]);
    expect(document.querySelectorAll(".date-tag")).toHaveLength(1);
  });

  it("say a release is out but missing", () => {
    show(["ppi"]);
    expect(document.querySelector(".is-missing")).toHaveTextContent("Producer prices, 16 Dec: not in yet");
  });

  it("cover the whole tab on its first card", () => {
    show(["cpi"], "prices");
    const foot = document.querySelector(".date-tags");
    expect(foot).toHaveTextContent("Data to Nov 2026");
    expect(foot).toHaveTextContent("Next: CPI, Wed 20 Jan, 07:00");
    expect(screen.getByRole("button", { name: /^and 1 more: Producer prices, Thu 21 Jan 2027/ })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "See calendar" })).toHaveAttribute("href", "?tab=overview#release-calendar");
    expect(foot.querySelector(".is-missing")).not.toBeNull();
  });
});
