import { readFileSync, readdirSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import MethodsContent, { METHOD_SECTIONS, allDataFiles, releaseLag, windowShift } from "./MethodsContent";
import { PHONE_QUERY } from "./MethodsParts";
import { leftOut, publisherShort, sourceCode, releaseStatus, seriesRows, seriesView, sortRows } from "./methodsData";
import GlossaryTerm from "../methodology/GlossaryTerm";
import GlossaryList, { GLOSSARY_TERMS, TERM_ICONS, US_GLOSSARY_TERMS } from "./GlossaryList";
import { RegistryContext } from "../../utils/registryContext";
import { ReleasesProvider } from "../../utils/releases";
import { readHeatmap } from "../../utils/dataContract";
import { fixture, serveFixtures, stopServing } from "../../test/fixtureFetch";

const settle = async () => {
  for (let i = 0; i < 3; i += 1) await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
};

afterEach(() => {
  cleanup();
  stopServing();
  delete window.matchMedia;
});

const CPI_URL = "https://api.beta.ons.gov.uk/v1/data?uri=/economy/inflationandpriceindices/timeseries/d7g7/mm23";

const cpi = {
  id: "cpi",
  label: "CPI, 12-month rate",
  short_label: "CPI",
  unit: "percent",
  frequency: "M",
  period_convention: "point",
  transform: "level",
  tab: "prices",
  data_through: "2026-10",
  release: { last_release: "2026-11-18", next_release: "2026-12-16" },
  source: { publisher: "ONS", dataset: "MM23", series_id: "D7G7", url: CPI_URL, licence: "OGL-UK-3.0" },
};
const unemp = {
  id: "unemp_rate",
  label: "Unemployment rate, 16 and over",
  short_label: "Unemployment rate",
  unit: "percent",
  frequency: "M",
  period_convention: "middle_month_of_rolling_quarter",
  transform: "level",
  tab: "jobs",
  data_through: "2026-09",
  typical_lag: "~6 weeks",
  release: { last_release: "2026-12-15", next_release: "2027-01-20" },
  source: { publisher: "ONS", dataset: "LMS", series_id: "MGSX", url: "https://example.org/mgsx", licence: "OGL-UK-3.0" },
};
const mort = {
  id: "mort_2y",
  label: "2-year fixed mortgage rate, 75% LTV",
  short_label: "2-year fixed",
  unit: "percent",
  frequency: "M",
  transform: "level",
  tab: "money_housing",
  data_through: "2026-11",
  release: { last_release: "2026-12-01", next_release: "2027-01-05" },
  source: { publisher: "Bank of England", dataset: "IADB", series_id: "IUMBV34", url: "https://example.org/iumbv34", licence: "OGL-UK-3.0" },
};
const gdp = {
  id: "gdp_ph",
  label: "GDP per head, chained volume",
  short_label: "GDP per head",
  unit: "gbp",
  frequency: "Q",
  transform: "level",
  tab: "growth",
  data_through: "2026-Q3",
  release: { last_release: "2026-11-12", next_release: "2027-02-12" },
  source: { publisher: "Bank of England", dataset: "QNA", series_id: "IHXW", url: "https://example.org/ihxw", licence: "OGL-UK-3.0" },
};
const registry = [cpi, unemp, mort, gdp];

const releases = [
  { id: "bank-money", date: "2026-12-01", label: "Money and credit", title: "Money and credit: October 2026", publisher: "Bank of England", tabs: ["money_housing"] },
  { id: "gdp", date: "2026-12-11", time: "07:00", label: "Monthly GDP", title: "GDP monthly estimate", publisher: "ONS", tabs: ["growth"], status: "in_dashboard" },
  { id: "lm", date: "2026-12-15", time: "07:00", label: "Labour market", title: "UK Labour Market", publisher: "ONS", tabs: ["jobs"], status: "awaiting" },
  { id: "cpi", date: "2027-01-20", time: "07:00", label: "CPI", title: "Consumer price inflation", publisher: "ONS", tabs: ["prices"], series: ["cpi"], status: "upcoming" },
];

function renderTab({ files, phone = false, data } = {}) {
  if (phone) {
    window.matchMedia = vi.fn((query) => ({ matches: query === PHONE_QUERY, media: query, addEventListener() {}, removeEventListener() {} }));
  }
  serveFixtures(data);
  return render(
    <RegistryContext.Provider value={{ registry, updated: "14 Dec 2026", checked: "15 Dec 2026" }}>
      <ReleasesProvider value={{ releases, notes: [{ publisher: "OBR", label: "OBR forecast", note: "No date for the next OBR forecast." }], today: "2026-12-17" }}>
        <MethodsContent files={files} />
      </ReleasesProvider>
    </RegistryContext.Provider>,
  );
}

const seriesCard = () => document.getElementById("method-series");
const bodyRows = (table) => within(table).getAllByRole("row").filter((row) => within(row).queryAllByRole("rowheader").length);
const rowNames = (table) => bodyRows(table).map((r) => within(r).getByRole("rowheader").querySelector(".row-name-text").textContent);

describe("releaseLag", () => {
  it("measures from the end of the latest period to its release", () => {
    expect(releaseLag({ ...cpi, data_through: "2026-10", release: { last_release: "2026-11-18" } })).toBe("About 3 weeks");
    // A 3-month window keyed by its middle month ends a month later
    expect(releaseLag({ ...cpi, data_through: "2026-08", period_convention: "middle_month_of_rolling_quarter", release: { last_release: "2026-11-17" } })).toBe("About 7 weeks");
    expect(releaseLag({ ...cpi, data_through: "2026-Q2", release: { last_release: "2026-11-12" } })).toBe("About 4 months");
    expect(releaseLag({ ...cpi, typical_lag: "~4-5 weeks" })).toBe("~4-5 weeks");
    expect(releaseLag({ ...cpi, release: null })).toBeNull();
  });
});

describe("windowShift", () => {
  it("counts the shaded latest readings that change step under another window", () => {
    const data = readHeatmap(fixture("heatmap/money_housing.json"));
    const shift = windowShift([data], "2010-19");
    expect(shift.shaded).toBeGreaterThan(0);
    expect(shift.paler + shift.darker).toBeLessThanOrEqual(shift.shaded);
    expect(windowShift([data], "1990-99")).toEqual({ shaded: 0, paler: 0, darker: 0, flipped: 0 });
  });
});

describe("the methods helpers", () => {
  it("shortens composite publishers and files them under their first", () => {
    expect(publisherShort("ONS")).toBe("ONS");
    expect(publisherShort("Bank of England")).toBe("BoE");
    expect(publisherShort("ONS / HMRC")).toBe("ONS/HMRC");
    expect(publisherShort("PolicyEngine from HM Land Registry and ONS")).toBe("PE");
    expect(publisherShort("Decision Maker Panel (Bank of England, Stanford, Nottingham)")).toBe("DMP");
  });

  it("prefers the calendar's next release and sorts missing values last", () => {
    const rows = seriesRows(registry, { releases, today: "2026-12-17" });
    const row = rows.find((r) => r.id === "cpi");
    // The file's own date has passed; the calendar names the next
    expect(row.next).toBe("2027-01-20");
    expect(row.code).toBe("MM23 D7G7");
    const sorted = sortRows([...rows, { ...rows[0], id: "x", name: "X", through: null }], "through", 1);
    expect(sorted.at(-1).id).toBe("x");
    // Quarterly and monthly periods sort together, a 3-month window by its last month
    expect(sortRows(rows, "through", 1).map((r) => r.id)).toEqual(["gdp_ph", "cpi", "unemp_rate", "mort_2y"]);
  });

  it("filters a view by topic and publisher", () => {
    const rows = seriesRows(registry, { releases, today: "2026-12-17" });
    expect(seriesView(rows, { tab: "jobs" }).rows.map((r) => r.id)).toEqual(["unemp_rate"]);
    expect(seriesView(rows, { publisher: "Bank of England" }).rows.map((r) => r.id).sort()).toEqual(["gdp_ph", "mort_2y"]);
  });

  it("never claims a past release with no state is in the tracker", () => {
    expect(releaseStatus(releases[0], "2026-12-17")).toBe("released");
    expect(releaseStatus({ date: "2027-01-02" }, "2026-12-17")).toBe("upcoming");
    expect(releaseStatus(releases[1], "2026-12-17")).toBe("in_dashboard");
  });

  it("lists what is left out in reader words, not the inputs of another kind", () => {
    const rows = leftOut([
      { plan_id: "ofgem_cap", reason: "UNVERIFIED in the plan: no machine-readable source; v1.1" },
      { plan_id: "incorporations", reason: "Each quarterly Companies House file …" },
      { plan_id: "release_calendar", reason: "Not a series file: public/data/calendar.json" },
      { plan_id: "something_new", reason: "UNVERIFIED: hand download into data_inputs/ still to do" },
    ]);
    expect(rows.map((r) => r.id)).toEqual(["not_in_models", "ofgem_cap", "incorporations", "gfk", "pmi", "nowcasts"]);
    expect(rows.map((r) => r.tag)).toEqual(["Not used", "Planned", "No history", "Needs paid licence", "Needs paid licence", "Planned"]);
  });

  it("lets no raw id or build note from either published manifest onto the page", () => {
    const internal = /UNVERIFIED|_|\.py\b|\.json|data_inputs|pipeline|User-Agent|\bv\d|\bplan\b/i;
    for (const country of ["uk", "us"]) {
      const { excluded } = JSON.parse(readFileSync(`public/data/${country}/manifest.json`, "utf8"));
      expect(excluded.length).toBeGreaterThan(0);
      for (const row of leftOut(excluded)) expect(`${row.name} ${row.tag} ${row.reason}`).not.toMatch(internal);
      for (const file of readdirSync(`public/data/${country}/series`)) {
        const data = JSON.parse(readFileSync(`public/data/${country}/series/${file}`, "utf8"));
        expect(sourceCode((data.meta ?? data).source) ?? "", file).not.toMatch(/pipeline|\.yaml|breakeven_/);
      }
    }
  });

  it("tells series with one short name apart by what each measures", () => {
    const entries = readdirSync("public/data/us/series").map((file) => {
      const data = JSON.parse(readFileSync(`public/data/us/series/${file}`, "utf8"));
      return data.meta ?? data;
    });
    const shown = seriesRows(entries, { country: "us" }).map((r) => `${r.name} | ${r.label}`);
    expect(new Set(shown).size).toBe(shown.length);
  });
});

describe("the Sources and methods tab", () => {
  it("has a row of section chips with every section, each a card", async () => {
    renderTab();
    await settle();
    const nav = screen.getByRole("navigation", { name: "Sources and methods sections" });
    const links = within(nav).getAllByRole("link");
    expect(links.map((a) => a.textContent)).toEqual([
      "What it shows",
      "How to read the colours",
      "Baselines",
      "Every series",
      "Updates and releases",
      "Revisions and models",
      "What's not included",
      "Glossary",
      "Download all data",
    ]);
    for (const [id, title] of METHOD_SECTIONS) {
      expect(document.getElementById(id)).toHaveAccessibleName(title);
    }
    // One row of chips, no phone select and no side column
    expect(within(nav).queryByRole("combobox")).not.toBeInTheDocument();
    expect(document.querySelector(".methods-layout")).toBeNull();
    expect(screen.getByText(/z = \(value − 2016-19 average\) ÷ 2016-19 standard deviation/)).toBeInTheDocument();
    expect(screen.getByRole("img", { name: /Colour scale/ })).toBeInTheDocument();
    expect(screen.getByText("Blue is better, red is worse")).toBeInTheDocument();
    expect(screen.getByText("Neither better nor worse")).toBeInTheDocument();
    expect(screen.getByText(/Neither better nor worse:/)).toBeInTheDocument();
  });

  it("links each chip to its section's anchor, and the anchor is there", async () => {
    renderTab();
    await settle();
    const nav = screen.getByRole("navigation", { name: "Sources and methods sections" });
    const links = within(nav).getAllByRole("link");
    expect(links.map((a) => a.getAttribute("href"))).toEqual(METHOD_SECTIONS.map(([id]) => `#${id}`));
    for (const link of links) {
      // Each chip has a decorative icon before its name
      expect(link.querySelector("svg").closest("[aria-hidden='true']")).not.toBeNull();
      const target = document.getElementById(link.getAttribute("href").slice(1));
      expect(target).toHaveClass("methods-section");
      fireEvent.click(link);
      expect(window.location.hash).toBe(link.getAttribute("href"));
      expect(document.activeElement).toBe(target);
    }
  });

  it("puts each point in a box of its own", async () => {
    renderTab();
    await settle();
    const points = within(document.getElementById("method-shows")).getByRole("list", { name: "What the tracker shows" });
    const items = within(points).getAllByRole("listitem");
    expect(items.length).toBeGreaterThanOrEqual(4);
    for (const item of items) {
      expect(item).toHaveClass("methods-point");
      expect(item.querySelector(".methods-point-title svg").closest("[aria-hidden='true']")).not.toBeNull();
    }
  });

  it("folds the series by topic, and opens what a search or filter finds", async () => {
    renderTab();
    await settle();
    const card = seriesCard();
    const table = within(card).getByRole("table", { name: /Every series/ });
    const prices = () => within(table).getByRole("button", { name: /Prices/ });
    expect(bodyRows(table)).toHaveLength(0);
    expect(prices()).toHaveAttribute("aria-expanded", "false");
    expect(prices()).toHaveTextContent("Prices1");
    fireEvent.click(prices());
    expect(rowNames(table)).toEqual(["CPI"]);
    // What it measures, under its name
    expect(within(table).getByText("CPI, 12-month rate")).toBeInTheDocument();

    fireEvent.change(within(card).getByRole("searchbox", { name: "Search series" }), { target: { value: "mgsx" } });
    expect(rowNames(table)).toEqual(["Unemployment rate"]);
    fireEvent.click(within(card).getByRole("button", { name: "Clear filters" }));
    expect(bodyRows(table)).toHaveLength(0);

    fireEvent.change(within(card).getByRole("combobox", { name: "Publisher" }), { target: { value: "Bank of England" } });
    expect(rowNames(table).sort()).toEqual(["2-year fixed mortgage", "GDP per head"]);
    // Sort by data through, then the other way
    const header = within(table).getByRole("columnheader", { name: /Data through/ });
    fireEvent.click(within(header).getByRole("button"));
    expect(header).toHaveAttribute("aria-sort", "ascending");
    fireEvent.click(within(header).getByRole("button"));
    expect(header).toHaveAttribute("aria-sort", "descending");
    fireEvent.change(within(card).getByRole("combobox", { name: "Publisher" }), { target: { value: "all" } });

    fireEvent.change(within(card).getByRole("combobox", { name: "Topic" }), { target: { value: "jobs" } });
    expect(rowNames(table)).toEqual(["Unemployment rate"]);
    // An open group folds away
    fireEvent.click(within(table).getByRole("button", { name: /Jobs/ }));
    expect(bodyRows(table)).toHaveLength(0);
  });

  it("shows a row's source as a button behind its chevron, never the raw URL", async () => {
    renderTab();
    await settle();
    const table = within(seriesCard()).getByRole("table");
    for (const name of [/Prices/, /Jobs/]) fireEvent.click(within(table).getByRole("button", { name }));
    expect(within(table).getByText("MM23 D7G7")).toBeInTheDocument();
    expect(within(table).getByRole("button", { name: "Copy MM23 D7G7" })).toBeInTheDocument();
    const cpiRow = bodyRows(table).find((r) => within(r).queryByText("CPI"));
    expect(within(cpiRow).getByText("20 Jan 2027")).toBeInTheDocument();
    const expand = within(table).getByRole("button", { name: "Details for CPI" });
    expect(expand).toHaveAttribute("aria-expanded", "false");
    expect(within(table).queryByRole("link", { name: /Open source for CPI/ })).not.toBeInTheDocument();
    fireEvent.click(expand);
    expect(expand).toHaveAttribute("aria-expanded", "true");
    const source = within(table).getByRole("link", { name: /Open source for CPI/ });
    expect(source).toHaveAttribute("href", CPI_URL);
    expect(source).toHaveAttribute("target", "_blank");
    expect(within(table).getAllByText("Open Government Licence v3.0").length).toBeGreaterThan(0);
    expect(document.body.textContent).not.toContain("api.beta.ons.gov.uk");
  });

  it("shows a card per series on a phone", async () => {
    renderTab({ phone: true });
    await settle();
    const card = seriesCard();
    expect(within(card).queryByRole("table")).not.toBeInTheDocument();
    for (const toggle of card.querySelectorAll(".methods-group-toggle")) fireEvent.click(toggle);
    const items = within(card)
      .getAllByRole("listitem")
      .filter((li) => li.classList.contains("methods-series-card"));
    expect(items).toHaveLength(4);
    expect(within(card).getByRole("combobox", { name: /Sort by/ })).toBeInTheDocument();
    fireEvent.click(within(items[0]).getByRole("button", { name: /Details/ }));
    expect(within(items[0]).getByRole("link", { name: /Open source/ })).toBeInTheDocument();
  });

  it("shows the release calendar, with the list as its option", async () => {
    renderTab();
    await settle();
    const card = document.getElementById("method-calendar");
    expect(within(card).getByText(/checks every source each morning at 07:20/)).toBeInTheDocument();
    expect(within(card).getByText("Last checked")).toBeInTheDocument();
    expect(within(card).getByText("15 Dec 2026")).toBeInTheDocument();
    expect(within(card).getByText("Monthly GDP, 11 Dec 2026")).toBeInTheDocument();
    expect(within(card).getByRole("group", { name: "Release calendar" })).toBeInTheDocument();
    // One heading: the section's
    expect(within(card).getAllByRole("heading", { level: 3 })).toHaveLength(1);
    expect(within(card).getByText("No date for the next OBR forecast.")).toBeInTheDocument();
  });

  it("offers the all-data files as two links, only here", async () => {
    renderTab({ files: { excel: "/data/all-data.xlsx", csv: "/data/all-data.csv.zip" } });
    await settle();
    const card = document.getElementById("method-downloads");
    const links = within(card).getAllByRole("link");
    expect(links).toHaveLength(2);
    expect(links[0]).toHaveAttribute("href", "/data/all-data.xlsx");
    expect(links[1]).toHaveAttribute("href", "/data/all-data.csv.zip");
  });

  it("falls back to the manifest's file list when no files are passed", () => {
    expect(allDataFiles({ excel: "/x.xlsx" }, { excel: "y.xlsx" })).toEqual({ excel: "/x.xlsx" });
    expect(allDataFiles(null, { excel: "all-data.xlsx", csv: null })).toEqual({ excel: "/data/all-data.xlsx", csv: null });
    expect(allDataFiles(null, undefined)).toEqual({});
  });

  it("gives every data card a download menu", async () => {
    renderTab();
    await settle();
    for (const title of ["Baselines", "Every series", "Updates and releases", "What's not included", "Glossary"]) {
      expect(screen.getByRole("button", { name: `Download ${title}` })).toBeInTheDocument();
    }
  });

  it("names the model versions, what is left out and the first-published rules", async () => {
    renderTab({ data: { "manifest.json": { ...fixture("manifest.json"), excluded: [{ plan_id: "ofgem_cap" }, { plan_id: "incorporations" }] } } });
    await settle();
    // The versions of the household figures themselves
    const { version, policyengine_uk } = fixture("households.json").policyengine;
    expect(screen.getByText(`PolicyEngine ${version}`)).toBeInTheDocument();
    expect(screen.getByText(`PolicyEngine UK ${policyengine_uk}`)).toBeInTheDocument();
    expect(screen.getByText(/use September CPI as first published in October/)).toBeInTheDocument();
    const left = document.getElementById("method-not-shown");
    expect(within(left).getByText("Ofgem energy price cap")).toBeInTheDocument();
    expect(within(left).getAllByText("Needs paid licence")).toHaveLength(2);
    expect(within(left).getByText("No history")).toBeInTheDocument();
  });

  it("searches the glossary and keeps every term's anchor on the page", async () => {
    renderTab();
    await settle();
    const card = document.getElementById("method-glossary");
    fireEvent.change(within(card).getByRole("searchbox", { name: "Search the glossary" }), { target: { value: "triple" } });
    expect(within(card).getByText("Triple lock")).toBeVisible();
    expect(document.getElementById("term-cpi")).toBeInTheDocument();
    expect(document.getElementById("term-cpi")).not.toBeVisible();
  });
});

describe("the glossary's icons", () => {
  it("gives each term its own icon, hidden from screen readers", () => {
    for (const terms of [GLOSSARY_TERMS, US_GLOSSARY_TERMS]) {
      // One icon per term, none shared within a country's list
      for (const t of terms) expect(TERM_ICONS[t.key], t.key).toBeDefined();
      expect(new Set(terms.map((t) => TERM_ICONS[t.key])).size).toBe(terms.length);
      render(<GlossaryList query="" onQuery={() => {}} terms={terms} />);
      const shown = document.querySelectorAll(".methods-glossary-list dt");
      expect(shown).toHaveLength(terms.length);
      for (const dt of shown) {
        const svg = dt.querySelector("svg");
        expect(svg).not.toBeNull();
        expect(svg.closest("[aria-hidden='true']")).not.toBeNull();
      }
      // The term's name is still just its text
      expect([...shown].map((dt) => dt.textContent)).toEqual(terms.map((t) => t.term));
      cleanup();
    }
  });
});

describe("GlossaryTerm", () => {
  it("shows a term's definition in a tip on focus", async () => {
    render(
      <p>
        Prices rose on the <GlossaryTerm term="cpi" /> measure.
      </p>,
    );
    const term = screen.getByRole("button", { name: "CPI" });
    fireEvent.keyDown(document, { key: "Tab" });
    fireEvent.focus(term);
    expect(await screen.findByRole("tooltip")).toHaveTextContent(/Consumer prices index/);
  });

  it("shows unknown terms as plain text", () => {
    render(<GlossaryTerm term="nope">Plain</GlossaryTerm>);
    expect(screen.getByText("Plain")).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });
});
