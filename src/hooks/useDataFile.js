import { useEffect, useState } from "react";

const BASE = process.env.NEXT_PUBLIC_BASE_PATH || "";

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
export function loadDataFile(name, parse) {
  if (files[name]) return Promise.resolve(files[name]);
  if (pending[name]) return pending[name];
  pending[name] = fetch(`${BASE}/data/${name}`)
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
      files[name] = state;
      delete pending[name];
      return state;
    });
  return pending[name];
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
  const [state, setState] = useState(() => (name ? files[name] : null) ?? { status: "loading", rows: null });
  useEffect(() => {
    if (!name) return undefined;
    let cancelled = false;
    loadDataFile(name, parse).then((loaded) => {
      if (!cancelled) setState(loaded);
    });
    return () => {
      cancelled = true;
    };
  }, [name, parse]);
  return name ? state : NO_FILE;
}

/** Each name's state now: loaded, or loading. */
function snapshotOf(names) {
  const states = names.map((n) => files[n] ?? { status: "loading", rows: null });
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
  const key = names.join("|");
  const [state, setState] = useState(() => snapshotOf(names));
  useEffect(() => {
    const list = key ? key.split("|") : [];
    let cancelled = false;
    Promise.all(list.map((n) => loadDataFile(n, parse))).then(() => {
      if (!cancelled) setState(snapshotOf(list));
    });
    return () => {
      cancelled = true;
    };
  }, [key, parse]);
  return state;
}
