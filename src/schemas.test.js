import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import Ajv2020 from "ajv/dist/2020";
import { describe, expect, it } from "vitest";

// Every data file the pages read (public/data/<country>) against its JSON schema
// (schemas/*.schema.json, the data contract the pipeline writes to). A file
// with no schema fails too, so a new file cannot slip in unchecked.
const ROOT = resolve(__dirname, "..");
const DATA = join(ROOT, "public", "data");
const SCHEMAS = join(ROOT, "schemas");

/**
 * The schema a data file follows, by its path under public/data
 * ("uk/series/cpi.json"). US files follow schemas/us/ (the US pipeline's
 * contract, as us-validate checks it), except the CBO public-finances
 * build's: the baseline changes and the deficit vintages follow the
 * top-level schemas, as the UK validate checks them.
 */
function schemaFor(path) {
  const [country, ...rest] = path.split("/");
  const [first, second] = rest;
  const dir = second ? { heatmap: "heatmap", series: "series", vintages: "vintages" }[first] ?? null : null;
  if (country === "us") {
    if (first === "cbo_baseline_changes.json") return "cbo_baseline_changes";
    if (first === "vintages" && second?.startsWith("deficit")) return "vintages";
    const name = second ? dir : first.replace(/\.json$/, "");
    return name ? `us/${name}` : null;
  }
  if (second) return dir;
  return first.replace(/\.json$/, "");
}

const walk = (dir) =>
  readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : name.endsWith(".json") ? [full] : [];
  });

const ajv = new Ajv2020({ allErrors: true, strict: false });
const schemasIn = (dir, prefix = "") =>
  readdirSync(dir)
    .filter((name) => name.endsWith(".schema.json"))
    .map((name) => [`${prefix}${name.replace(/\.schema\.json$/, "")}`, ajv.compile(JSON.parse(readFileSync(join(dir, name), "utf8")))]);
const validators = Object.fromEntries([...schemasIn(SCHEMAS), ...schemasIn(join(SCHEMAS, "us"), "us/")]);
const files = walk(DATA).map((full) => relative(DATA, full).split("\\").join("/"));

describe("public/data/<country> against schemas/", () => {
  it("has a schema for every data file", () => {
    expect(files.length).toBeGreaterThan(0);
    expect(files.filter((path) => !validators[schemaFor(path)])).toEqual([]);
  });

  it.each(files)("%s follows its schema", (path) => {
    const validate = validators[schemaFor(path)];
    if (!validate) return;
    const ok = validate(JSON.parse(readFileSync(join(DATA, path), "utf8")));
    const errors = (validate.errors ?? []).slice(0, 5).map((e) => `${e.instancePath || "/"} ${e.message}`);
    expect(errors, `${path}:\n  ${errors.join("\n  ")}`).toEqual([]);
    expect(ok).toBe(true);
  });
});
