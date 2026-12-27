import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import Dial, { changeBadge, dialCsv, dialPosition, referenceTexts, shortPeriod } from "./Dial";
import DialStrip from "./DialStrip";
import { arcSegments, bandBaseline, windowBaseline, zChipText, zOf } from "./dialScale";
import { readDials } from "../../utils/dataContract";
import { tileTone } from "../../utils/deviation";
import { DIALS } from "../../utils/views";
import { US_DIALS } from "../../countries/us";
import { CountryProvider } from "../../utils/country";
import { fixture, serveFixtures, stopServing } from "../../test/fixtureFetch";

const dials = readDials(fixture("dials.json"));
const spec = (key) => DIALS.find((d) => d.key === key);

beforeEach(() => serveFixtures());
afterEach(() => {
  cleanup();
  stopServing();
});

describe("dialPosition", () => {
  it("places a value on its scale and pins one beyond either end", () => {
    expect(dialPosition(5, { min: 0, max: 10 })).toEqual({ t: 0.5, pinned: null });
    expect(dialPosition(12, { min: 0, max: 10 })).toEqual({ t: 1, pinned: "above" });
    expect(dialPosition(-3, { min: -1.5, max: 1.5 })).toEqual({ t: 0, pinned: "below" });
    expect(dialPosition(null, { min: 0, max: 10 }).t).toBeNull();
  });
});

describe("the distance from the 2016-19 average", () => {
  it("takes the average and SD from the dial's band (average ± 1 SD)", () => {
    const base = bandBaseline(dials.prices.references);
    expect(base.mean).toBe(1.91);
    expect(base.sd).toBeCloseTo(0.86, 6);
    expect(bandBaseline(dials.pay.references)).toBeNull();
  });

  it("computes a window's sample SD (ddof 1), as the pipeline does", () => {
    const points = [
      { period: "2015-12", value: 100 },
      { period: "2016-01", value: 1 },
      { period: "2017-06", value: 2 },
      { period: "2019-12", value: 3 },
      { period: "2020-01", value: 100 },
    ];
    const base = windowBaseline(points);
    expect(base.mean).toBe(2);
    expect(base.sd).toBe(1);
    expect(windowBaseline(points, undefined, { sdFloor: 1.5 }).sd).toBe(1.5);
  });

  it("words the chip by the size of the distance", () => {
    expect(zChipText(1.97)).toBe("2.0 SD above 2016-19 avg");
    expect(zChipText(-1.24)).toBe("1.2 SD below 2016-19 avg");
    expect(zChipText(0.49)).toBe("Near the 2016-19 average");
    expect(zChipText(-0.3)).toBe("Near the 2016-19 average");
    expect(zChipText(1.97, { signed: true })).toBe("+2.0 SD above 2016-19 avg");
    expect(zChipText(null)).toBeNull();
  });

  it("paints the arc piece by piece on the tiles' scale, capped at 3 SD", () => {
    const base = bandBaseline(dials.prices.references);
    // CPI: lower is better (dials.json good)
    expect(dials.prices.good).toBe("lower");
    const pieces = arcSegments(dials.prices.scale, base, dials.prices.good);
    expect(pieces).toHaveLength(60);
    // Each piece is the tile colour of its own middle value
    for (const piece of pieces) {
      const middle = ((piece.t0 + piece.t1) / 2) * 10;
      expect(piece.colour).toBe(tileTone(zOf(middle, base), "lower").background);
    }
    // Blue at 0% (below the average: better), red at 10% (far above: worse, capped)
    expect(pieces[0].z).toBeLessThan(-2);
    expect(tileTone(pieces[0].z, "lower").side).toBe("better");
    expect(pieces.at(-1).colour).toBe(tileTone(3, "lower").background);
    expect(tileTone(3, "lower").side).toBe("worse");
    // For growth, higher is better: the same distance above the average is blue
    expect(arcSegments(dials.prices.scale, base, "higher").at(-1).colour).toBe(tileTone(3, "higher").background);
    expect(tileTone(3, "higher").side).toBe("better");
    expect(arcSegments(dials.pay.scale, null)).toEqual([]);
  });
});

describe("a dial", () => {
  it("gives the gauge a text equivalent with the value, period, scale, references and distance", () => {
    render(<Dial spec={spec("prices")} dial={dials.prices} />);
    const gauge = screen.getByRole("img");
    expect(gauge).toHaveAccessibleName(
      "Prices: Consumer prices index, change on a year earlier, 3.6% in October 2026. Scale 0% to 10%. 2% target. 2016-19 average ± 1 SD: 1.9%, 1.1% to 2.8%. OBR October 2026 forecast for this quarter: 3.4%. 2.0 SD above the 2016-19 average.",
    );
    expect(screen.getByText("3.6%", { selector: ".dial-value" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "History: CPI, 12-month rate" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /How it works/ })).toBeInTheDocument();
  });

  it("lays out its header, measure line, value with change, chip and short foot", () => {
    render(<Dial spec={spec("prices")} dial={dials.prices} />);
    const card = screen.getByRole("article", { name: "Prices" });
    // Header: title left, period and Download right
    const header = card.querySelector(".dial-header");
    expect(header.querySelector(".dial-period")).toHaveTextContent("Oct 2026");
    expect(within(header).getByRole("button", { name: "Download Prices" })).toBeInTheDocument();
    // The measure's plain name, its definition in an InfoTip
    expect(card.querySelector(".dial-measure-text")).toHaveTextContent("CPI inflation");
    expect(within(card).getByRole("button", { name: /^About CPI, 12-month rate\. .*Definition: Consumer prices index, change on a year earlier/ })).toBeInTheDocument();
    // The change as a small arrow and points, the sentence for screen readers
    expect(card.querySelector(".dial-change")).toHaveTextContent("+0.1 pts");
    expect(card.querySelector(".dial-change")).toHaveClass("is-flat");
    expect(card.querySelector(".dial-reading .policy-sr-only")).toHaveTextContent("in October 2026, broadly flat from 3.5% in September 2026.");
    // The chip in the tile's colours
    const chip = card.querySelector(".dial-chip");
    expect(chip).toHaveTextContent("2.0 SD above 2016-19 avg");
    // CPI is better lower: 2 SD above its average is on the red (worse) side
    const tone = tileTone(zOf(3.6, bandBaseline(dials.prices.references)), "lower");
    expect(tone.side).toBe("worse");
    expect(chip.style.background).toBe(tone.backgroundVar);
    expect(chip.style.color).toBe(tone.textVar);
    // The foot: the dates as tags
    expect(card.querySelector(".dial-foot .date-tag.is-data")).toHaveTextContent("Oct 2026");
    // Eight rows, the same in every card (subgrid)
    expect(card.children).toHaveLength(8);
  });

  it("draws the arc in coloured pieces with dark ticks for the target and the OBR forecast", () => {
    render(<Dial spec={spec("prices")} dial={dials.prices} />);
    const gauge = screen.getByRole("img");
    const pieces = gauge.querySelectorAll(".dial-segment");
    expect(pieces).toHaveLength(60);
    expect(new Set([...pieces].map((p) => p.getAttribute("stroke"))).size).toBeGreaterThan(10);
    expect(gauge.querySelector(".dial-tick.is-target line")).not.toBeNull();
    expect(gauge.querySelector(".dial-tick.is-obr_forecast circle")).not.toBeNull();
    expect(gauge.querySelector(".dial-needle")).not.toBeNull();
  });

  it("keeps a neutral arc and no chip without a 2016-19 baseline, with the same rows", () => {
    render(<Dial spec={spec("pay")} dial={dials.pay} />);
    const card = screen.getByRole("article", { name: "Pay" });
    expect(card.querySelector(".dial-segment")).toBeNull();
    expect(card.querySelector(".dial-track")).not.toBeNull();
    expect(card.querySelector(".dial-chip")).toBeNull();
    expect(card.children).toHaveLength(8);
  });

  it("says near the average within half an SD, and below it (better for unemployment) in blue", () => {
    const { unmount } = render(<Dial spec={spec("jobs")} dial={{ ...dials.jobs, value: 4.5 }} />);
    expect(document.querySelector(".dial-chip")).toHaveTextContent("Near the 2016-19 average");
    unmount();
    render(<Dial spec={spec("jobs")} dial={{ ...dials.jobs, value: 3.6 }} />);
    expect(document.querySelector(".dial-chip")).toHaveTextContent("1.6 SD below 2016-19 avg");
    expect(document.querySelector(".dial-chip").style.background).toContain("--c-dev-better");
    // The chip's words keep the true direction
    expect(document.querySelector(".dial-chip")).toHaveTextContent("below");
  });

  it("takes its subtitle from the plan, not the file, with the window's last month", async () => {
    const { dialSubtitle } = await import("./Dial");
    expect(dialSubtitle(spec("jobs").subtitle, { period_name: "July to September 2026" })).toBe("Labour Force Survey, 3 months to September 2026; no official target");
    expect(dialSubtitle(spec("jobs").subtitle, null)).toBe("Labour Force Survey, 3-month averages; no official target");
    expect(spec("pay").subtitle).toBe("Average weekly earnings, regular pay, deflated by CPIH (ONS's headline measure)");
  });

  it("says when its series is not updated on time, in its foot", async () => {
    render(<Dial spec={spec("prices")} dial={{ ...dials.prices, status: "stale", release: { last_release: "2026-11-18" } }} />);
    const late = document.querySelector(".dial-foot .is-late");
    expect(late).toHaveTextContent("Late");
    fireEvent.mouseEnter(late);
    await waitFor(() => expect(screen.getByRole("tooltip")).toHaveTextContent("Not updated since 18 Nov 2026"));
  });

  it("pins a value off the scale and still prints it in full", () => {
    render(<Dial spec={spec("growth")} dial={dials.growth} />);
    expect(screen.getByRole("img")).toHaveAccessibleName(expect.stringContaining("2.1% in September 2026, beyond the top of the −1.5% to 1.5% scale"));
    expect(screen.getByText(/2\.1%/, { selector: ".dial-value" })).toHaveTextContent("2.1% (off the scale)");
    expect(document.querySelector(".dial-pin")).not.toBeNull();
    expect(document.querySelector(".dial-change")).toHaveTextContent("+1.9 pts");
    expect(document.querySelector(".dial-change")).toHaveClass("is-up");
  });

  it("uses the publisher's period labels, short in the header", () => {
    render(<Dial spec={spec("jobs")} dial={dials.jobs} />);
    expect(document.querySelector(".dial-period")).toHaveTextContent("Jul-Sep 2026");
    expect(document.querySelector(".dial-reading .policy-sr-only")).toHaveTextContent("in July to September 2026, broadly flat from 4.7% in June to August 2026.");
    expect(shortPeriod("August to October 2026")).toBe("Aug-Oct 2026");
    expect(shortPeriod("November 2026")).toBe("Nov 2026");
  });

  it("badges the change on the previous release", () => {
    expect(changeBadge(dials.pay)).toEqual({ direction: "down", amount: expect.closeTo(-0.5, 6), text: "−0.5 pts" });
    expect(changeBadge({ ...dials.pay, previous: null })).toBeNull();
    expect(changeBadge({ value: 3.6, previous: { value: 3.6 }, unit: "percent" }).text).toBe("0.0 pts");
  });

  it("lists its references in words, never by colour alone", () => {
    const fmt = (v) => `${v}%`;
    expect(referenceTexts(dials.pay, fmt)).toEqual([]);
    expect(referenceTexts(dials.growth, fmt)).toEqual(["OBR forecast: 0.3%"]);
  });

  it("downloads its recent values with the band and marks as CSV", () => {
    const base = bandBaseline(dials.prices.references);
    const csv = dialCsv({ dial: dials.prices, title: "Prices", measure: "CPI inflation", base });
    const lines = csv.replace(/^﻿/, "").split("\r\n");
    expect(lines[0]).toBe("# Prices: CPI inflation");
    const header = lines.find((l) => l.startsWith("Period,"));
    expect(header).toBe("Period,\"CPI, 12-month rate\",Distance from the 2016-19 average (SD),2016-19 average,2016-19 average minus 1 SD,2016-19 average plus 1 SD,2% target,OBR October 2026 forecast for this quarter");
    expect(lines.filter((l) => /^\d{4}-\d{2},/.test(l))).toHaveLength(24);
    expect(lines.find((l) => l.startsWith("2026-10,"))).toBe("2026-10,3.6,1.97,1.91,1.05,2.77,2,3.4");
    // No line: the latest value alone
    const jobs = dialCsv({ dial: dials.jobs, title: "Jobs", measure: "Unemployment rate", base: bandBaseline(dials.jobs.references) });
    expect(jobs.split("\r\n").filter((l) => /^\d{4}-\d{2},/.test(l))).toHaveLength(1);
  });

  it("says when its figure is not published, in the same rows", () => {
    render(<Dial spec={spec("pay")} dial={null} status="missing" />);
    expect(screen.getByRole("heading", { level: 3, name: "Pay" })).toBeInTheDocument();
    expect(screen.getByText("The latest figure appears here once the data is published.")).toBeInTheDocument();
    expect(screen.queryByRole("img")).toBeNull();
  });
});

describe("the marks on a dial", () => {
  it("names each mark in a tooltip on focus, hover or tap, in order, with a key of the marks used", () => {
    render(<Dial spec={spec("prices")} dial={dials.prices} />);
    const card = screen.getByRole("article", { name: "Prices" });
    const layer = within(card).getByRole("group", { name: "Prices: the marks on the dial" });
    const marks = within(layer).getAllByRole("button");
    // Needle first, then the target, any forecast, and the arc last
    expect(marks[0]).toHaveAccessibleName(/^Latest: 3\.6% \(Oct 2026\)/);
    expect(marks[1]).toHaveAccessibleName(/^Bank of England's 2% target/);
    expect(marks.at(-1)).toHaveAccessibleName(/^2016-19 average 1\.9%, ±1 SD band/);
    for (const mark of marks) expect(mark).toHaveAttribute("tabindex", "0");
    fireEvent.focus(marks[1]);
    expect(within(card).getByRole("tooltip")).toHaveTextContent("Bank of England's 2% target");
    fireEvent.blur(marks[1]);
    expect(within(card).queryByRole("tooltip")).toBeNull();
    fireEvent.mouseEnter(marks[0]);
    expect(within(card).getByRole("tooltip")).toHaveTextContent("Latest: 3.6% (Oct 2026)");
    fireEvent.keyDown(document, { key: "Escape" });
    expect(within(card).queryByRole("tooltip")).toBeNull();
    // The key lists only this dial's marks
    const key = within(card).getByRole("list", { name: "Marks on the dial" });
    expect(within(key).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["Target", "OBR forecast"]);
    // Still one image: the gauge
    expect(within(card).getAllByRole("img")).toHaveLength(1);
  });
});

describe("the dial strip", () => {
  it("draws the four dials from dials.json, with one colour legend under them", async () => {
    render(<DialStrip />);
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
    const strip = screen.getByRole("region", { name: "Headline dials" });
    expect(within(strip).getAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual(["Prices", "Jobs", "Pay", "Growth"]);
    expect(strip.querySelectorAll("svg.dial-gauge")).toHaveLength(4);
    const legend = within(strip).getByRole("group", { name: "Dial colours" });
    expect(within(legend).getByRole("img", { name: /Colour scale: blue where a measure is better than its 2016-19 average, red where it is worse/ })).toBeInTheDocument();
    expect(legend).toHaveTextContent("Better than the 2016-19 average");
    expect(legend).toHaveTextContent("Worse");
    // All four dials say which way is better, so no neutral key
    expect(legend.querySelector(".deviation-neutral")).toBeNull();
    expect(strip.querySelectorAll(".legend-box")).toHaveLength(1);
  });
});

describe("3-month window labels", () => {
  it("labels LFS points, keyed by the middle month, by their window", async () => {
    const { windowOffset, windowLabel } = await import("./Dial");
    const jobs = { period: "2026-08", period_name: "July to September 2026" };
    expect(windowOffset(jobs)).toBe(1);
    expect(windowLabel("2026-08", 1)).toBe("Jul-Sep 2026");
    expect(windowLabel("2026-01", 1)).toBe("Dec-Feb 2026");
    expect(windowOffset({ period: "2026-10", period_name: "August to October 2026" })).toBe(0);
    expect(windowOffset({ period: "2026-10", period_name: "October 2026" })).toBeNull();
  });
});

describe("the US Growth dial's GDPNow mark", () => {
  const mark = {
    kind: "nowcast",
    value: 0.8,
    period: "2026-Q4",
    label: "Atlanta Fed GDPNow for Q4 2026 (model estimate, 23 Dec 2026)",
    source: "Federal Reserve Bank of Atlanta, GDPNow",
    url: "https://www.atlantafed.org/research-and-data/data/gdpnow",
    date: "2026-12-23",
    next_update: "2027-01-04",
    expires: "2027-01-13T05:00:00Z",
  };
  const file = (nowcast) => [
    {
      id: "growth",
      series: "gdp_saar",
      label: "Real GDP, quarter on quarter at an annual rate",
      good: "higher",
      unit: "percent",
      decimals: 1,
      value: 4.3,
      period: "2026-Q3",
      period_name: "July to September 2026",
      scale: { min: -4, max: 8 },
      references: [
        { kind: "baseline_band", value: 2.675, low: 1.6095, high: 3.7405, label: "2016-19 average ± 1 standard deviation", source: "x" },
        { kind: "zero_line", value: 0, label: "Zero", source: null },
        { kind: "cbo_projection", value: 2.36, period: "2026", label: "CBO projection for 2026 (calendar-year growth)", source: "CBO" },
        ...(nowcast ? [nowcast] : []),
      ],
      sparkline: [],
      how_it_works: {},
    },
  ];
  const show = (nowcast) =>
    render(
      <CountryProvider country="us">
        <Dial spec={US_DIALS.find((d) => d.key === "growth")} dial={readDials(file(nowcast)).growth} />
      </CountryProvider>,
    );

  beforeEach(() => vi.spyOn(Date, "now").mockReturnValue(Date.parse("2026-12-27T12:00:00Z")));
  afterEach(() => vi.restoreAllMocks());

  it("is a ringed tick with its own words, and the needle stays the official figure", () => {
    const { container } = show(mark);
    expect(container.querySelectorAll(".dial-tick.is-nowcast")).toHaveLength(1);
    expect(container.querySelector(".dial-value").textContent).toBe("4.3%");
    expect(screen.getByText("GDPNow model estimate, Q4")).toBeTruthy();
    expect(screen.getByRole("button", { name: `${mark.label}: 0.8%. Source: ${mark.source}` })).toBeTruthy();
    expect(screen.getByRole("img", { name: /Growth: .* 4\.3% in July to September 2026.*GDPNow for Q4 2026 \(model estimate, 23 Dec 2026\): 0\.8%/ })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "How it works" }));
    expect(screen.getByText(/Longer tick with a ring/).textContent).toContain(mark.label);
    expect(screen.getByText(/not an official forecast of the/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Federal Reserve Bank of Atlanta" }).getAttribute("href")).toBe(mark.url);
  });

  it("moves nothing else on the dial and stays out of its CSV", () => {
    const parts = (c) => [".dial-needle", ".dial-segment", ".dial-chip", ".dial-scale", ".is-cbo_projection", ".is-zero_line"].flatMap((q) => [...c.querySelectorAll(q)].map((n) => n.outerHTML));
    const without = show(null);
    const before = parts(without.container);
    expect(screen.queryByText(/GDPNow/)).toBeNull();
    without.unmount();
    expect(parts(show(mark).container)).toEqual(before);
    expect(dialCsv({ dial: readDials(file(mark)).growth, title: "Growth", measure: "GDP", base: null, country: "us" })).not.toMatch(/GDPNow|Atlanta/);
  });

  it("goes when it expires, however old the file is", () => {
    Date.now.mockReturnValue(Date.parse(mark.expires));
    const { container } = show(mark);
    expect(container.querySelector(".is-nowcast")).toBeNull();
    expect(container.textContent).not.toContain("GDPNow");
  });

  it("beyond the scale is not drawn, and How it works says so", () => {
    const { container } = show({ ...mark, value: -5.2 });
    expect(container.querySelector(".is-nowcast")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "How it works" }));
    expect(screen.getByText(/Off the scale, so not drawn/).textContent).toContain("5.2%");
  });
});
