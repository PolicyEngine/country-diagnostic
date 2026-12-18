#!/usr/bin/env node
/**
 * Every UK address (PLAN-US.md section 2, "Tests that the UK is
 * unchanged"): the page with each tab and sub-tab, every data file and the
 * logo and icon. For each, the status, Content-Type and Cache-Control, and
 * for data and assets the sha256 of the body.
 *
 *   node scripts/uk-url-inventory.mjs <base> > inventory.json
 *   node scripts/uk-url-inventory.mjs --compare a.json b.json
 *
 * <base> is the origin, e.g. http://localhost:3000. The data files are
 * listed from the UK data folder on disk (public/data/uk, or public/data
 * before the move), so both runs ask for the same addresses.
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";

export const UK_PAGES = [
  "?tab=prices",
  "?tab=jobs",
  "?tab=pay",
  "?tab=growth",
  "?tab=money_housing",
  "?tab=public_finances&sub=overview",
  "?tab=public_finances&sub=against_forecast",
  "?tab=households&sub=benefit_uprating",
  "?tab=households&sub=triple_lock",
  "?tab=households&sub=fiscal_drag",
  "?tab=methods",
];

function walk(dir, prefix = "") {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    const rel = prefix ? `${prefix}/${name}` : name;
    return statSync(full).isDirectory() ? walk(full, rel) : [rel];
  });
}

function addresses() {
  const root = process.cwd();
  const dataDir = existsSync(path.join(root, "public/data/uk/manifest.json")) ? "public/data/uk" : "public/data";
  const data = walk(path.join(root, dataDir)).map((f) => ({ kind: "data", path: `/economy-tracker/uk/data/${f}` }));
  const assets = walk(path.join(root, "public/assets")).map((f) => ({ kind: "asset", path: `/economy-tracker/uk/assets/${f}` }));
  const pages = [{ kind: "page", path: "/economy-tracker/uk" }, ...UK_PAGES.map((q) => ({ kind: "page", path: `/economy-tracker/uk${q}` }))];
  return [...pages, ...data, ...assets, { kind: "asset", path: "/economy-tracker/uk/icon.svg" }];
}

async function inventory(base) {
  const out = [];
  for (const { kind, path: p } of addresses()) {
    const response = await fetch(`${base}${p}`, { redirect: "manual" });
    const body = Buffer.from(await response.arrayBuffer());
    out.push({
      kind,
      path: p,
      status: response.status,
      contentType: response.headers.get("content-type"),
      cacheControl: response.headers.get("cache-control"),
      sha256: kind === "page" ? null : createHash("sha256").update(body).digest("hex"),
    });
  }
  return out;
}

function compare(a, b) {
  const byPath = new Map(b.map((r) => [r.path, r]));
  const diffs = [];
  for (const row of a) {
    const other = byPath.get(row.path);
    if (!other) {
      diffs.push(`${row.path}: missing in second`);
      continue;
    }
    for (const key of ["status", "contentType", "cacheControl", "sha256"]) {
      if (row[key] !== other[key]) diffs.push(`${row.path}: ${key} ${row[key]} -> ${other[key]}`);
    }
  }
  for (const row of b) if (!a.some((r) => r.path === row.path)) diffs.push(`${row.path}: only in second`);
  return diffs;
}

const args = process.argv.slice(2);
const isMain = import.meta.url === `file://${process.argv[1]}`;
if (!isMain) {
  // imported for UK_PAGES
} else if (args[0] === "--compare") {
  const [a, b] = args.slice(1).map((f) => JSON.parse(readFileSync(f, "utf8")));
  const diffs = compare(a, b);
  console.log(diffs.length ? diffs.join("\n") : `No differences in ${a.length} addresses.`);
  process.exit(diffs.length ? 1 : 0);
} else if (args[0]) {
  console.log(JSON.stringify(await inventory(args[0].replace(/\/$/, "")), null, 1));
} else {
  console.error("usage: uk-url-inventory.mjs <base> | --compare a.json b.json");
  process.exit(2);
}
