// The chevron's width and a little air: the chosen tab starts after it
const EDGE = 30;

/**
 * Where a scrolling row of tabs scrolls to keep one tab in sight: where it
 * is, while the tab is clear of the chevrons at both ends (or starts the
 * row); otherwise with the tab first in the row, just after the chevron,
 * so the tab before it is out of sight rather than cut through.
 * `left` is the tab's offset in the row's content (offsetLeft: the row is
 * its tabs' offset parent), `width` its width; `scrollLeft` and
 * `clientWidth` are the row's. The browser stops it at the row's end. The
 * loading placeholder's copy of the row is laid out to match.
 */
export function scrollToShow({ left, width, scrollLeft, clientWidth }) {
  if (left - EDGE < scrollLeft || left + width + EDGE > scrollLeft + clientWidth) return Math.max(0, left - EDGE);
  return scrollLeft;
}

/**
 * The visible sign that a scrolling tab row has more tabs out of sight: a
 * chevron button over the row's faded end that scrolls it a page that way.
 * Pointer only (no Tab stop, hidden from assistive tech): keyboard users
 * move along the row with the arrow keys, which keep the chosen tab in
 * sight. Shown only while that end has tabs hidden.
 *
 * @param {Object} props
 * @param {{current: HTMLElement|null}} props.rowRef - The scrolling row
 * @param {"start"|"end"} props.side
 * @param {boolean} props.shown
 * @param {number} [props.at] - Where the row starts in the bar, when something leads it
 */
export default function ScrollNudge({ rowRef, side, shown, at }) {
  if (!shown) return null;
  const scroll = () => {
    const row = rowRef.current;
    if (!row) return;
    const by = Math.max(80, row.clientWidth * 0.7) * (side === "end" ? 1 : -1);
    row.scrollBy({ left: by, behavior: "smooth" });
  };
  return (
    <button type="button" className={`scroll-nudge scroll-nudge-${side}`} tabIndex={-1} aria-hidden="true" style={at == null ? undefined : { left: at }} onClick={scroll}>
      <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
        <path d={side === "end" ? "M6 3l5 5-5 5" : "M10 3L5 8l5 5"} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </button>
  );
}
