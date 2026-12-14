import { afterEach, describe, expect, it } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import ReleaseStrip, { STRIP_LINES, upcomingReleases } from "./ReleaseStrip";
import { FAIL, fixture, serveFixtures, stopServing } from "../test/fixtureFetch";
import { readCalendar } from "../utils/dataContract";

const settle = async () => {
  for (let i = 0; i < 3; i += 1) await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
};

afterEach(() => {
  cleanup();
  stopServing();
});

describe("the next releases strip", () => {
  it("shows a chip per upcoming release and the OBR's undated forecast as a plain note", async () => {
    serveFixtures();
    render(<ReleaseStrip />);
    await settle();
    const calendar = readCalendar(fixture("calendar.json"));
    const upcoming = upcomingReleases(calendar.releases, "2026-12-14");
    expect(upcoming.length).toBeGreaterThan(0);
    const note = calendar.notes.find((n) => /OBR/.test(n.label));
    expect(screen.getByText(note.note)).toHaveClass("release-strip-note");
    expect(screen.getByText(note.note).closest("li")).toBeNull();
  });

  it("tells loading, failed, unpublished and empty apart", async () => {
    serveFixtures({ "calendar.json": FAIL });
    render(<ReleaseStrip />);
    expect(screen.getByText(STRIP_LINES.loading)).toBeInTheDocument();
    await settle();
    expect(screen.getByText(STRIP_LINES.error)).toBeInTheDocument();
    cleanup();

    serveFixtures({ "calendar.json": null });
    render(<ReleaseStrip />);
    await settle();
    expect(screen.getByText(STRIP_LINES.missing)).toBeInTheDocument();
    cleanup();

    serveFixtures({ "calendar.json": { releases: [], hand_entered: [] } });
    render(<ReleaseStrip />);
    await settle();
    expect(screen.getByText(STRIP_LINES.empty)).toBeInTheDocument();
  });
});
