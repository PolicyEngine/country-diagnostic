import { createContext, useContext } from "react";

/**
 * What every downloaded file says about the data beyond its own card: when
 * it was last refreshed (`updated`), from the data job's manifest; null
 * until published. The page provides it; ChartDownloadMenu reads it into
 * the file's frame (exportFrame). The period the data runs to is the
 * card's own (ChartDownloadMenu's `dataThrough`), not the tab's.
 */
export const DownloadContext = createContext({ updated: null });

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
    bar.querySelectorAll(":scope > *").forEach((control) => {
      const child = asRead(control);
      const summary = child.querySelector?.(".control-bar-summary");
      const pressed = child.matches('[role="group"]') ? child.querySelectorAll('[aria-pressed="true"]') : [];
      const text = (summary ?? (pressed.length === 1 ? pressed[0] : child)).textContent.replace(/\s+/g, " ").trim();
      if (text) parts.push(text);
    });
  });
  return parts.join(" · ");
}

/**
 * A control as a line of text says it: a copy with a slider's value set off
 * from its label ("Highlight a forecast: October 2026"), and without a
 * switch that is off (Show 2020-21 in full, not pressed) or the note beside
 * it. A group of pills is left for cardSelection to read.
 */
function asRead(control) {
  if (control.matches('[role="group"]')) return control;
  const copy = control.cloneNode(true);
  copy.querySelectorAll("label + input + output").forEach((value) => {
    value.textContent = `: ${value.textContent.trim()}`;
  });
  const off = 'button[aria-pressed="false"]';
  if (copy.matches(off)) copy.textContent = "";
  copy.querySelectorAll(off).forEach((button) => {
    if (button.closest('[role="group"]')) return;
    // The switch's wrapper holds it and its note, nothing else
    if (button.parentElement.querySelectorAll("button, input, select").length === 1) button.parentElement.textContent = "";
    else button.remove();
  });
  return copy;
}
