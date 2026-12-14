import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import Ajv2020 from "ajv/dist/2020";
import { describe, expect, it } from "vitest";

// Every data file the page reads (public/data) against its JSON schema
// (schemas/*.schema.json, the data contract the pipeline writes to). A file
// with no schema fails too, so a new file cannot slip in unchecked.
const ROOT = resolve(__dirname, "..");
const DATA = join(ROOT, "public", "data");
const SCHEMAS = join(ROOT, "schemas");

/** The schema a data file follows, by its path under public/data. */
function schemaFor(path) {
  const [first, second] = path.split("/");
  if (second) return { heatmap: "heatmap", series: "series", vintages: "vintages" }[first] ?? null;
  return first.replace(/\.json$/, "");
}

const walk = (dir) =>
  readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : name.endsWith(".json") ? [full] : [];
  });

const ajv = new Ajv2020({ allErrors: true, strict: false });
const validators = Object.fromEntries(
  readdirSync(SCHEMAS)
    .filter((name) => name.endsWith(".schema.json"))
    .map((name) => [name.replace(/\.schema\.json$/, ""), ajv.compile(JSON.parse(readFileSync(join(SCHEMAS, name), "utf8")))]),
);
const files = walk(DATA).map((full) => relative(DATA, full).split("\\").join("/"));

describe("public/data against schemas/", () => {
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
