/**
 * A link from a card's "About this chart" to the Methodology view, at one
 * of its terms or sections: a real link (?tab=methods#id), so it opens
 * in a new tab too; a plain click switches the view in place (App listens
 * for OPEN_VIEW_EVENT) and brings the target into view.
 */
export const OPEN_VIEW_EVENT = "dashboard:open-view";

export const methodHref = (anchor) => `?tab=methods${anchor ? `#${anchor}` : ""}`;

export function openMethodology(anchor) {
  openView("methods", anchor);
}

/** A tab's address on this page, at one of its parts. */
export const tabHref = (tab, anchor) => `?tab=${tab}${anchor ? `#${anchor}` : ""}`;

/** Switch to a tab in place, then bring one of its parts into view. */
export function openView(tab, anchor) {
  window.dispatchEvent(new CustomEvent(OPEN_VIEW_EVENT, { detail: { tab, anchor } }));
}

/** A link to another tab: a real link, so it opens in a new tab too; a plain click switches in place. */
export function TabLink({ tab, anchor, onOpen, children, ...props }) {
  return (
    <a
      {...props}
      href={tabHref(tab, anchor)}
      onClick={(event) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
        event.preventDefault();
        openView(tab, anchor);
        onOpen?.();
      }}
    >
      {children}
    </a>
  );
}

export function MethodLink({ anchor, children }) {
  return (
    <a
      className="method-link"
      href={methodHref(anchor)}
      onClick={(event) => {
        // Ctrl or Cmd click opens a new tab as usual
        if (event.metaKey || event.ctrlKey || event.shiftKey) return;
        event.preventDefault();
        openMethodology(anchor);
      }}
    >
      {children}
    </a>
  );
}
