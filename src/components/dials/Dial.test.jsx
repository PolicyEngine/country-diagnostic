import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act, cleanup, render, screen, within } from "@testing-library/react";
import Dial, { dialPosition, referenceTexts } from "./Dial";
import DialStrip from "./DialStrip";
import { readDials } from "../../utils/dataContract";
import { DIALS } from "../../utils/views";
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

describe("a dial", () => {
  it("gives the gauge a text equivalent with the value, period, scale and references", () => {
    render(<Dial spec={spec("prices")} dial={dials.prices} />);
    const gauge = screen.getByRole("img");
    expect(gauge).toHaveAccessibleName(
      "Prices: Consumer prices index, change on a year earlier, 3.6% in October 2026. Scale 0% to 10%. 2% target. 2016-19 average ± 1 SD: 1.9%, 1.1% to 2.8%. OBR October 2026 forecast for this quarter: 3.4%.",
    );
    expect(screen.getByText("3.6%", { selector: ".dial-value" })).toBeInTheDocument();
    expect(screen.getByText("Broadly flat from 3.5% in September 2026.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "History: CPI, 12-month rate" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /How it works/ })).toBeInTheDocument();
  });

  it("takes its subtitle from the plan, not the file, with the window's last month", async () => {
    const { dialSubtitle } = await import("./Dial");
    expect(dialSubtitle(spec("jobs").subtitle, { period_name: "July to September 2026" })).toBe("Labour Force Survey, 3 months to September 2026; no official target");
    expect(dialSubtitle(spec("jobs").subtitle, null)).toBe("Labour Force Survey, 3-month averages; no official target");
    expect(spec("pay").subtitle).toBe("Average weekly earnings, regular pay, deflated by CPIH (ONS's headline measure)");
  });

  it("says when its series is not updated on time", () => {
    render(<Dial spec={spec("prices")} dial={{ ...dials.prices, status: "stale", release: { last_release: "2026-11-18" } }} />);
    expect(screen.getByText("Not updated since 18 Nov 2026")).toBeInTheDocument();
  });

  it("pins a value off the scale and still prints it in full", () => {
    render(<Dial spec={spec("growth")} dial={dials.growth} />);
    expect(screen.getByRole("img")).toHaveAccessibleName(expect.stringContaining("2.1% in September 2026, beyond the top of the −1.5% to 1.5% scale"));
    expect(screen.getByText(/2\.1%/, { selector: ".dial-value" })).toHaveTextContent("2.1% (off the scale)");
    expect(document.querySelector(".dial-pin")).not.toBeNull();
    expect(screen.getByText("Up from 0.2% in August 2026.")).toBeInTheDocument();
  });

  it("uses the publisher's period labels", () => {
    render(<Dial spec={spec("jobs")} dial={dials.jobs} />);
    expect(screen.getByText("July to September 2026")).toBeInTheDocument();
    expect(screen.getByText("Broadly flat from 4.7% in June to August 2026.")).toBeInTheDocument();
  });

  it("lists its references in words, never by colour alone", () => {
    const fmt = (v) => `${v}%`;
    expect(referenceTexts(dials.pay, fmt)).toEqual([]);
    expect(referenceTexts(dials.growth, fmt)).toEqual(["OBR forecast: 0.3%"]);
  });

  it("says when its figure is not published", () => {
    render(<Dial spec={spec("pay")} dial={null} status="missing" />);
    expect(screen.getByRole("heading", { level: 3, name: "Pay" })).toBeInTheDocument();
    expect(screen.getByText("The latest figure appears here once the data is published.")).toBeInTheDocument();
    expect(screen.queryByRole("img")).toBeNull();
  });
});

describe("the dial strip", () => {
  it("draws the four dials from dials.json", async () => {
    render(<DialStrip />);
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
    const strip = screen.getByRole("region", { name: "Headline dials" });
    expect(within(strip).getAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual(["Prices", "Jobs", "Pay", "Growth"]);
    expect(within(strip).getAllByRole("img")).toHaveLength(4);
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
