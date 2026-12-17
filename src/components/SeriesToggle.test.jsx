import { describe, expect, it, vi } from "vitest";
import { useState } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import SeriesToggle from "./SeriesToggle";

const SERIES = [
  { key: "a", label: "Alpha", title: "Alpha, the full name", colour: "currentColor" },
  { key: "b", label: "Beta", colour: "currentColor", dash: "4 3" },
  { key: "c", label: "Gamma", colour: "currentColor" },
];

function Harness({ onHover }) {
  const [shown, setShown] = useState(["a", "b"]);
  return (
    <>
      <SeriesToggle series={SERIES} shown={shown} onChange={setShown} onHover={onHover} />
      <output>{shown.join(",")}</output>
    </>
  );
}

describe("SeriesToggle", () => {
  it("is one legend box of chips that show and hide lines, in series order, keeping the last one on", () => {
    render(<Harness />);
    const chip = (name) => screen.getByRole("button", { name });
    // No captions: the chips are the legend
    expect(screen.queryByText(/Show lines|Click to show or hide|Tap to show or hide/)).toBeNull();
    expect(document.querySelectorAll(".legend-box")).toHaveLength(1);
    expect(screen.getByRole("group", { name: /Lines/ })).toBeInTheDocument();
    expect(chip("Alpha")).toHaveAttribute("aria-pressed", "true");
    expect(chip("Gamma")).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(chip("Gamma"));
    expect(document.querySelector("output")).toHaveTextContent("a,b,c");
    fireEvent.click(chip("Alpha"));
    fireEvent.click(chip("Beta"));
    expect(document.querySelector("output")).toHaveTextContent("c");
    // The last line on stays on, and says so
    fireEvent.click(chip("Gamma"));
    expect(document.querySelector("output")).toHaveTextContent("c");
    expect(chip("Gamma")).toHaveAttribute("title", "Gamma: at least one line stays on");
  });

  it("keeps the full name in the chip's title and marks off chips as hollow", () => {
    render(<Harness />);
    const alpha = screen.getByRole("button", { name: "Alpha" });
    expect(alpha).toHaveAttribute("title", "Alpha, the full name");
    expect(alpha).toHaveClass("is-on");
    expect(screen.getByRole("button", { name: "Gamma" })).toHaveClass("is-off");
  });

  it("tells the reader what a chip does", () => {
    render(<Harness />);
    fireEvent.mouseEnter(screen.getByRole("button", { name: "Alpha" }));
    expect(screen.getByRole("tooltip")).toHaveTextContent("Show or hide this line");
  });

  it("highlights a line on hover, only while it is shown", () => {
    const onHover = vi.fn();
    render(<Harness onHover={onHover} />);
    fireEvent.mouseOver(screen.getByRole("button", { name: "Alpha" }));
    expect(onHover).toHaveBeenLastCalledWith("a");
    fireEvent.mouseOver(screen.getByRole("button", { name: "Gamma" }));
    expect(onHover).toHaveBeenLastCalledWith(null);
  });
});
