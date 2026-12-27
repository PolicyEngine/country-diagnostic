import { createContext, useContext } from "react";

/**
 * What every downloaded file says about the data beyond its own card: the
 * latest period it covers (`dataThrough`) and when it was last refreshed
 * (`updated`), from the data job's manifest; null until published. The
 * page provides it; ChartDownloadMenu reads it into the file's frame
 * (exportFrame).
 */
export const DownloadContext = createContext({ updated: null, dataThrough: null });

export const useDownloadContext = () => useContext(DownloadContext);

/**
 * The Options choices of the card a download menu sits in, as its pills
 * read: from the menu up to the largest element that holds no other
 * download menu (the card), its control bars' text; of a switch of pills
 * (Level | Growth), the pressed one's. Read when a download runs, so it is
 * what the reader sees.
 */
export function cardSelection(menuNode) {
  if (!menuNode) return "";
  let card = menuNode;
  while (
    card.parentElement &&
    !card.parentElement.matches(".tab-panel, .results-container, body") &&
    card.parentElement.querySelectorAll(".chart-download").length <= 1
  ) {
    card = card.parentElement;
  }
  const parts = [];
  card.querySelectorAll(".control-bar").forEach((bar) => {
    bar.querySelectorAll(":scope > *").forEach((child) => {
      const summary = child.querySelector?.(".control-bar-summary");
      const pressed = child.matches('[role="group"]') ? child.querySelectorAll('[aria-pressed="true"]') : [];
      const text = (summary ?? (pressed.length === 1 ? pressed[0] : child)).textContent.replace(/\s+/g, " ").trim();
      if (text) parts.push(text);
    });
  });
  return parts.join(" · ");
}
