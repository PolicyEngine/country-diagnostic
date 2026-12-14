import { useEffect } from "react";

/**
 * What appears with the scroll-reveal animation: section headings and the
 * cards under them on every tab but Sources and methods (not the band, the tabs
 * or the intro).
 */
export const REVEAL_SELECTOR = [
  ".tab-panel:not(#panel-methods) .section-heading",
  ".tab-panel:not(#panel-methods) .charts-grid > *",
  ".tab-panel:not(#panel-methods) .report-section.hero-chart",
  ".tab-panel:not(#panel-methods) .charts-stack > *",
  ".tab-panel:not(#panel-methods) .result-card",
  ".tab-panel:not(#panel-methods) .forecast-tiles > *",
  ".tab-panel:not(#panel-methods) .ls-card",
].join(", ");

// Cards side by side come in one after another
const STAGGER_MS = 70;

const reducedMotion = () =>
  typeof window !== "undefined" &&
  Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);

/**
 * Each matching element below the fold fades and rises into place the
 * first time its top comes 40px into view, once. Elements already in
 * view when they appear are left as they are, so nothing flashes; with no
 * IntersectionObserver or under reduced motion nothing is hidden at all.
 * Elements added later (data arriving, a tab opened) are picked up as they
 * mount; those in a hidden tab reveal when the tab is shown.
 *
 * @param {{current: Element|null}} rootRef
 */
export default function useScrollReveal(rootRef) {
  useEffect(() => {
    const root = rootRef.current;
    if (!root || typeof IntersectionObserver === "undefined" || reducedMotion()) {
      return undefined;
    }
    const seen = new WeakSet();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          entry.target.classList.add("is-revealed");
          observer.unobserve(entry.target);
          pending.delete(entry.target);
        }
      },
      // Any part of it 40px above the window's bottom: a share of the
      // element (as before, 15%) never comes for a card taller than the
      // window that starts low on it, so the heat map stayed blank until
      // the reader scrolled
      { threshold: 0, rootMargin: "0px 0px -40px 0px" },
    );
    const scan = () => {
      for (const element of root.querySelectorAll(REVEAL_SELECTOR)) {
        if (seen.has(element)) continue;
        seen.add(element);
        const box = element.getBoundingClientRect();
        const shown = box.width > 0 && box.height > 0;
        // Already on screen: leave it be
        if (shown && box.top < window.innerHeight && box.bottom > 0) continue;
        const parent = element.parentElement;
        const index = parent?.classList.contains("charts-grid")
          ? [...parent.children].indexOf(element)
          : 0;
        element.style.setProperty("--reveal-delay", `${index * STAGGER_MS}ms`);
        element.classList.add("reveal");
        pending.add(element);
        observer.observe(element);
      }
    };
    // A backstop for the observer, which can miss an element passed in one
    // fast scroll (a jump, End, a link) and leave it hidden: on each
    // scroll, anything whose top has come above the window's bottom shows
    const pending = new Set();
    let frame = 0;
    const sweep = () => {
      frame = 0;
      const bottom = window.innerHeight - 40;
      for (const element of pending) {
        const box = element.getBoundingClientRect();
        if (box.height > 0 && box.top < bottom) {
          element.classList.add("is-revealed");
          observer.unobserve(element);
          pending.delete(element);
        }
      }
    };
    const onScroll = () => {
      if (!frame) frame = window.requestAnimationFrame(sweep);
    };
    scan();
    const mutations = new MutationObserver(scan);
    mutations.observe(root, { childList: true, subtree: true });
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      mutations.disconnect();
      observer.disconnect();
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, [rootRef]);
}
