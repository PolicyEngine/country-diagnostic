/**
 * Smoke test of every tab and sub-tab (PLAN.md section 4): each is opened
 * by its address (?tab=, ?sub=), as a shared link opens it, and must render
 * the page's frame and its cards without throwing or logging a console
 * error. The data files are the fixtures under src/test/fixtures (the
 * others 404, as unpublished files do), so every card is drawn either
 * from data or in its "coming soon" state. The tabs, their order,
 * sub-tabs, heat-map groups and cards come from one list (utils/views.js).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import App, { DESCRIPTION, TITLE } from "./App";
import { subPanelId } from "./components/SubTabs";
import { DEFAULT_VIEW, DIALS, VIEWS } from "./utils/views";
import { serveFixtures, stopServing } from "./test/fixtureFetch";

// Let the data files load and the cards redraw (each fetch is a few promises)
const settle = async () => {
  for (let i = 0; i < 3; i += 1) await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
};

async function openAt(search, props = {}) {
  window.history.replaceState({}, "", `/${search}`);
  const view = render(<App {...props} />);
  await settle();
  return view;
}

const panelOf = (value) => document.getElementById(`panel-${value}`);
const params = () => new URLSearchParams(window.location.search);

let consoleError;
beforeEach(() => {
  consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
  serveFixtures();
});
afterEach(() => {
  cleanup();
  stopServing();
  expect(consoleError).not.toHaveBeenCalled();
  consoleError.mockRestore();
  window.history.replaceState({}, "", "/");
});

describe("tab structure", () => {
  it("has the nine tabs in order, Overview first, with sub-tabs only on Public finances and Households", () => {
    expect(VIEWS.map((view) => view.label)).toEqual([
      "Overview",
      "Prices",
      "Jobs",
      "Pay and incomes",
      "Growth and spending",
      "Money and housing",
      "Public finances",
      "Households",
      "Sources and methods",
    ]);
    const subs = Object.fromEntries(VIEWS.map((view) => [view.value, (view.subTabs ?? []).map((tab) => tab.label)]));
    expect(subs).toEqual({
      overview: [],
      prices: [],
      jobs: [],
      pay: [],
      growth: [],
      money_housing: [],
      public_finances: ["Overview", "Against the forecast"],
      households: ["Benefit uprating", "Triple lock", "Fiscal drag"],
      methods: [],
    });
  });

  it("gives each topic tab its heat-map groups", () => {
    const groups = Object.fromEntries(
      VIEWS.flatMap((view) => [view, ...(view.subTabs ?? [])])
        .filter((section) => section.heatMap)
        .map((section) => [section.value, section.heatMap]),
    );
    expect(groups).toEqual({
      prices: ["Headline", "Underlying", "Essentials", "Pipeline", "Expectations", "Who it hits"],
      jobs: ["Employment", "Unemployment", "Inactivity", "Tightness"],
      pay: ["Earnings", "Real pay", "Minimum wage", "Household income"],
      growth: ["Output", "Spending", "Business"],
      money_housing: ["Rates", "Mortgages", "Credit and saving", "Housing"],
      overview: ["Borrowing", "Debt", "Receipts"],
    });
  });

  it("uses unique values and sentence-case tab labels", () => {
    const values = VIEWS.map((view) => view.value);
    expect(new Set(values).size).toBe(values.length);
    for (const view of VIEWS) {
      const labels = [view.label, ...(view.subTabs ?? []).map((tab) => tab.label)];
      for (const label of labels) expect(label.slice(1)).toBe(label.slice(1).toLowerCase());
      const subValues = (view.subTabs ?? []).map((tab) => tab.value);
      expect(new Set(subValues).size).toBe(subValues.length);
    }
  });
});

describe("the frame on every page", () => {
  it("opens Overview at the bare address and writes it to the address", async () => {
    await openAt("");
    expect(DEFAULT_VIEW).toBe("overview");
    expect(screen.getByRole("tab", { name: "Overview" })).toHaveAttribute("aria-selected", "true");
    expect(params().get("tab")).toBe("overview");
  });

  it("shows the title band, its status line, the About tab and Overview's dials, and no downloads in the band", async () => {
    await openAt("");
    expect(screen.getByRole("heading", { level: 1, name: TITLE })).toBeInTheDocument();
    // The band says how updates work, never the old dates or all-data buttons
    expect(document.querySelector(".band-status")).toBeInTheDocument();
    expect(screen.queryByText(DESCRIPTION)).toBeNull();
    expect(screen.queryByRole("button", { name: /All data/ })).toBeNull();
    expect(screen.queryByRole("link", { name: /All data/ })).toBeNull();
    expect(screen.getByRole("button", { name: "About this tracker" })).toBeInTheDocument();
    const dials = screen.getByRole("region", { name: "Headline dials" });
    expect(within(dials).getAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual(
      DIALS.map((dial) => dial.title),
    );
    // Overview's panel holds them: no other tab shows them
    expect(panelOf("overview")).toContainElement(dials);
    const tabs = screen.getByRole("tablist", { name: /./ });
    expect(tabs.compareDocumentPosition(dials) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Next releases" })).toBeNull();
  });

  it("names the last check and the newest data, and offers the all-data files in the About drawer", async () => {
    await openAt("", {
      checkedAt: new Date(Date.now() - 3600 * 1000).toISOString(),
      latestRelease: { label: "CPI", date: "2026-12-16" },
      files: { excel: "data/all-data.xlsx", csv: "data/all-data.csv" },
    });
    expect(document.querySelector(".band-status")).toHaveTextContent(/^Checked 1 hour ago · \d{1,2} \w{3,4}, \d{2}:\d{2} UK time$/);
    fireEvent.click(screen.getByRole("button", { name: "How updates work" }));
    const more = screen.getByRole("group", { name: "How updates work" });
    expect(more).toHaveTextContent(/Last check.*UK time.*Last new data.*CPI, 16 Dec.*Next check.*\d{2}:\d{2} UK time/);
    expect(within(more).getByRole("link", { name: "Release calendar" })).toHaveAttribute("href", "?tab=overview#release-calendar");
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("group", { name: "How updates work" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "About this tracker" }));
    await settle();
    const drawer = screen.getByRole("dialog", { name: "About this tracker" });
    expect(within(drawer).getByText(DESCRIPTION)).toBeInTheDocument();
    expect(within(drawer).getByRole("link", { name: "Download all data: Excel workbook" })).toHaveAttribute("href", "data/all-data.xlsx");
    expect(within(drawer).getByRole("link", { name: "Download all data: CSV files" })).toHaveAttribute("href", "data/all-data.csv");
    fireEvent.keyDown(document, { key: "Escape" });
    await act(() => new Promise((resolve) => setTimeout(resolve, 350)));
    expect(screen.queryByRole("dialog", { name: "About this tracker" })).toBeNull();
  });

  it("names the time of a check more than two days old, with no 'ago'", async () => {
    await openAt("", { checkedAt: new Date(Date.now() - 49 * 3600 * 1000).toISOString() });
    expect(document.querySelector(".band-status")).toHaveAttribute("data-status", "stale");
    expect(document.querySelector(".band-status")).toHaveTextContent(/^Last checked \d{1,2} \w{3,4}( \d{4})?, \d{2}:\d{2} UK time$/);
  });

  it("gives each data tab its own Data through, and none on Households", async () => {
    await openAt("?tab=prices", { dataThroughByTab: { prices: "July to September 2026", jobs: "November 2026" } });
    expect(panelOf("prices").querySelector(".date-tags.is-tab")).toHaveTextContent("Data to Jul-Sep 2026");
    cleanup();
    await openAt("?tab=households", { dataThroughByTab: { prices: "November 2026" } });
    expect(panelOf("households").querySelector(".date-tags.is-tab")).toBeNull();
  });
});

describe("every tab and sub-tab from its address", () => {
  for (const view of VIEWS) {
    const sections = view.subTabs?.length ? view.subTabs.map((sub) => [sub, `&sub=${sub.value}`]) : [[view, ""]];
    for (const [section, sub] of sections) {
      it(`renders ${view.label}${sub ? ` › ${section.label}` : ""}`, async () => {
        await openAt(`?tab=${view.value}${sub}`);
        const panel = panelOf(view.value);
        expect(panel).not.toBeNull();
        expect(panel).toBeVisible();
        expect(screen.getByRole("tab", { name: new RegExp(view.label) })).toHaveAttribute("aria-selected", "true");
        const scope = sub ? document.getElementById(subPanelId(view.value, section.value)) : panel;
        expect(scope).toBeVisible();
        // Pending estimates: one quiet line in place of the cards
        if (section.value === "fiscal_drag" && scope.querySelector(".quiet-note")) {
          expect(scope.querySelectorAll(".quiet-note")).toHaveLength(1);
          return;
        }
        const titles = within(scope)
          .getAllByRole("heading", { level: 3 })
          .map((heading) => heading.textContent);
        if (section.heatMap) {
          expect(titles[0]).toBe(`${view.label} against 2016-19`);
          // Prices has a heat-map fixture: its grid; the others are not published
          // The fixtures hold the prices and money and housing heat maps; the others wait quietly
          const withGrid = { prices: "Prices against 2016-19: heat map", money_housing: "Money and housing against 2016-19: heat map" };
          if (withGrid[section.value]) expect(within(scope).getByRole("grid", { name: withGrid[section.value] })).toBeInTheDocument();
          else expect(within(scope).queryByRole("grid")).toBeNull();
        } else {
          expect(titles.filter((t) => / against 2016-19$/.test(t) && t !== "Headline measures against 2016-19")).toEqual([]);
        }
        for (const card of section.cards) expect(titles).toContain(card.title);
        // The dials are Overview's alone
        expect([...document.querySelectorAll(".dial-card")].filter((card) => !card.closest("[hidden]"))).toHaveLength(view.value === "overview" ? 4 : 0);
        if (view.value === "overview") {
          expect(titles).toEqual(expect.arrayContaining(["Headline measures against 2016-19", "Release calendar"]));
          // Each tab's rows under a link to it (the fixtures hold two heat maps)
          const grid = within(scope).getByRole("grid", { name: /^Headline measures/ });
          expect(within(grid).getByRole("link", { name: "Prices: open the tab" })).toHaveAttribute("href", "?tab=prices");
          expect(within(scope).getByRole("link", { name: "See prices: open the tab" })).toHaveAttribute("href", "?tab=prices");
        }
      });
    }
  }
});

describe("switching tabs", () => {
  it("updates the address and drops a sub-tab that belonged to the last tab", async () => {
    await openAt("?tab=households&sub=triple_lock");
    fireEvent.click(screen.getByRole("tab", { name: /Jobs/ }));
    await settle();
    expect(params().get("tab")).toBe("jobs");
    expect(params().has("sub")).toBe(false);
    expect(panelOf("jobs")).toBeVisible();
  });

  it("falls back to the first sub-tab for an unknown ?sub=", async () => {
    await openAt("?tab=public_finances&sub=nope");
    expect(within(panelOf("public_finances")).getByRole("tab", { name: /Overview/ })).toHaveAttribute("aria-selected", "true");
  });

  for (const tab of ["nope", "methodology"]) {
    it(`falls back to Overview for ?tab=${tab}`, async () => {
      await openAt(`?tab=${tab}`);
      expect(screen.getByRole("tab", { name: "Overview" })).toHaveAttribute("aria-selected", "true");
    });
  }

  it("keeps an old ?sub=overview link on Public finances", async () => {
    await openAt("?tab=public_finances&sub=overview");
    expect(panelOf("public_finances")).toBeVisible();
    expect(panelOf("overview")).not.toBeVisible();
  });

  it("opens a tab from Overview's links", async () => {
    await openAt("");
    fireEvent.click(screen.getByRole("link", { name: "See jobs: open the tab" }));
    await settle();
    expect(params().get("tab")).toBe("jobs");
    expect(panelOf("jobs")).toBeVisible();
    expect(panelOf("overview")).not.toBeVisible();
  });
});
