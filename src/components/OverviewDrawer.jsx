import { useEffect, useRef, useState } from "react";
import { ArrowUpRight, ChevronRight, Info, RefreshCw, X } from "lucide-react";
import Tip from "./Tip";
import TitleIcon from "./TitleIcon";
import { AllDataLinks } from "./HeaderStatus";
import LegendBox, { DeviationScale } from "./legend/LegendBox";
import { CHECK_EXPLAINER, formatCheck } from "../utils/updateStatus";
import { useCountry } from "../utils/country";
import { usSpelling } from "../utils/values";
import logo from "@/assets/policyengine-white.svg";
import mark from "@/assets/policyengine-teal-square.svg";
import "./OverviewDrawer.css";

// A little over --motion-slide (250ms): the slide out has ended
const SLIDE_MS = 300;

const FOCUSABLE = 'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** What the tracker is, in one sentence. */
export const OVERVIEW_INTRO =
  "Official statistics on UK prices, jobs, pay, growth, money, housing and the public finances, each compared with its 2016-19 average.";

/** Each tab's one line in the drawer's list. */
export const TAB_LINES = {
  prices: "Inflation, its parts, expectations and who it hits",
  jobs: "Employment, unemployment, inactivity and vacancies",
  pay: "Pay growth before and after inflation, and household income",
  growth: "GDP, output, retail sales and investment",
  money_housing: "Bank Rate, gilts, mortgages, savings and house prices",
  public_finances: "Borrowing, debt, receipts and the OBR forecasts",
  households: "Benefit uprating, the triple lock and fiscal drag",
  methods: "Every series, its source, the baseline and the glossary",
};

/** The licence line under the drawer: the sources' own licence (OGL-UK-3.0). */
export const LICENCE_LINE = "Contains public sector information licensed under the Open Government Licence v3.0.";

/**
 * The overview, as a drawer from the left (ported from the Autumn Budget
 * dashboard): what the tracker is, how to read its colours, how it
 * updates, a way into each tab, the all-data downloads and the licence.
 * Opened by the "About" tab on the window's edge. A modal dialog: focus
 * stays inside while it is open and goes back to the tab after; Esc, the
 * close button, the dimmed backdrop or the tab close it; the page behind
 * does not scroll. Its content is mounted only while it is open (and as
 * it slides out). It slides in and out (--motion-slide; none under
 * reduced motion).
 *
 * @param {Object} props
 * @param {boolean} props.open
 * @param {() => void} props.onClose
 * @param {(tab: string, sub?: string) => void} props.onOpen - Open a tab (App's handleTabChange)
 * @param {{current: HTMLElement|null}} props.returnFocus - Where focus goes on closing
 * @param {string|null} [props.checked] - manifest.checked (ISO time)
 * @param {{excel?: string|null, csv?: string|null}} [props.files] - The all-data files
 */
export default function OverviewDrawer({ open, onClose, onOpen, returnFocus, checked = null, files = {} }) {
  const country = useCountry();
  const panelRef = useRef(null);
  const closeRef = useRef(null);
  const wasOpen = useRef(false);
  const [shown, setShown] = useState(false);
  const [entered, setEntered] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  if (open && !shown) setShown(true);
  useEffect(() => {
    if (!open) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- the slide out starts now
      setEntered(false);
      const timer = setTimeout(() => setShown(false), SLIDE_MS);
      return () => clearTimeout(timer);
    }
    const frame = requestAnimationFrame(() => setEntered(true));
    return () => cancelAnimationFrame(frame);
  }, [open]);

  useEffect(() => {
    if (open) {
      wasOpen.current = true;
      const overflow = document.body.style.overflow;
      document.body.style.overflow = "hidden";
      const onKey = (event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          onClose();
        }
      };
      document.addEventListener("keydown", onKey);
      return () => {
        document.body.style.overflow = overflow;
        document.removeEventListener("keydown", onKey);
      };
    }
    if (wasOpen.current) {
      wasOpen.current = false;
      returnFocus?.current?.focus({ preventScroll: true });
    }
    return undefined;
  }, [open, onClose, returnFocus]);

  useEffect(() => {
    if (open && entered && closeRef.current) closeRef.current.focus({ preventScroll: true });
  }, [open, entered]);

  // Tab and Shift+Tab go round inside the drawer
  const onKeyDown = (event) => {
    if (event.key !== "Tab") return;
    const nodes = [...(panelRef.current?.querySelectorAll(FOCUSABLE) ?? [])];
    if (!nodes.length) return;
    const first = nodes[0];
    const last = nodes[nodes.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };

  const go = (tab) => {
    onOpen(tab);
    onClose();
  };
  const when = formatCheck(checked, { zone: country.zone });

  if (!shown) return null;
  return (
    <div className={`overview${open && entered ? " is-open" : ""}`} inert={!open} aria-hidden={open ? undefined : "true"}>
      <div className="overview-backdrop" onClick={onClose} />
      <div
        ref={panelRef}
        id="overview-drawer"
        className="overview-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby="overview-tag"
        onKeyDown={onKeyDown}
        onScroll={(event) => setScrolled(event.currentTarget.scrollTop > 0)}
      >
        <header className={`overview-header${scrolled ? " is-scrolled" : ""}`}>
          <span className="overview-header-spacer" aria-hidden="true" />
          <a href={country.home} className="overview-logo-link">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={logo.src ?? logo} alt="PolicyEngine" className="overview-logo" />
          </a>
          <Tip content="Close (Esc)">
            <button ref={closeRef} type="button" className="overview-close" aria-label="Close" onClick={onClose}>
              <X size={20} strokeWidth={2} aria-hidden="true" />
            </button>
          </Tip>
        </header>
        <div className="overview-body">
          <div className="overview-lead">
            <p id="overview-tag" className="overview-tag">About this tracker</p>
            <div className="overview-intro">
              <h2 className="landing-heading">{country.title}</h2>
              <p className="landing-intro">{country.intro}</p>
            </div>
          </div>

          {country.hasDials && (
          <section className="overview-group" aria-labelledby="overview-colours">
            <h3 id="overview-colours" className="overview-group-label">{usSpelling("How to read the colours", country.code)}</h3>
            <LegendBox label={usSpelling("Colour scale", country.code)} className="overview-legend">
              <DeviationScale />
            </LegendBox>
            <p className="overview-note">
              <Info size={16} aria-hidden="true" />
              <span>Faded blue is below the 2016-19 average, faded red above it. Neither is good or bad.</span>
            </p>
          </section>
          )}

          <section className="overview-group" aria-labelledby="overview-updates">
            <h3 id="overview-updates" className="overview-group-label">How it updates</h3>
            <p className="overview-note">
              <RefreshCw size={16} aria-hidden="true" />
              <span>
                {CHECK_EXPLAINER}
                {when && <span className="overview-checked"> Last checked {when} {country.zone.label}.</span>}
              </span>
            </p>
          </section>

          <nav className="overview-nav" aria-label="Go to">
            <section className="overview-group" aria-labelledby="overview-here">
              <h3 id="overview-here" className="overview-group-label">In this tracker</h3>
              <ul className="landing-rows" aria-labelledby="overview-here">
                {country.views.map((view) => (
                  <li key={view.value}>
                    <a
                      className="landing-row"
                      href={`?tab=${view.value}`}
                      onClick={(event) => {
                        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
                        event.preventDefault();
                        go(view.value);
                      }}
                    >
                      <TitleIcon name={view.icon} size={18} className="landing-row-icon" />
                      <span className="landing-row-text">
                        <span className="landing-row-title">{view.label}</span>
                        {country.tabLines[view.value] && <span className="landing-row-description">{country.tabLines[view.value]}</span>}
                      </span>
                      <ChevronRight className="landing-row-chevron" size={18} strokeWidth={2} aria-hidden="true" />
                    </a>
                  </li>
                ))}
              </ul>
            </section>
            <section className="overview-group" aria-labelledby="overview-data">
              <h3 id="overview-data" className="overview-group-label">Data and methods</h3>
              <AllDataLinks files={files} />
              <a
                className="overview-external overview-methods"
                href="?tab=methods"
                onClick={(event) => {
                  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
                  event.preventDefault();
                  go("methods");
                }}
              >
                <TitleIcon name="book" size={18} className="landing-row-icon" />
                <span className="landing-row-text">
                  <span className="landing-row-title">Sources and methods</span>
                  <span className="landing-row-description">Every series, the baseline and the glossary</span>
                </span>
                <ChevronRight className="landing-row-chevron" size={18} strokeWidth={2} aria-hidden="true" />
              </a>
            </section>
            <section className="overview-group" aria-labelledby="overview-elsewhere">
              <h3 id="overview-elsewhere" className="overview-group-label">More from PolicyEngine</h3>
              <a className="overview-external" href={country.home} target="_blank" rel="noopener noreferrer">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={mark.src ?? mark} alt="" className="overview-external-mark" />
                <span className="landing-row-text">
                  <span className="landing-row-title">policyengine.org</span>
                  <span className="landing-row-description">Research, the model and the API</span>
                </span>
                <span className="policy-sr-only"> (opens in a new tab)</span>
                <ArrowUpRight className="landing-row-chevron" size={16} strokeWidth={2} aria-hidden="true" />
              </a>
            </section>
          </nav>
        </div>
        <footer className="overview-footer">
          <p className="overview-licence">{country.licenceLine}</p>
        </footer>
      </div>
    </div>
  );
}
