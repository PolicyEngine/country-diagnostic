'use client';

import { createContext, createElement, useContext } from "react";
import { COUNTRIES } from "../countries";
import { UK } from "../countries/uk";

/**
 * The page's country (PLAN-US.md section 2): it comes from the address
 * (/economy-tracker/uk or /economy-tracker/us), not the build. The layout sets it; without
 * a provider (tests) it is the UK.
 */
const CountryContext = createContext(UK);

export function CountryProvider({ country, children }) {
  return createElement(CountryContext.Provider, { value: COUNTRIES[country] ?? UK }, children);
}

/** The open page's country settings (countries/uk.js, countries/us.js). */
export const useCountry = () => useContext(CountryContext);

/** The country base path from an address ("/economy-tracker/us/..." -> "/economy-tracker/us"); the UK's otherwise. */
export function baseFromPath(pathname) {
  const match = /^\/economy-tracker\/(uk|us)(?=\/|$)/.exec(pathname ?? "");
  return match ? match[0] : UK.base;
}

/**
 * The open page's tracker name ("UK economy tracker"), read from the address
 * by code that runs outside React (the download builders); the UK's on the
 * server and in tests.
 */
export function trackerTitle() {
  return openCountry().title;
}

/** The open page's country, from the address; the UK on the server and in tests. */
export function openCountry() {
  const base = baseFromPath(typeof window === "undefined" ? null : window.location.pathname);
  return Object.values(COUNTRIES).find((c) => c.base === base) ?? UK;
}
