import { useEffect, useState } from "react";

/**
 * One control's state kept in the page's address (?hci-view=time), as the
 * sub-tabs keep theirs (SubTabs.jsx): read once when the card mounts,
 * written back with replaceState on each change, left out at its default,
 * every other parameter and the hash kept.
 *
 * @param {string} name - The parameter
 * @param {string} fallback - Its default (never written to the address)
 * @param {(text: string|null) => string} read - The value a parameter's text gives (invalid text gives the default)
 * @returns {[string, (value: string) => void]}
 */
export default function useUrlParam(name, fallback, read) {
  const [value, setValue] = useState(() => {
    if (typeof window === "undefined") return fallback;
    const text = new URLSearchParams(window.location.search).get(name);
    return text == null ? fallback : read(text);
  });
  useEffect(() => {
    if (typeof window === "undefined") return;
    writeParam(name, value === fallback ? null : value);
  }, [name, value, fallback]);
  return [value, setValue];
}

/** Set (or with null, remove) one parameter of the address, keeping the rest. */
export function writeParam(name, value) {
  const params = new URLSearchParams(window.location.search);
  if (value == null) params.delete(name);
  else params.set(name, value);
  const search = params.toString();
  const url = `${window.location.pathname}${search ? `?${search}` : ""}${window.location.hash}`;
  if (url !== `${window.location.pathname}${window.location.search}${window.location.hash}`) {
    window.history.replaceState(window.history.state, "", url);
  }
}
