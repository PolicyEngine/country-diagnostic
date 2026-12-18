// @vitest-environment node
import { renderToString } from "react-dom/server";
import { expect, it } from "vitest";
import App, { TITLE } from "./App";
import { VIEWS } from "./utils/views";

it("prerenders the frame and the Overview tab without a browser or any figures", () => {
  expect(typeof window).toBe("undefined");
  const html = renderToString(<App checkedAt="2026-12-18T07:24:00Z" />);
  // The title, its country a menu button
  expect(html.match(/<h1>.*?<\/h1>/s)[0].replace(/<[^>]+>/g, "")).toBe(TITLE);
  // The last check's time only: the reader's clock is not known yet
  expect(html.replace(/<[^>]+>/g, "")).toContain("Checked 18 Dec, 07:24 UK time");
  for (const view of VIEWS) expect(html).toContain(view.label);
  // The default tab's panel is in the static HTML; no other tab's is
  expect(html).toContain('id="panel-overview"');
  expect(html).not.toContain('id="panel-jobs"');
  expect(html).toContain("Headline dials");
  expect(html).not.toContain("Next releases");
  expect(html).not.toContain("All data (");
  // No figures before the data loads (style attributes hold the colour scale's stops)
  expect(html.replace(/style="[^"]*"/g, "")).not.toMatch(/£|\d+\.\d%/);
});
