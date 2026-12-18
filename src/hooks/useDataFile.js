import { useEffect, useState } from "react";
import { useCountry } from "../utils/country";

// The UK page's data address: the default for a caller that names no country
const UK_BASE = "/economy-tracker/uk";

// Each file is loaded once per page: every card and dial reads it
const files = {};
// Loads under way, so two readers of one file share one request
const pending = {};

// What a hook with no file to read returns: nothing is fetched
const NO_FILE = { status: "off", rows: null };

/**
 * Load public/data/<name> once per page and parse it with `parse`:
 * resolves to { status: "ready", rows }, { status: "missing" } when the
 * file is not published yet (HTTP 404: the data job has not written it),
 * or { status: "error" } (logged) for anything else, including a file that
 * does not parse.
 */
export function loadDataFile(name, parse, base = UK_BASE) {
  // Cached by full address: the two countries share file names
  const url = `${base}/data/${name}`;
  if (files[url]) return Promise.resolve(files[url]);
  if (pending[url]) return pending[url];
  pending[url] = fetch(url)
    .then((response) => {
      if (response.status === 404) return { status: "missing", rows: null };
      if (!response.ok) throw new Error(`${name}: ${response.status}`);
      return response.text().then((text) => ({ status: "ready", rows: parse(text) }));
    })
    .catch((error) => {
      console.error(`Error loading ${name}:`, error);
      return { status: "error", rows: null };
    })
    .then((state) => {
      files[url] = state;
      delete pending[url];
      return state;
    });
  return pending[url];
}

/** Forget every loaded file (tests). */
export function clearDataFiles() {
  for (const name of Object.keys(files)) delete files[name];
  for (const name of Object.keys(pending)) delete pending[name];
}

/**
 * A public data file (public/data/<name>), fetched once per page and
 * parsed with `parse` (keep it a stable function): { status:
 * "loading"|"ready"|"missing"|"error", rows }. A null `name` fetches
 * nothing and gives { status: "off" } (a file only a hidden figure reads).
 */
export default function useDataFile(name, parse) {
  const { base } = useCountry();
  const [state, setState] = useState(() => (name ? files[`${base}/data/${name}`] : null) ?? { status: "loading", rows: null });
  useEffect(() => {
    if (!name) return undefined;
    let cancelled = false;
    loadDataFile(name, parse, base).then((loaded) => {
      if (!cancelled) setState(loaded);
    });
    return () => {
      cancelled = true;
    };
  }, [name, parse, base]);
  return name ? state : NO_FILE;
}

/** Each name's state now: loaded, or loading. */
function snapshotOf(names, base) {
  const states = names.map((n) => files[`${base}/data/${n}`] ?? { status: "loading", rows: null });
  let status = "loading";
  if (states.every((s) => s.status !== "loading")) {
    if (states.some((s) => s.status === "ready")) status = "ready";
    else if (states.some((s) => s.status === "error")) status = "error";
    else status = "missing";
  }
  return {
    status,
    files: Object.fromEntries(names.map((n, i) => [n, states[i].rows])),
    states: Object.fromEntries(names.map((n, i) => [n, states[i].status])),
  };
}

/**
 * Several data files at once (a card's series): { status, files, states },
 * where `files` maps each name to its rows (null until ready, or when
 * missing) and `states` to its status. status is "loading" until every
 * file has settled, then "ready" when at least one loaded, else "error"
 * if any failed, else "missing".
 */
export function useDataFiles(names, parse) {
  const { base } = useCountry();
  const key = names.join("|");
  const [state, setState] = useState(() => snapshotOf(names, base));
  useEffect(() => {
    const list = key ? key.split("|") : [];
    let cancelled = false;
    Promise.all(list.map((n) => loadDataFile(n, parse, base))).then(() => {
      if (!cancelled) setState(snapshotOf(list, base));
    });
    return () => {
      cancelled = true;
    };
  }, [key, parse, base]);
  return state;
}
