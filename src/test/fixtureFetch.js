import { vi } from "vitest";
import { clearDataFiles } from "../hooks/useDataFile";

// Every fixture under src/test/fixtures, by its public/data name
const FIXTURES = Object.fromEntries(
  Object.entries(import.meta.glob("./fixtures/**/*.json", { eager: true, import: "default" })).map(([path, json]) => [
    path.replace("./fixtures/", ""),
    json,
  ]),
);

export const fixture = (name) => FIXTURES[name];

/**
 * Stub fetch so /data/<name> serves src/test/fixtures/<name> (or one of
 * `overrides`, by name; null makes a name 404, FAIL a 500), and every
 * other name 404s, as an unpublished file does. Clears the page's file cache.
 * Returns the stub.
 */
/** An override that makes a file fail to load (a server error, not a 404). */
export const FAIL = Object.freeze({ __status: 500 });

export function serveFixtures(overrides = {}, { only = null } = {}) {
  clearDataFiles();
  const served = only ? Object.fromEntries(only.map((name) => [name, FIXTURES[name]])) : { ...FIXTURES };
  Object.assign(served, overrides);
  const stub = vi.fn(async (url) => {
    const name = String(url).replace(/^.*\/data\//, "");
    const json = served[name];
    if (json == null) return { ok: false, status: 404, text: async () => "" };
    if (json.__status) return { ok: false, status: json.__status, text: async () => "" };
    return { ok: true, status: 200, text: async () => JSON.stringify(json) };
  });
  vi.stubGlobal("fetch", stub);
  return stub;
}

/** Undo serveFixtures. */
export function stopServing() {
  vi.unstubAllGlobals();
  clearDataFiles();
}
