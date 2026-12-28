import { afterEach, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";
import TopicContent from "./TopicContent";
import { COUNTRIES } from "../../countries";
import { CountryProvider } from "../../utils/country";
import { serveFixtures, stopServing } from "../../test/fixtureFetch";

afterEach(() => {
  cleanup();
  stopServing();
});

it.each(Object.keys(COUNTRIES))("gives every section of a tab its own name (%s)", (country) => {
  serveFixtures({}, { only: [] });
  for (const view of COUNTRIES[country].views) {
    if (["overview", "methods"].includes(view.value)) continue;
    for (const section of view.subTabs ?? [view]) {
      const { container, unmount } = render(
        <CountryProvider country={country}>
          <TopicContent section={section} tab={view.value} />
        </CountryProvider>,
      );
      const names = [...container.querySelectorAll("section.report-section")].map((s) => s.getAttribute("aria-label"));
      expect(names.length).toBeGreaterThan(0);
      expect(new Set(names).size, `${view.label}: ${names.join(" | ")}`).toBe(names.length);
      unmount();
    }
  }
});
