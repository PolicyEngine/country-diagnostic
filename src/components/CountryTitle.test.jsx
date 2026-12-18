import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import CountryTitle from "./CountryTitle";
import { CountryProvider } from "../utils/country";
import { UK } from "../countries/uk";
import { US } from "../countries/us";
import { countryHref } from "../utils/countryLinks";

afterEach(() => {
  cleanup();
  window.history.replaceState({}, "", "/");
});

const setup = () =>
  render(
    <CountryProvider country="us">
      <CountryTitle />
    </CountryProvider>,
  );

describe("countryHref", () => {
  it("keeps the tab, maps its sub-tab, and opens Overview for a tab the other country lacks", () => {
    expect(countryHref(UK, US, "?tab=jobs")).toBe("/economy-tracker/us?tab=jobs");
    expect(countryHref(UK, US, "?tab=households&sub=triple_lock")).toBe("/economy-tracker/us?tab=households&sub=social_security");
    expect(countryHref(US, UK, "?tab=households&sub=frozen_thresholds")).toBe("/economy-tracker/uk?tab=households&sub=fiscal_drag");
    expect(countryHref(US, UK, "?tab=nope&sub=x")).toBe("/economy-tracker/uk");
    expect(countryHref(US, UK, "")).toBe("/economy-tracker/uk");
  });
});

describe("CountryTitle", () => {
  it("reads as one heading, closed and open", () => {
    setup();
    expect(screen.getByRole("heading", { level: 1, name: "US economy tracker" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "US" }));
    expect(screen.getByRole("heading", { level: 1, name: "US economy tracker" })).toBeInTheDocument();
  });

  it("opens on the current country; arrows move, Escape closes and returns", () => {
    window.history.replaceState({}, "", "/?tab=pay");
    setup();
    const button = screen.getByRole("button", { name: "US" });
    fireEvent.keyDown(button, { key: "ArrowDown" });
    const us = screen.getByRole("menuitemradio", { name: "United States" });
    const uk = screen.getByRole("menuitemradio", { name: "United Kingdom" });
    expect(us).toHaveAttribute("aria-checked", "true");
    expect(us).toHaveFocus();
    expect(uk).toHaveAttribute("href", "/economy-tracker/uk?tab=pay");
    fireEvent.keyDown(us, { key: "ArrowDown" });
    expect(uk).toHaveFocus();
    fireEvent.keyDown(uk, { key: "Escape" });
    expect(screen.queryByRole("menu")).toBeNull();
    expect(button).toHaveFocus();
  });
});
