'use client';

import { useEffect, useState } from "react";
import { trackEvent } from "../utils/analytics";
import "./CountrySwitch.css";

const OPTIONS = [
  { code: "uk", label: "UK" },
  { code: "us", label: "US" },
];

// Sub-tabs that exist under another name in the other country (PLAN-US.md section 2)
const SUB_MAP = {
  uk_to_us: { benefit_uprating: "benefit_indexing", triple_lock: "social_security", fiscal_drag: "frozen_thresholds" },
  us_to_uk: { benefit_indexing: "benefit_uprating", social_security: "triple_lock", frozen_thresholds: "fiscal_drag" },
};

/**
 * The other country's address for the open tab: ?tab= carries over (both
 * countries use the same tab values); ?sub= carries over mapped, and the
 * other page opens its first sub-tab for one it does not have.
 */
export function switchHref(from, to, search = "") {
  const params = new URLSearchParams(search);
  const out = new URLSearchParams();
  if (params.get("tab")) out.set("tab", params.get("tab"));
  const sub = params.get("sub");
  if (sub) out.set("sub", SUB_MAP[`${from}_to_${to}`]?.[sub] ?? sub);
  const query = out.toString();
  return `/${to}/economy${query ? `?${query}` : ""}`;
}

/**
 * The UK | US switch in the title band (PLAN-US.md section 2): plain
 * links, a full page load each, since each country has its own language
 * and site header. Shown where the country's settings turn it on.
 */
export default function CountrySwitch({ current }) {
  const [search, setSearch] = useState("");
  // The open tab, read when the reader points at the switch
  const refresh = () => setSearch(window.location.search);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- once, on mount: the address as the page opened
    setSearch(window.location.search);
  }, []);
  return (
    <nav className="country-switch" aria-label="Country">
      {OPTIONS.map((option) =>
        option.code === current ? (
          <span key={option.code} className="country-switch-option is-current" aria-current="page">
            {option.label}
          </span>
        ) : (
          <a
            key={option.code}
            className="country-switch-option"
            href={switchHref(current, option.code, search)}
            onPointerEnter={refresh}
            onFocus={refresh}
            onClick={() => trackEvent("country_switch", { from: current, to: option.code })}
          >
            {option.label}
          </a>
        ),
      )}
    </nav>
  );
}
