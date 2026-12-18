import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { UpdateStatus } from "./HeaderStatus";

const panel = () => screen.queryByRole("group", { name: "How updates work" });
const pointer = (el, type, pointerType) => {
  const event = new MouseEvent(type, { bubbles: true });
  Object.defineProperty(event, "pointerType", { value: pointerType });
  fireEvent(el, event);
};

describe("the header's update panel", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    render(<UpdateStatus checked="2026-12-18T09:39:00Z" now={new Date("2026-12-18T12:00:00Z")} />);
  });
  afterEach(() => vi.useRealTimers());

  it("opens on hover, survives a click, and closes shortly after the mouse leaves", () => {
    const button = screen.getByRole("button", { name: "How updates work" });
    pointer(button, "pointerover", "mouse");
    expect(panel()).not.toBeNull();
    fireEvent.click(button, { detail: 1 });
    expect(panel()).not.toBeNull();
    pointer(button, "pointerout", "mouse");
    expect(panel()).not.toBeNull();
    act(() => vi.advanceTimersByTime(250));
    expect(panel()).toBeNull();
  });

  it("toggles on a tap", () => {
    const button = screen.getByRole("button", { name: "How updates work" });
    pointer(button, "pointerover", "touch");
    expect(panel()).toBeNull();
    fireEvent.click(button, { detail: 1 });
    expect(panel()).not.toBeNull();
    fireEvent.click(button, { detail: 1 });
    expect(panel()).toBeNull();
  });
});

describe("the header's status line", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("says how long ago the check was and its time, and keeps up minute by minute", () => {
    vi.useFakeTimers({ now: new Date("2026-12-18T07:26:00Z") });
    render(<UpdateStatus checked="2026-12-18T07:24:00Z" />);
    expect(document.querySelector(".band-status-text")).toHaveTextContent("Checked just now · 18 Dec, 07:24 UK time");
    act(() => vi.advanceTimersByTime(4 * 60 * 1000));
    expect(document.querySelector(".band-status-text")).toHaveTextContent("Checked 6 minutes ago · 18 Dec, 07:24 UK time");
    act(() => vi.advanceTimersByTime(2 * 3600 * 1000));
    expect(document.querySelector(".band-status-text")).toHaveTextContent("Checked 2 hours ago · 18 Dec, 07:24 UK time");
  });

  it("shows the newest data and the next check in the panel", () => {
    render(<UpdateStatus checked="2026-12-18T12:42:00Z" updated="2026-12-18T12:42:00Z" latest={{ label: "Company insolvencies", date: "2026-12-18" }} now={new Date("2026-12-18T13:00:00Z")} />);
    fireEvent.click(screen.getByRole("button", { name: "How updates work" }), { detail: 1 });
    expect(panel()).toHaveTextContent("Last new dataCompany insolvencies, 18 Dec, 12:42 UK time");
    expect(panel()).toHaveTextContent("Next checktomorrow, 07:20 UK time");
    // Nothing on the page starts a data update
    expect(screen.queryByRole("button", { name: /refresh|update now|check now/i })).toBeNull();
  });

  it("re-reads the manifest every ten minutes and offers a reload once the data has changed", async () => {
    vi.useFakeTimers({ now: new Date("2026-12-18T13:00:00Z") });
    let hash = "sha256:old";
    const fetchMock = vi.fn(async () => ({ ok: true, json: async () => ({ content_hash: hash }) }));
    vi.stubGlobal("fetch", fetchMock);
    render(<UpdateStatus checked="2026-12-18T12:42:00Z" version="sha256:old" />);
    expect(fetchMock).not.toHaveBeenCalled();
    await act(async () => vi.advanceTimersByTime(10 * 60 * 1000));
    expect(fetchMock).toHaveBeenCalledWith("/economy-tracker/uk/data/manifest.json", { cache: "no-cache" });
    expect(screen.queryByText("New data is available")).toBeNull();
    hash = "sha256:new";
    await act(async () => vi.advanceTimersByTime(10 * 60 * 1000));
    expect(screen.getByRole("status")).toHaveTextContent("New data is available");
    expect(screen.getByRole("button", { name: "New data is available: reload the page" })).toBeInTheDocument();
    // It stops looking once it has seen new data
    await act(async () => vi.advanceTimersByTime(30 * 60 * 1000));
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
