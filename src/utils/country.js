'use client';

import { createContext, createElement, useContext } from "react";
import { COUNTRIES } from "../countries";
import { UK } from "../countries/uk";

/**
 * The page's country (PLAN-US.md section 2): it comes from the address
 * (/uk/economy or /us/economy), not the build. The layout sets it; without
 * a provider (tests) it is the UK.
 */
const CountryContext = createContext(UK);

export function CountryProvider({ country, children }) {
  return createElement(CountryContext.Provider, { value: COUNTRIES[country] ?? UK }, children);
}

/** The open page's country settings (countries/uk.js, countries/us.js). */
export const useCountry = () => useContext(CountryContext);

/** The country base path from an address ("/us/economy/..." -> "/us/economy"); the UK's otherwise. */
export function baseFromPath(pathname) {
  const match = /^\/(uk|us)\/economy(?=\/|$)/.exec(pathname ?? "");
  return match ? match[0] : UK.base;
}
