/**
 * The About drawer (OverviewDrawer): mounted only while open (and through
 * its slide out), a modal dialog that keeps focus inside, closes on Escape,
 * its backdrop or its close button, hands focus back, and opens a tab from
 * its list.
 */
import { createRef } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import OverviewDrawer, { LICENCE_LINE, OVERVIEW_INTRO } from "./OverviewDrawer";
import { VIEWS } from "../utils/views";

const frame = () => act(() => new Promise((resolve) => setTimeout(resolve, 20)));
const slideOut = () => act(() => new Promise((resolve) => setTimeout(resolve, 400)));

function setup(props = {}) {
  const returnFocus = createRef();
  const onClose = vi.fn();
  const onOpen = vi.fn();
  const view = render(
    <>
      <button type="button" ref={returnFocus}>
        About
      </button>
      <OverviewDrawer open onClose={onClose} onOpen={onOpen} returnFocus={returnFocus} {...props} />
    </>,
  );
  return { ...view, onClose, onOpen, returnFocus };
}

afterEach(cleanup);

describe("OverviewDrawer", () => {
  it("renders nothing while closed", () => {
    render(<OverviewDrawer open={false} onClose={() => {}} onOpen={() => {}} returnFocus={createRef()} />);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("is a modal dialog with the intro, colours, how it updates, every tab, the downloads and the licence", async () => {
    setup({ checked: "2026-12-17T07:05:00Z", files: { excel: "data/all.xlsx", csv: "data/all.zip" } });
    await frame();
    const dialog = screen.getByRole("dialog", { name: "About this tracker" });
    expect(dialog).toHaveAttribute("aria-modal", "true");
    expect(within(dialog).getByText(OVERVIEW_INTRO)).toBeInTheDocument();
    expect(within(dialog).getByText(/Below the 2016-19 average/)).toBeInTheDocument();
    expect(dialog).toHaveTextContent("Last checked 17 Dec 2026, 07:05");
    const nav = within(dialog).getByRole("navigation", { name: "Go to" });
    for (const view of VIEWS) expect(within(nav).getAllByRole("link", { name: new RegExp(`^${view.label}`) })[0]).toBeInTheDocument();
    expect(within(dialog).getByRole("link", { name: "Download all data: Excel workbook" })).toHaveAttribute("href", "data/all.xlsx");
    expect(within(dialog).getByText(LICENCE_LINE)).toBeInTheDocument();
  });

  it("moves focus to its close button and keeps Tab inside", async () => {
    setup();
    await frame();
    const close = screen.getByRole("button", { name: "Close" });
    expect(close).toHaveFocus();
    const dialog = screen.getByRole("dialog");
    const focusable = dialog.querySelectorAll('a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])');
    focusable[focusable.length - 1].focus();
    fireEvent.keyDown(focusable[focusable.length - 1], { key: "Tab" });
    expect(focusable[0]).toHaveFocus();
    fireEvent.keyDown(focusable[0], { key: "Tab", shiftKey: true });
    expect(focusable[focusable.length - 1]).toHaveFocus();
  });

  it("closes on Escape, the backdrop and the close button", async () => {
    const { onClose } = setup();
    await frame();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
    fireEvent.click(document.querySelector(".overview-backdrop"));
    expect(onClose).toHaveBeenCalledTimes(2);
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(onClose).toHaveBeenCalledTimes(3);
  });

  it("hands focus back and unmounts after its slide out", async () => {
    const { rerender, returnFocus, onClose, onOpen } = setup();
    await frame();
    rerender(
      <>
        <button type="button" ref={returnFocus}>
          About
        </button>
        <OverviewDrawer open={false} onClose={onClose} onOpen={onOpen} returnFocus={returnFocus} />
      </>,
    );
    await slideOut();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(returnFocus.current).toHaveFocus();
  });

  it("opens a tab from its list and closes", async () => {
    const { onOpen, onClose } = setup();
    await frame();
    fireEvent.click(screen.getByRole("link", { name: /^Jobs/ }));
    expect(onOpen).toHaveBeenCalledWith("jobs");
    expect(onClose).toHaveBeenCalled();
  });
});
