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
 */
export default function ScrollNudge({ rowRef, side, shown }) {
  if (!shown) return null;
  const scroll = () => {
    const row = rowRef.current;
    if (!row) return;
    const by = Math.max(80, row.clientWidth * 0.7) * (side === "end" ? 1 : -1);
    row.scrollBy({ left: by, behavior: "smooth" });
  };
  return (
    <button type="button" className={`scroll-nudge scroll-nudge-${side}`} tabIndex={-1} aria-hidden="true" onClick={scroll}>
      <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
        <path d={side === "end" ? "M6 3l5 5-5 5" : "M10 3L5 8l5 5"} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </button>
  );
}
