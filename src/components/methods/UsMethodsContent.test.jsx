import { afterEach, expect, it } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import { UsCboSection } from "./UsMethodsContent";
import { loadDataFile } from "../../hooks/useDataFile";
import { FILES, PARSE } from "../../utils/dataContract";
import { serveFixtures, stopServing } from "../../test/fixtureFetch";

afterEach(() => {
  cleanup();
  stopServing();
});

/** The section as the page draws it: the header has already read the manifest. */
async function links(manifest) {
  serveFixtures({ "manifest.json": manifest });
  await loadDataFile(FILES.manifest, PARSE.manifest);
  render(<UsCboSection />);
  await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
  return screen.getAllByRole("link").map((a) => [a.getAttribute("href"), a.textContent]);
}

it("links each CBO repository at the commit the manifest gives", async () => {
  const sources = [
    { id: "eval_projections", repo: "US-CBO/eval-projections", commit: "4e60aeb13d48d40519b8" },
    { id: "cbo_data", repo: "US-CBO/cbo-data", commit: "c22d416f24055a05cbdf" },
  ];
  expect(await links({ public_finances: { sources } })).toEqual([
    ["https://github.com/US-CBO/eval-projections/tree/4e60aeb13d48d40519b8", "US-CBO/eval-projections at 4e60aeb13d48"],
    ["https://github.com/US-CBO/cbo-data/tree/c22d416f24055a05cbdf", "US-CBO/cbo-data at c22d416f2405"],
  ]);
});

it("links the repository itself when no commit is known", async () => {
  expect(await links({ sources: [] })).toEqual([
    ["https://github.com/US-CBO/eval-projections", "US-CBO/eval-projections"],
    ["https://github.com/US-CBO/cbo-data", "US-CBO/cbo-data"],
  ]);
});
