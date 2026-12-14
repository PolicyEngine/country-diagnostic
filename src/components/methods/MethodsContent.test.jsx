import { afterEach, describe, expect, it } from "vitest";
import { act, cleanup, render, screen, within } from "@testing-library/react";
import MethodsContent, { releaseLag, windowShift } from "./MethodsContent";
import { RegistryContext } from "../../utils/registryContext";
import { readHeatmap } from "../../utils/dataContract";
import { fixture, serveFixtures, stopServing } from "../../test/fixtureFetch";

const settle = async () => {
  for (let i = 0; i < 3; i += 1) await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
};

afterEach(() => {
  cleanup();
  stopServing();
});

const cpi = {
  id: "cpi",
  label: "CPI, 12-month rate",
  frequency: "M",
  period_convention: "point",
  transform: "level",
  data_through: "2026-10",
  release: { last_release: "2026-11-18", next_release: "2026-12-16" },
  source: { publisher: "ONS", dataset: "MM23", series_id: "D7G7", url: "https://api.beta.ons.gov.uk/v1/data?uri=/economy/inflationandpriceindices/timeseries/d7g7/mm23", licence: "OGL-UK-3.0" },
};

describe("releaseLag", () => {
  it("measures from the end of the latest period to its release", () => {
    expect(releaseLag(cpi)).toBe("About 3 weeks");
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

describe("the Sources and methods tab", () => {
  it("lists each series' typical lag and its endpoint as visible text, and what is left out", async () => {
    serveFixtures();
    render(
      <RegistryContext.Provider value={{ registry: [cpi], updated: "14 Dec 2026", checked: "14 Dec 2026" }}>
        <MethodsContent />
      </RegistryContext.Provider>,
    );
    await settle();
    const table = screen.getByRole("table", { name: /Every series/ });
    expect(within(table).getByRole("columnheader", { name: "Typical lag" })).toBeInTheDocument();
    expect(within(table).getByText("About 3 weeks")).toBeInTheDocument();
    expect(within(table).getByText(cpi.source.url)).toBeInTheDocument();
    expect(screen.getByText(/Ofgem energy price cap/)).toBeInTheDocument();
    expect(screen.getByText(/GfK consumer confidence and the S&P Global PMIs/)).toBeInTheDocument();
    expect(screen.getByText(/version 1 has no estimate of figures not yet published/)).toBeInTheDocument();
    expect(screen.getByText(/Reset to baseline/)).toBeInTheDocument();
    expect(screen.getByText(/as published in ONS's October release/)).toBeInTheDocument();
  });
});
