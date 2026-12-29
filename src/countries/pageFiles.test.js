/**
 * Every data file a page's tabs name is published: a series, heat map or
 * forecast file cut from the data but still named by a card would only show
 * as a failed request in the browser.
 */
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { heatmapFiles } from "../components/methods/MethodsContent";
import { UK } from "./uk";
import { US } from "./us";

describe.each([UK, US])("the $code page's files", (country) => {
  const path = (name) => resolve(__dirname, `../../public/data/${country.code}/${name}`);
  const cards = country.views.flatMap((v) => [v, ...(v.subTabs ?? [])]).flatMap((s) => s.cards ?? []);

  it("has a file for every heat map, card series, forecast and dial", () => {
    const series = [...cards.flatMap((c) => [c.series ?? [], c.extra ?? []].flat()), ...country.dials.map((d) => d.series)];
    const forecasts = cards.filter((c) => c.kind === "vintages").flatMap((c) => [c.variable, c.levelVariable].filter(Boolean));
    const names = [...heatmapFiles(country.views), ...series.map((id) => `series/${id}.json`), ...forecasts.map((v) => `vintages/${v}.json`)];
    expect(names.filter((name) => !existsSync(path(name)))).toEqual([]);
  });

  it("has every headline row in its tab's heat map", () => {
    const missing = Object.entries(country.overviewRows).flatMap(([tab, ids]) => {
      const rows = JSON.parse(readFileSync(path(`heatmap/${tab}.json`), "utf8")).groups.flatMap((g) => g.rows.map((r) => r.series));
      return ids.filter((id) => !rows.includes(id));
    });
    expect(missing).toEqual([]);
  });
});
