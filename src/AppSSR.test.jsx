// @vitest-environment node
import { renderToString } from "react-dom/server";
import { expect, it } from "vitest";
import App, { DESCRIPTION, TITLE } from "./App";
import { VIEWS } from "./utils/views";

it("prerenders the frame and the Prices tab without a browser or any figures", () => {
  expect(typeof window).toBe("undefined");
  const html = renderToString(<App />);
  expect(html).toContain(TITLE);
  expect(html).toContain(DESCRIPTION);
  for (const view of VIEWS) expect(html).toContain(view.label);
  // The default tab's panel is in the static HTML; no other tab's is
  expect(html).toContain('id="panel-prices"');
  expect(html).not.toContain('id="panel-jobs"');
  expect(html).toContain("Headline dials");
  expect(html).toContain("Next releases");
  expect(html).not.toMatch(/£|\d+\.\d%/);
});
