/**
 * What the Download menus write, card by card: the whole chart in the
 * images (both panels, the marks of its key, no folded text, no blank
 * band), and the card's own dates, choices and units in the CSV.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";

const saved = [];
vi.mock("./utils/downloadFile", async (load) => {
  const real = await load();
  return {
    ...real,
    downloadFile: (content, filename) => saved.push({ content: String(content), filename }),
    downloadSvg: (content, filename) => saved.push({ content: String(content), filename }),
  };
});

const { default: TimeSeriesCard } = await import("./components/charts/TimeSeriesCard");
const { default: YieldGapCard } = await import("./components/cards/YieldGapCard");
const { default: ChartCard } = await import("./components/ChartCard");
const { UpratingHistory, UpratingNow } = await import("./components/cards/HouseholdCards");
const { default: ForecastVintagesChart } = await import("./components/charts/ForecastVintagesChart");
const { DownloadContext, cardSelection } = await import("./utils/downloadContext");
const { buildDomSvg } = await import("./utils/exportDomAsSvg");
const { buildChartSvg, contentBox } = await import("./utils/exportChartAsSvg");
const { buildChartCsv, unpublishedCsv } = await import("./utils/chartCsv");
const { CHART_COLOURS } = await import("./utils/chartTheme");
const { serveFixtures, stopServing } = await import("./test/fixtureFetch");

const settle = async (rounds = 6) => {
  for (let i = 0; i < rounds; i += 1) await act(() => new Promise((r) => setTimeout(r, 0)));
};
const rect = (left, top, width, height) => ({ x: left, y: top, left, top, width, height, right: left + width, bottom: top + height, toJSON() {} });

// jsdom has no layout: an element's box is its data-box ("left,top,width,height")
beforeEach(() => {
  saved.length = 0;
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function box() {
    const own = this.closest?.("[data-box]")?.dataset.box;
    return own ? rect(...own.split(",").map(Number)) : rect(0, 0, 800, 400);
  });
  // Nor images: the logo fails at once, and is left out
  vi.stubGlobal(
    "Image",
    class {
      set src(_) {
        setTimeout(() => this.onerror?.(), 0);
      }
    },
  );
  // Nor text widths
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ measureText: (text) => ({ width: text.length * 7 }) });
  Range.prototype.getClientRects = function lines() {
    return [this.startContainer.parentElement.getBoundingClientRect()];
  };
});
afterEach(() => {
  cleanup();
  stopServing();
  vi.unstubAllGlobals();
  delete Range.prototype.getClientRects;
  vi.restoreAllMocks();
});

async function download(format) {
  fireEvent.click(screen.getByRole("button", { name: /^Download / }));
  fireEvent.click(document.querySelector(`[data-format="${format}"]`));
  await settle(12);
  expect(saved).toHaveLength(1);
  return saved[0].content;
}

const months = ["2025-01", "2025-02", "2025-03"];

describe("two-panel cards' images", () => {
  it("draw every panel of a series card", async () => {
    render(
      <TimeSeriesCard
        id="two"
        title="Two panels"
        rows={months.map((period, i) => ({ period, a: i + 1, b: 100 + i }))}
        series={[{ key: "a", label: "First" }, { key: "b", label: "Second" }]}
        panels={[
          { keys: ["a"], label: "Upper panel", yFormat: (v) => `${v} upper` },
          { keys: ["b"], label: "Lower panel", yFormat: (v) => `${v} lower` },
        ]}
      />,
    );
    await settle();
    const svg = await download("svg");
    expect(svg).toContain("upper");
    expect(svg).toContain("lower");
  });

  it("draw the yields and the gap under them", async () => {
    const series = (id, value) => ({
      schema_version: 1,
      id,
      label: id,
      unit: "percent",
      frequency: "monthly",
      source: { publisher: "Bank of England" },
      observations: months.map((period, i) => ({ period, value: value + i / 10 })),
    });
    serveFixtures({ "series/p.json": series("p", 4), "series/s.json": series("s", 3), "series/l.json": series("l", 5) });
    render(<YieldGapCard card={{ id: "gap", title: "Gap", line: "The gap.", series: ["p", "s", "l"] }} />);
    await settle();
    const svg = await download("svg");
    expect(svg).toContain(">Yields</text>");
    expect(svg).toContain("(percentage points)");
  });
});

describe("an image redrawn from the page", () => {
  const draw = (html) => {
    document.body.innerHTML = html;
    const built = buildDomSvg([document.body.firstElementChild]);
    document.body.innerHTML = "";
    return built;
  };

  it("leaves out the folded part of a closed disclosure, not its summary or an open one's", () => {
    const html = (open) => `<div><details${open}><summary>Show the full breakdown</summary><ul><li>Earnings</li></ul></details></div>`;
    expect(draw(html("")).svg).toContain("Show the full breakdown");
    expect(draw(html("")).svg).not.toContain("Earnings");
    expect(draw(html(" open")).svg).toContain("Earnings");
  });

  it("names no line that is switched off", () => {
    const { svg } = draw('<ul><li><button class="legend-chip is-on">Openings</button></li><li><button class="legend-chip is-off">Quits</button></li></ul>');
    expect(svg).toContain("Openings");
    expect(svg).not.toContain("Quits");
  });

  it("keeps a label's outline under its letters", () => {
    // jsdom's computed styles know no paint-order
    const real = window.getComputedStyle;
    vi.spyOn(window, "getComputedStyle").mockImplementation((element) => {
      const style = real(element);
      const value = /paint-order: (\w+)/.exec(element.getAttribute("style") ?? "")?.[1] ?? "";
      return new Proxy(style, {
        get: (target, name) => (name === "getPropertyValue" ? (prop) => (prop === "paint-order" ? value : target.getPropertyValue(prop)) : target[name]),
      });
    });
    expect(draw('<div><svg><text style="paint-order: stroke">Start</text></svg></div>').svg).toContain("paint-order: stroke");
  });

  it("is as tall as what it draws, and as wide as the card, where a neighbour stretches the card", () => {
    const built = draw('<div data-box="0,0,600,460"><p data-box="0,20,300,200">Amounts</p></div>');
    expect(built.height).toBeLessThan(220);
    expect(built.width).toBeGreaterThanOrEqual(600);
  });
});

describe("a chart image's plot", () => {
  const part = (box, attributes = {}) => {
    const g = document.createElementNS("http://www.w3.org/2000/svg", "g");
    for (const [name, value] of Object.entries(attributes)) g.setAttribute(name, value);
    g.getBBox = () => ({ x: box[0], y: box[1], width: box[2], height: box[3] });
    return g;
  };
  const chart = (clipPath) => {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.innerHTML = '<defs><clipPath id="plot"><rect x="40" y="10" width="500" height="300"/></clipPath></defs>';
    const line = part([40, -277, 500, 600], clipPath ? { "clip-path": "url(#plot)" } : {});
    svg.append(part([0, 5, 560, 330]), line);
    // As browsers do: every part that is shown, clips ignored
    svg.getBBox = () => {
      const top = line.style.display === "none" ? 5 : -277;
      return { x: 0, y: top, width: 560, height: 335 - top };
    };
    return { svg, line };
  };

  it("starts where the drawing does, not where a cut-off line would have reached", () => {
    const { svg, line } = chart(true);
    expect(contentBox(svg)).toEqual({ x: 0, y: 5, width: 560, height: 330 });
    expect(line.style.display).toBe("");
    // A line that is not cut off still counts in full
    expect(contentBox(chart(false).svg).y).toBe(-277);
  });

  it("has a key with the chart's own marks", async () => {
    const container = document.createElement("div");
    container.innerHTML = '<div class="recharts-wrapper"><svg></svg></div>';
    const key = async (type) =>
      new DOMParser()
        .parseFromString((await buildChartSvg({ current: container }, { legendItems: [{ label: "Mark", color: CHART_COLOURS.brand, type }] })).svg, "image/svg+xml")
        .querySelector(".exported-legend g")
        .firstElementChild.tagName;
    expect(await key("dot")).toBe("circle");
    expect(await key("hollow")).toBe("circle");
    expect(await key("diamond")).toBe("path");
    expect(await key("line")).toBe("line");
    expect(await key(undefined)).toBe("rect");
  });

  it("gives the April rises' key a line, a circle and a diamond", async () => {
    serveFixtures();
    render(<UpratingHistory card={{ id: "rises", title: "Benefit rises", line: "" }} />);
    await settle();
    const svg = new DOMParser().parseFromString(await download("svg"), "image/svg+xml");
    const marks = [...svg.querySelectorAll(".exported-legend")].at(-1).children;
    expect([...marks].map((g) => g.firstElementChild.tagName)).toEqual(["line", "circle", "path"]);
  });
});

describe("the choices a file names", () => {
  it("set a slider's value off from its label and leave out a switch that is off, with its note", () => {
    const bar = (pressed) => `<div class="card"><button class="chart-download"></button><div class="control-bar">
      <div class="vintage-slider"><label>Highlight a forecast</label><input type="range"><output>October 2026</output></div>
      <span><button aria-pressed="${pressed}">Show 2020-21 in full</button>${pressed ? "" : "<span>2020-21 cut at £200bn</span>"}</span>
      <div class="control-bar-options"><button><span class="control-bar-summary">Since 2010</span></button></div></div></div>`;
    const read = (pressed) => {
      document.body.innerHTML = `<div class="tab-panel">${bar(pressed)}</div>`;
      const text = cardSelection(document.querySelector(".chart-download"));
      document.body.innerHTML = "";
      return text;
    };
    expect(read(false)).toBe("Highlight a forecast: October 2026 · Since 2010");
    expect(read(true)).toBe("Highlight a forecast: October 2026 · Show 2020-21 in full · Since 2010");
  });

  it("read so on a forecast card", async () => {
    serveFixtures();
    render(<ForecastVintagesChart card={{ id: "f", title: "Forecasts", variable: "gdp", measure: "GDP growth", line: "" }} />);
    await settle();
    expect(screen.getByRole("button", { name: /^Show .* in full$/ }).getAttribute("aria-pressed")).toBe("false");
    const options = /# Options: (.*)/.exec(await download("csv"))[1];
    expect(options).toMatch(/Highlight a forecast: [A-Z][a-z]+ \d{4}/);
    expect(options).not.toMatch(/Show .* in full|cut at/);
  });
});

describe("a CSV's facts", () => {
  const card = (dates) => (
    <DownloadContext.Provider value={{ updated: "26 Dec 2026", dataThrough: "November 2026" }}>
      <ChartCard title="Card" dates={dates} download={{ filename: "card", csv: () => buildChartCsv({ title: "Card", units: "%", columns: [], rows: [] }) }}>
        <p>Plot</p>
      </ChartCard>
    </DownloadContext.Provider>
  );

  it("say how far the card's own data runs, not the tab's", async () => {
    render(card({ text: "Data through October 2026; wages September 2026", series: [] }));
    expect(await download("csv")).toContain("Data through October 2026; wages September 2026 · Updated 26 Dec 2026");
  });

  it("leave it out where the card gives no such date", async () => {
    render(card({ text: "Amounts for 2027", series: [] }));
    const csv = await download("csv");
    expect(csv).not.toContain("Data through");
    expect(csv).toContain("Updated 26 Dec 2026");
  });

  it("give April's benefit rise a unit for each figure", async () => {
    serveFixtures();
    render(<UpratingNow card={{ id: "now", title: "April's benefit rise", line: "" }} />);
    await settle();
    const lines = (await download("csv")).split("\r\n");
    expect(lines).toContain("Figure,Unit,Value");
    const value = (start) => lines.find((l) => l.startsWith(start));
    expect(value("CPI, 12 months") ?? value('"CPI, 12 months')).toMatch(/,Per cent,[\d.]+$/);
    const pounds = lines.filter((l) => /£ a (month|week),[\d.]+$/.test(l));
    expect(pounds.length).toBeGreaterThan(0);
    expect(lines.filter((l) => /£ a (month|week),? ?\d{4}"?,Per cent/.test(l))).toEqual([]);
  });

  it("name no units where there are none", () => {
    const head = (units) => buildChartCsv({ title: "T", units, source: "ONS", columns: [{ key: "a", label: "A" }], rows: [] }).split("\r\n")[1];
    expect(head("None")).toBe("# Source: ONS");
    expect(head("")).toBe("# Source: ONS");
    expect(head(undefined)).toBe("# Source: ONS");
    expect(head("Per cent")).toBe("# Units: Per cent | Source: ONS");
    // The header row stays in place in a file not yet published
    expect(unpublishedCsv(buildChartCsv({ title: "T", source: "ONS", columns: [{ key: "a", label: "A" }], rows: [] }))).toContain("# Source: ONS\r\nA\r\n");
  });
});
