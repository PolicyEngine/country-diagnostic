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
