'use client';

import { useCallback, useState, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import useScrollReveal from "./hooks/useScrollReveal";
import ViewTabs from "./components/ViewTabs";
import { SUB_TAB_PARAM, markPageHydrated } from "./components/SubTabs";
import TitleMark, { EdgeAboutTab } from "./components/HomeButton";
import OverviewDrawer from "./components/OverviewDrawer";
import { UpdateStatus } from "./components/HeaderStatus";
import OverviewTab from "./components/overview/OverviewTab";
import { ReleasesProvider } from "./utils/releases";
import { useNarrowViewport } from "./utils/chartTheme";
import SectionView from "./components/views/SectionView";
import TopicContent from "./components/views/TopicContent";
import { trackEngagement, trackEvent, trackLinkClicks } from "./utils/analytics";
import { DownloadContext } from "./utils/downloadContext";
import { RegistryContext } from "./utils/registryContext";
import { OPEN_VIEW_EVENT } from "./utils/methodLink";
import { VIEWS } from "./utils/views";
import { useCountry } from "./utils/country";
import { UK } from "./countries/uk";
import CountryTitle from "./components/CountryTitle";
import { createBandIntent, createSiteNavIntent, isProgrammaticScroll, LANDSCAPE_PHONE_QUERY, isTouchOnly, pointerWantsSiteNav, SITE_NAV_DWELL_MS, landAt, scrollBelowBars, scrollTopFor, settleHeadings } from "./utils/pageScroll";

/** The element a #hash means (a calendar link may name a day, which the calendar reads). */
const anchorTarget = (id) => document.getElementById(id) ?? document.getElementById(id.replace(/-\d{4}-\d{2}-\d{2}$/, ""));

/** The dashboard's working title, in the band and the page title. */
export const TITLE = "UK economy tracker";

/** What the tracker is: the page's description and the overview drawer's intro. */
export const DESCRIPTION =
  "Official statistics on UK prices, jobs, pay, growth, money, housing and the public finances, each compared with its 2016-19 average.";

export { VIEWS };

const tabId = (view) => `tab-${view}`;
const panelId = (view) => `panel-${view}`;

/** The view a page address opens: ?tab=, else the country's default. */
export function viewFromLocation({ search }, country = UK) {
  const tab = new URLSearchParams(search).get("tab");
  return country.views.some((view) => view.value === tab) ? tab : country.defaultView;
}

// The ui-kit shell's sticky site nav, as globals.css selects it to hide it
// until the pointer reaches the window's top (@policyengine/ui-kit 0.12.0). Kept in step with globals.css.
export const SHELL_STICKY_NAV_SELECTOR =
  '.min-h-screen.flex.flex-col > div:first-child[style*="sticky"]';
// Once shown, the site nav stays this long (unless the reader scrolls down),
// and hides this long after the pointer or focus leaves it.
export const SITE_NAV_MIN_MS = 1500;
export const SITE_NAV_LEAVE_MS = 750;

/** Take the open sub-tab (?sub=) out of the address, or put `sub` there. */
function dropSubTab(sub) {
  const params = new URLSearchParams(window.location.search);
  if (!sub && !params.has(SUB_TAB_PARAM)) return;
  if (sub) params.set(SUB_TAB_PARAM, sub);
  else params.delete(SUB_TAB_PARAM);
  const search = params.toString();
  window.history.replaceState(
    {},
    "",
    `${window.location.pathname}${search ? `?${search}` : ""}${window.location.hash}`,
  );
}

/** A tab's content: Overview's, its sub-tabs (SectionView), or its heat map and cards. */
function ViewContent({ value, active, files, latest, viewByKey }) {
  if (value === "overview") return <OverviewTab />;
  const view = viewByKey[value];
  if (view.subTabs?.length) return <SectionView view={view} active={active} />;
  return <TopicContent section={view} files={files} latest={latest} />;
}

// Tabs with no period of their own: the band leaves out "Data through"
const TABS_WITHOUT_DATA_THROUGH = new Set(["overview", "households", "methods"]);

/**
 * The page, the same frame on every tab (PLAN.md section 4): the sticky
 * title band (the dashboard's name, the data's dates and the all-data
 * downloads), then the sticky view tabs, a tab's sub-tabs and its content. The open tab and sub-tab are kept in the address
 * (?tab=…&sub=…), so a link opens them.
 *
 * @param {Object} props
 * @param {string|null} [props.updated] - When the data was last refreshed
 * @param {string|null} [props.checked] - When the data job last ran without error, as words
 * @param {string|null} [props.checkedAt] - The same, as an ISO time (the band's status line)
 * @param {string|null} [props.updatedAt] - When the data last changed, as an ISO time
 * @param {string|null} [props.dataVersion] - manifest.content_hash, to notice newer data while the page is open
 * @param {{label: string, date?: string}|null} [props.latestRelease] - The newest release the tracker holds
 * @param {Record<string, string>} [props.dataThroughByTab] - Each tab's latest
 *   period, in words; the band shows the open tab's
 * @param {Array<Object>} [props.registry] - Every series file's metadata, for
 *   the Sources and methods tab
 * @param {{excel?: string|null, csv?: string|null}} [props.files] - The
 *   all-data files, once published
 */
function App({ updated = null, updatedAt = null, dataVersion = null, checked = null, checkedAt = null, latestRelease = null, dataThroughByTab = {}, registry = [], files = {} }) {
  const [overviewOpen, setOverviewOpen] = useState(false);
  const aboutTabRef = useRef(null);
  const aboutInRow = useNarrowViewport();
  const closeOverview = useCallback(() => setOverviewOpen(false), []);
  // The page's country (from the address): its tabs, title and dials
  const country = useCountry();
  const { views, defaultView } = country;
  const viewByKey = useMemo(() => Object.fromEntries(views.map((view) => [view.value, view])), [views]);
  const [activeTab, setActiveTab] = useState(defaultView);
  // The band's "Data through" is the open tab's. Households (model
  // calculations) and Sources and methods have none, so the band leaves it
  // out there; a data tab without one yet reads "—".
  const showThrough = !TABS_WITHOUT_DATA_THROUGH.has(activeTab);
  const dataThrough = showThrough ? dataThroughByTab[activeTab] ?? null : null;
  const registryContext = useMemo(() => ({ registry, updated, checked }), [registry, updated, checked]);
  const [locationReady, setLocationReady] = useState(false);
  // Cards fade and rise in as they scroll into view
  const mainRef = useRef(null);
  useScrollReveal(mainRef);
  // The views opened so far: each stays mounted once opened, hidden while
  // another is shown, so its state carries on. The default tab is in the
  // static HTML; another named in the address opens before paint.
  const [visited, setVisited] = useState([defaultView]);
  if (!visited.includes(activeTab)) setVisited([...visited, activeTab]);

  // The server and first hydrated render share the default shell. Read the
  // browser address before paint, and only then allow the URL writer below.
  useLayoutEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- once, on mount: the address as the page opened
    setActiveTab(viewFromLocation(window.location, country));
    setLocationReady(true);
    // A sub-tab view mounted from now on reads the address in its first render
    markPageHydrated();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on mount
  }, []);

  useEffect(() => {
    if (!locationReady) return;
    const params = new URLSearchParams(window.location.search);
    params.set("tab", activeTab);
    window.history.replaceState({}, "", `${window.location.pathname}?${params}${window.location.hash}`);
  }, [activeTab, locationReady]);

  // Visits, link clicks, scroll depth and time on the page, for
  // policyengine.org's analytics (utils/analytics.js; production only)
  useEffect(() => trackLinkClicks(), []);
  useEffect(() => trackEngagement(), []);

  const titleSentinelRef = useRef(null);
  const [titleStuck, setTitleStuck] = useState(false);
  useEffect(() => {
    const sentinel = titleSentinelRef.current;
    if (!sentinel || typeof IntersectionObserver === "undefined") return undefined;
    const observer = new IntersectionObserver(([entry]) =>
      setTitleStuck(!entry.isIntersecting),
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, []);

  // The site nav is in the page's flow at its top (globals.css), so it is
  // in view on load above the title band and a scroll down takes it away
  // with the page. Scrolling never brings it back: once it has scrolled
  // away it slides in above the band when the pointer rests at the top
  // edge of the window (SITE_NAV_EDGE_PX for SITE_NAV_DWELL_MS:
  // utils/pageScroll pointerWantsSiteNav), or when the reader tabs into it
  // (globals.css: data-site-nav-shown on <html>, --site-nav-height; the
  // band and tab rows move down under it). Once in, it stays
  // SITE_NAV_MIN_MS, and while the pointer or focus is in it or one of its
  // menus is open, then hides SITE_NAV_LEAVE_MS after they leave. Any
  // scroll down by the reader hides it at once (unless it is in use), and
  // within its own height of the page's top it goes back to its place in
  // the flow. A touch-only device has no pointer to bring it in with: there
  // it shows only while the page is at its very top (createSiteNavIntent).
  useEffect(() => {
    const root = document.documentElement;
    const nav = document.querySelector(SHELL_STICKY_NAV_SELECTOR);
    const measure = () => {
      if (nav) root.style.setProperty("--site-nav-height", `${nav.offsetHeight}px`);
    };
    measure();
    const resize = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    if (nav) resize?.observe(nav);
    const intent = createSiteNavIntent({ y: window.scrollY });
    let frame = 0;
    let shownAt = 0;
    let timer = 0;
    // The pointer resting at the window's top edge, before the nav shows
    let edgeTimer = 0;
    let pointerIn = false;
    let touchY = null;
    // Touch-only, at the page's very top: shown for as long as it stays there
    let pinned = false;
    const isShown = () => root.hasAttribute("data-site-nav-shown");
    // The ui-kit menus (About, country) put a full-window overlay with
    // role="presentation" inside the nav while they are open
    const holds = () =>
      !!nav &&
      (pointerIn ||
        pinned ||
        nav.contains(document.activeElement) ||
        !!nav.querySelector('[role="presentation"]'));
    const clear = () => {
      if (timer) window.clearTimeout(timer);
      timer = 0;
    };
    const hideAfter = (delay) => {
      if (!isShown()) return;
      clear();
      const wait = Math.max(delay, shownAt + SITE_NAV_MIN_MS - Date.now());
      timer = window.setTimeout(() => {
        timer = 0;
        if (holds()) hideAfter(SITE_NAV_LEAVE_MS);
        else root.removeAttribute("data-site-nav-shown");
      }, wait);
    };
    const show = () => {
      clear();
      shownAt = Date.now();
      root.setAttribute("data-site-nav-shown", "");
      hideAfter(SITE_NAV_MIN_MS);
    };
    const hideNow = () => {
      if (!isShown() || holds()) return;
      clear();
      root.removeAttribute("data-site-nav-shown");
    };
    const follow = (what) => {
      if (what === "show") show();
      else if (what === "hide") hideNow();
    };
    const check = () => {
      frame = 0;
      const y = window.scrollY;
      // A scroll the page made (utils/pageScroll) is not the reader's: it
      // never hides the nav. Near the page's top the nav is hidden, so the
      // top looks as it does on load (unless the pointer or focus is in
      // it), whoever scrolled; on a touch-only device it is in only at the
      // very top
      const top = nav?.offsetHeight || 0;
      const programmatic = isProgrammaticScroll(y);
      const touchOnly = isTouchOnly();
      pinned = touchOnly && y <= 0;
      follow(intent.scroll(y, performance.now(), { programmatic, top, touchOnly }));
    };
    const onScroll = () => {
      if (!frame) frame = window.requestAnimationFrame(check);
    };
    // The reader's own scrolling input, and which way it goes
    const onWheel = (event) => {
      if (event.ctrlKey || !event.deltaY) return;
      follow(intent.input("wheel", event.deltaY < 0 ? "up" : "down", performance.now()));
    };
    const KEYS_UP = new Set(["ArrowUp", "PageUp", "Home"]);
    const KEYS_DOWN = new Set(["ArrowDown", "PageDown", "End"]);
    const onKey = (event) => {
      // Keys typed into a field, or moving a slider, do not scroll the page
      if (event.target instanceof Element && event.target.closest("input, textarea, select, [contenteditable]")) return;
      const up = KEYS_UP.has(event.key) || (event.key === " " && event.shiftKey);
      const down = KEYS_DOWN.has(event.key) || (event.key === " " && !event.shiftKey);
      if (up || down) follow(intent.input("key", up ? "up" : "down", performance.now()));
    };
    const onTouchStart = (event) => {
      touchY = event.touches[0]?.clientY ?? null;
    };
    // A finger moving down the screen scrolls the page up
    const onTouchMove = (event) => {
      const y = event.touches[0]?.clientY;
      if (y === undefined || touchY === null || y === touchY) return;
      follow(intent.input("touch", y > touchY ? "up" : "down", performance.now()));
      touchY = y;
    };
    // Held on the window's scrollbar (right of the page's content box)
    const onPointerDown = (event) => {
      if (event.clientX >= root.clientWidth) intent.input("drag", "hold", performance.now());
    };
    const onPointerUp = () => intent.input("drag", "release", performance.now());
    const onPointer = (event) => {
      // A tap's emulated mouse events do not count on a touch-only device
      if (isTouchOnly()) return;
      // Over the nav, or over the title band it pushes down, so the band
      // never jumps back from under the pointer
      const bandHeight = document.querySelector(".title-row")?.offsetHeight ?? 0;
      const over =
        !!nav &&
        isShown() &&
        ((event.target instanceof Node && nav.contains(event.target)) ||
          event.clientY <= nav.offsetHeight + bandHeight);
      if (pointerWantsSiteNav(event.clientY)) {
        if (isShown()) {
          pointerIn = true;
          show();
        } else if (!edgeTimer) {
          edgeTimer = window.setTimeout(() => {
            edgeTimer = 0;
            pointerIn = true;
            show();
          }, SITE_NAV_DWELL_MS);
        }
        return;
      }
      if (edgeTimer) {
        window.clearTimeout(edgeTimer);
        edgeTimer = 0;
      }
      if (over) {
        if (!pointerIn) clear();
        pointerIn = true;
      } else if (pointerIn) {
        pointerIn = false;
        hideAfter(SITE_NAV_LEAVE_MS);
      }
    };
    // The pointer leaving the window (toward the tabs and address bar)
    // before the rest is up: the nav does not open behind it
    const onPointerOut = (event) => {
      if (event.relatedTarget || !edgeTimer) return;
      window.clearTimeout(edgeTimer);
      edgeTimer = 0;
    };
    const onFocusIn = () => show();
    const onFocusOut = (event) => {
      if (!(nav && event.relatedTarget instanceof Node && nav.contains(event.relatedTarget))) {
        hideAfter(SITE_NAV_LEAVE_MS);
      }
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("wheel", onWheel, { passive: true });
    window.addEventListener("keydown", onKey);
    window.addEventListener("touchstart", onTouchStart, { passive: true });
    window.addEventListener("touchmove", onTouchMove, { passive: true });
    window.addEventListener("pointerdown", onPointerDown, { passive: true });
    window.addEventListener("pointerup", onPointerUp, { passive: true });
    window.addEventListener("mousemove", onPointer, { passive: true });
    document.addEventListener("mouseout", onPointerOut, { passive: true });
    nav?.addEventListener("focusin", onFocusIn);
    nav?.addEventListener("focusout", onFocusOut);
    // On a touch-only device the nav is in at the page's top from the start
    check();
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("wheel", onWheel);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("touchstart", onTouchStart);
      window.removeEventListener("touchmove", onTouchMove);
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("mousemove", onPointer);
      document.removeEventListener("mouseout", onPointerOut);
      nav?.removeEventListener("focusin", onFocusIn);
      nav?.removeEventListener("focusout", onFocusOut);
      if (frame) window.cancelAnimationFrame(frame);
      if (edgeTimer) window.clearTimeout(edgeTimer);
      clear();
      resize?.disconnect();
      root.removeAttribute("data-site-nav-shown");
      root.style.removeProperty("--site-nav-height");
    };
  }, []);

  // The first load (?tab=&sub=, a #hash) and back/forward land with the
  // target, and every section heading, clear of the sticky bars: the
  // page places itself (utils/pageScroll), not the browser's restore
  useEffect(() => {
    if ("scrollRestoration" in window.history) window.history.scrollRestoration = "manual";
    let timer = 0;
    const land = () => {
      window.clearTimeout(timer);
      // The views load their data after mounting: give them a moment
      timer = window.setTimeout(() => {
        const id = decodeURIComponent(window.location.hash.slice(1));
        const target = id ? anchorTarget(id) : null;
        if (target) scrollBelowBars(target);
        else settleHeadings();
      }, 600);
    };
    land();
    window.addEventListener("popstate", land);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("popstate", land);
    };
  }, []);

  // globals.css moves the ui-kit site nav with a selector written
  // against the shell's markup. Say so in development if it stops matching.
  useEffect(() => {
    if (process.env.NODE_ENV === "production" || process.env.NODE_ENV === "test") return;
    if (!document.querySelector(SHELL_STICKY_NAV_SELECTOR)) {
      console.warn(
        "The ui-kit site nav was not found by SHELL_STICKY_NAV_SELECTOR; " +
          "update it in App.jsx and globals.css so the site nav hides on scroll down.",
      );
    }
  }, []);

  // The tab bar's place in the page, before it sticks under the band
  const tabsSentinelRef = useRef(null);
  const appRef = useRef(null);
  // Once the reader scrolls past it, the view tabs (and a sub-tab band)
  // stick under the title row in a compact form (globals.css,
  // data-tabs-stuck). The sentinel sits above the bar, so the bar's own
  // change of height never flips this back.
  const [tabsStuck, setTabsStuck] = useState(false);
  useEffect(() => {
    let frame = 0;
    const check = () => {
      frame = 0;
      const sentinel = tabsSentinelRef.current;
      const app = appRef.current;
      if (!sentinel || !app) return;
      const style = getComputedStyle(app);
      const band =
        (parseFloat(style.getPropertyValue("--nav-offset")) || 0) +
        (parseFloat(style.getPropertyValue("--title-row-height")) || 0);
      setTabsStuck(sentinel.getBoundingClientRect().top < band - 1);
    };
    const onScroll = () => {
      if (!frame) frame = window.requestAnimationFrame(check);
    };
    check();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, []);

  // On a phone on its side the title band tucks away above the window
  // while the reader scrolls down and slides back on a scroll up, so the
  // bars do not take half the window (globals.css, data-band-hidden;
  // utils/pageScroll createBandIntent). Never while one of its controls is
  // focused, nor near the page's top. Elsewhere it stays in view.
  const [bandHidden, setBandHidden] = useState(false);
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return undefined;
    const query = window.matchMedia(LANDSCAPE_PHONE_QUERY);
    const intent = createBandIntent({ y: window.scrollY });
    let frame = 0;
    const check = () => {
      frame = 0;
      const y = window.scrollY;
      if (!query.matches) {
        intent.scroll(y, { held: true });
        setBandHidden(false);
        return;
      }
      const sentinel = titleSentinelRef.current;
      const band = document.querySelector(".title-row");
      // The band's own place: until the page has scrolled past it, it is
      // not stuck, so there is nothing to tuck away
      const top = sentinel ? sentinel.getBoundingClientRect().top + y + (band?.offsetHeight ?? 0) : 0;
      const held =
        !!band &&
        (band.contains(document.activeElement) || !!band.querySelector('[aria-expanded="true"]'));
      const next = intent.scroll(y, { top, held, programmatic: isProgrammaticScroll(y) });
      if (next !== null) setBandHidden(next);
    };
    const onScroll = () => {
      if (!frame) frame = window.requestAnimationFrame(check);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    query.addEventListener?.("change", onScroll);
    // A control focused at the tucked band's edge brings it back
    document.addEventListener("focusin", onScroll);
    return () => {
      window.removeEventListener("scroll", onScroll);
      query.removeEventListener?.("change", onScroll);
      document.removeEventListener("focusin", onScroll);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, []);

  // Switch view. If the reader had scrolled past the tabs, bring the new
  // view's top up under them, so it does not open part way down. This runs
  // once the new view is laid out.
  const tabScrollPending = useRef(false);
  // Each view's scroll position when it was left, to return to it
  const tabScroll = useRef({});
  // `sub` opens the new view at one of its sub-tabs.
  const handleTabChange = (requested, sub) => {
    const tab = viewByKey[requested] ? requested : defaultView;
    const changing = tab !== activeTab;
    // A sub-tab (?sub=, SubTabs.jsx) belongs to the view that wrote it, so
    // it goes before another view opens and reads the address
    if (changing) {
      dropSubTab(sub);
      tabScroll.current[activeTab] = window.scrollY;
      trackEvent("view_opened", { view: tab, sub: sub ?? undefined });
    }
    setActiveTab(tab);
    // Choosing the open view changes nothing, so there is nothing to keep
    tabScrollPending.current = changing;
  };
  // A card's link to Methodology (utils/methodLink): switch to it in place,
  // then bring the term or section into view, opening any folded details
  // it sits in
  const openViewRef = useRef(handleTabChange);
  useEffect(() => {
    openViewRef.current = handleTabChange;
  });
  useEffect(() => {
    const onOpenView = (event) => {
      const { tab, anchor } = event.detail || {};
      if (!tab) return;
      openViewRef.current(tab);
      if (!anchor) return;
      window.history.replaceState({}, "", `${window.location.pathname}${window.location.search}#${anchor}`);
      // The view mounts after the switch: look for the target for up to 3 seconds
      let tries = 0;
      const find = () => {
        const target = anchorTarget(anchor);
        if (!target) {
          if ((tries += 1) < 30) setTimeout(find, 100);
          return;
        }
        let folded = target.closest("details");
        while (folded) {
          folded.open = true;
          folded = folded.parentElement?.closest("details");
        }
        scrollBelowBars(target);
      };
      setTimeout(find, 100);
    };
    window.addEventListener(OPEN_VIEW_EVENT, onOpenView);
    return () => window.removeEventListener(OPEN_VIEW_EVENT, onOpenView);
  }, []);
  useLayoutEffect(() => {
    if (!tabScrollPending.current) return;
    tabScrollPending.current = false;
    const sentinel = tabsSentinelRef.current;
    if (!sentinel || !appRef.current) return;
    // Where the tabs sit right under the bars above them, measured from
    // the bars as they are (utils/pageScroll)
    const top = scrollTopFor(sentinel, { gap: 0, above: sentinel });
    // A view opened before returns to where it was left, if that was below
    // the tabs; otherwise the tabs come back up under the band
    const saved = tabScroll.current[activeTab];
    if (saved !== undefined && saved > Math.max(0, top)) landAt(saved);
    else scrollBelowBars(sentinel, { gap: 0, above: true, onlyUp: true });
  }, [activeTab]);

  // The views with sub-tabs open into their band (SubTabs)
  const hasSubTabs = Boolean(viewByKey[activeTab]?.subTabs?.length);
  // Every download names the data's dates (exportFrame)
  const downloadContext = useMemo(() => ({ updated, dataThrough }), [updated, dataThrough]);

  return (
    <DownloadContext.Provider value={downloadContext}>
    <RegistryContext.Provider value={registryContext}>
    <ReleasesProvider dataThroughByTab={dataThroughByTab}>
    <div
      className="app"
      ref={appRef}
      data-sub-band={hasSubTabs ? "" : undefined}
      data-tabs-stuck={tabsStuck ? "" : undefined}
      data-band-hidden={bandHidden ? "" : undefined}>
      {/* A div, not <main>: the PolicyEngine shell around the page is the
          main landmark, and a second one inside it is a landmark error */}
      <div className="main-content" ref={mainRef}>
        {/* The title row is the page's sticky header: it docks at the top
            once the reader scrolls past it. The sentinel tells it when it
            is stuck. */}
        <div ref={titleSentinelRef} className="title-sentinel" aria-hidden="true" />
        <div className={`title-row ${titleStuck ? "is-stuck" : ""}`}>
          <div className="title-head">
            <TitleMark />
            <CountryTitle />
          </div>
          {/* How the tracker keeps itself up to date */}
          <div className="band-dates">
            <UpdateStatus checked={checkedAt} updated={updatedAt} version={dataVersion} latest={latestRelease} />
          </div>
        </div>

        <div ref={tabsSentinelRef} className="view-tabs-sentinel" aria-hidden="true" />
        {/* "About": a tab on the window's left edge that opens the overview
            drawer from the same edge; on a phone, first in the tab row */}
        {!aboutInRow && (
          <EdgeAboutTab open={overviewOpen} onToggle={() => setOverviewOpen((was) => !was)} buttonRef={aboutTabRef} />
        )}
        <ViewTabs
          leading={aboutInRow && (
            <EdgeAboutTab placement="row" open={overviewOpen} onToggle={() => setOverviewOpen((was) => !was)} buttonRef={aboutTabRef} />
          )}
          tabs={views}
          value={activeTab}
          onChange={handleTabChange}
          tabId={tabId}
          panelId={panelId}
          notch={hasSubTabs}
        />

        <div className="view-stage">
          <div className="view-panels">
            {views.filter(({ value }) => visited.includes(value)).map(({ value }) => (
              <div
                key={value}
                id={panelId(value)}
                role="tabpanel"
                aria-labelledby={tabId(value)}
                className="tab-panel"
                hidden={value !== activeTab}
              >
                <ViewContent value={value} active={value === activeTab} files={files} latest={latestRelease} viewByKey={viewByKey} />
              </div>
            ))}
          </div>
        </div>
      </div>
      {/* The overview drawer, opened by the About tab */}
      <OverviewDrawer
        open={overviewOpen}
        onClose={closeOverview}
        onOpen={handleTabChange}
        returnFocus={aboutTabRef}
        checked={checkedAt}
        files={files}
      />
    </div>
    </ReleasesProvider>
    </RegistryContext.Provider>
    </DownloadContext.Provider>
  );
}

export default App;
