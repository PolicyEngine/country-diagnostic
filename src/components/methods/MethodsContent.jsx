import { useEffect, useMemo, useState } from "react";
import {
  ArchiveX,
  ArrowRight,
  Calculator,
  CalendarCheck,
  CalendarOff,
  CalendarRange,
  ChartColumn,
  Clock,
  Cpu,
  Database,
  Download,
  History,
  Hourglass,
  KeyRound,
  LayoutGrid,
  Package,
  Palette,
  RefreshCw,
  Ruler,
  Scale,
  SlidersHorizontal,
  SquareDashed,
  Users,
} from "lucide-react";
import TitleIcon from "../TitleIcon";
import { rowHasBaseline, withWindow } from "../heatmap/HeatMap";
import LegendBox, { DeviationScale } from "../legend/LegendBox";
import InfoTip from "../InfoTip";
import { AllDataLinks } from "../HeaderStatus";
import useDataFile from "../../hooks/useDataFile";
import { useManifest } from "../../hooks/useManifest";
import { useRegistry } from "../../utils/registryContext";
import { useCountry } from "../../utils/country";
import { usSpelling } from "../../utils/values";
import { useReleases } from "../../utils/releases";
import { FILES, PARSE } from "../../utils/dataContract";
import { DEFAULT_BASELINE, baselineLabel, zStep } from "../../utils/deviation";
import { displayLabel } from "../../utils/displayLabels";
import { formatDate } from "../../utils/periods";
import { OPEN_VIEW_EVENT } from "../../utils/methodLink";
import { scrollBelowBars, smoothUnlessReduced } from "../../utils/pageScroll";
import { MethodCard, Points } from "./MethodsParts";
import SeriesTable from "./SeriesTable";
import ReleaseCalendar from "../overview/ReleaseCalendar";
import GlossaryList, { GLOSSARY_TERMS, US_GLOSSARY_TERMS, termMatches } from "./GlossaryList";
import {
  DEFAULT_VIEW,
  baselinesCsv,
  glossaryCsv,
  leftOut,
  leftOutCsv,
  newestInTracker,
  releasesCsv,
  seriesCsv,
  seriesRows,
  seriesView,
} from "./methodsData";
import { UsCboSection, UsCredits } from "./UsMethodsContent";
import "./MethodsContent.css";

export { releaseLag } from "./methodsData";

/**
 * The all-data files: the `files` prop (page.tsx checks each exists), else
 * the manifest's own list ({ excel: "all-data.xlsx", … }) once its reader
 * keeps it, else none (the links show as not yet published).
 */
export function allDataFiles(files, manifestFiles, base = "") {
  if (files) return files;
  if (!manifestFiles || typeof manifestFiles !== "object") return {};
  return Object.fromEntries(Object.entries(manifestFiles).map(([format, name]) => [format, name ? `${base}/data/${name}` : null]));
}

const SHOWS_ICONS = { pce: ChartColumn, floor: Ruler, shutdown: CalendarOff };

// Each baseline window's icon: the default, the one-year-longer window, the decade
const WINDOW_ICONS = { "2015-19": CalendarRange, "2010-19": History };

/** A left-out series' icon, by its reason: planned, a paid licence or no history. */
export function leftOutIcon(tag) {
  if (/licen[cs]e/i.test(tag ?? "")) return KeyRound;
  if (/^No history/i.test(tag ?? "")) return ArchiveX;
  return Hourglass;
}

/** A small decorative icon before a line's text, hidden from screen readers. */
function LineIcon({ icon: Icon, className, size = 16 }) {
  return (
    <span className={className} aria-hidden="true">
      <Icon size={size} strokeWidth={1.75} aria-hidden="true" focusable="false" />
    </span>
  );
}

// The tabs with a heat map, for the baseline comparison
const HEATMAP_TABS = ["prices", "jobs", "pay", "growth", "money_housing", "public_finances"];

/**
 * How the latest readings' shading changes under another baseline window:
 * of the shaded rows, how many move to a paler shade, a darker shade or the
 * other side of the average.
 */
export function windowShift(files, win) {
  let shaded = 0;
  let paler = 0;
  let darker = 0;
  let flipped = 0;
  for (const data of files) {
    if (!data?.baselineWindows?.[win]) continue;
    const other = withWindow(data, win);
    data.groups.forEach((g, gi) =>
      g.rows.forEach((row, ri) => {
        const alt = other.groups[gi].rows[ri];
        if (!rowHasBaseline(row) || !rowHasBaseline(alt)) return;
        const a = zStep(row.latest?.z);
        const b = zStep(alt.latest?.z);
        if (a == null || b == null) return;
        shaded += 1;
        if (Math.abs(b) < Math.abs(a)) paler += 1;
        if (Math.abs(b) > Math.abs(a)) darker += 1;
        if (a !== 0 && b !== 0 && Math.sign(a) !== Math.sign(b)) flipped += 1;
      }),
    );
  }
  return { shaded, paler, darker, flipped };
}

// The tab's sections, in order: [id, nav and card title, title icon]
export const METHOD_SECTIONS = [
  ["method-shows", "What it shows", "compass"],
  ["method-baseline", "How to read the colours", "gauge"],
  ["method-windows", "Baselines", "scale"],
  ["method-series", "Every series", "database"],
  ["method-calendar", "Updates and releases", "calendar"],
  ["method-versions", "Revisions and models", "refresh"],
  ["method-not-shown", "What's not included", "list"],
  ["method-glossary", "Glossary", "book"],
  ["method-downloads", "Download all data", null],
];
// The US page's extra sections, after "What it shows": CBO's files and the credits
export const US_METHOD_SECTIONS = [
  ...METHOD_SECTIONS.slice(0, 1),
  ["method-cbo", "CBO's projections", "telescope"],
  ...METHOD_SECTIONS.slice(1, -1),
  ["method-credits", "Credits", "users"],
  ...METHOD_SECTIONS.slice(-1),
];
const TITLES = Object.fromEntries(US_METHOD_SECTIONS.map(([id, title]) => [id, title]));
const ICONS = Object.fromEntries(US_METHOD_SECTIONS.map(([id, , icon]) => [id, icon]));

/** Bring a section into view below the sticky bars and move focus to it. */
function goTo(id) {
  const target = typeof document === "undefined" ? null : document.getElementById(id);
  if (!target) return;
  scrollBelowBars(target, { behavior: smoothUnlessReduced() });
  target.focus?.({ preventScroll: true });
  window.history?.replaceState?.({}, "", `${window.location.pathname}${window.location.search}#${id}`);
}

/** The in-page nav: a sticky list of links on a wide screen, a select on a phone. */
function MethodsNav({ active, onGo, sections = METHOD_SECTIONS }) {
  return (
    <nav className="methods-nav" aria-label="Sources and methods sections">
      <ul className="methods-nav-list">
        {sections.map(([id, title, icon]) => (
          <li key={id}>
            <a
              href={`#${id}`}
              aria-current={active === id ? "location" : undefined}
              onClick={(event) => {
                if (event.metaKey || event.ctrlKey || event.shiftKey) return;
                event.preventDefault();
                onGo(id);
              }}
            >
              {icon ? <TitleIcon name={icon} size={14} className="methods-nav-icon" /> : <LineIcon icon={Download} size={14} className="methods-nav-icon" />}
              {title}
            </a>
          </li>
        ))}
      </ul>
      <label className="methods-nav-select">
        <span className="policy-sr-only">Jump to section</span>
        <select value={active} onChange={(event) => onGo(event.target.value)}>
          {sections.map(([id, title]) => (
            <option key={id} value={id}>
              {title}
            </option>
          ))}
        </select>
      </label>
    </nav>
  );
}

/** The section in view, for the nav's highlight (the first, without IntersectionObserver). */
function useActiveSection(sections = METHOD_SECTIONS) {
  const [active, setActive] = useState(sections[0][0]);
  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") return undefined;
    const seen = new Map();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) seen.set(entry.target.id, entry.isIntersecting);
        const first = sections.find(([id]) => seen.get(id));
        if (first) setActive(first[0]);
      },
      { rootMargin: "-140px 0px -55% 0px" },
    );
    for (const [id] of sections) {
      const element = document.getElementById(id);
      if (element) observer.observe(element);
    }
    return () => observer.disconnect();
  }, [sections]);
  return [active, setActive];
}

/** Open another view of the dashboard in place (App listens). */
function openView(tab) {
  window.dispatchEvent(new CustomEvent(OPEN_VIEW_EVENT, { detail: { tab } }));
}

/** 2016-19 against the longer windows, counted from the heat-map files. */
function useWindowLines() {
  const files = [
    useDataFile(FILES.heatmap(HEATMAP_TABS[0]), PARSE.heatmap),
    useDataFile(FILES.heatmap(HEATMAP_TABS[1]), PARSE.heatmap),
    useDataFile(FILES.heatmap(HEATMAP_TABS[2]), PARSE.heatmap),
    useDataFile(FILES.heatmap(HEATMAP_TABS[3]), PARSE.heatmap),
    useDataFile(FILES.heatmap(HEATMAP_TABS[4]), PARSE.heatmap),
    useDataFile(FILES.heatmap(HEATMAP_TABS[5]), PARSE.heatmap),
  ];
  const ready = files.filter((f) => f.status === "ready" && f.rows).map((f) => f.rows);
  const loading = files.some((f) => f.status === "loading");
  const lines = ["2015-19", "2010-19"].map((win) => ({ win, ...windowShift(ready, win) }));
  return { lines, loading };
}

function BaselineCompare({ lines, loading, base, us }) {
  return (
    <>
      <ul className="methods-windows" aria-label="Baseline windows compared">
        <li className="methods-window is-default">
          <span className="methods-window-head">
            <LineIcon icon={CalendarCheck} className="methods-window-icon" />
            <span className="methods-window-name">{base}</span>
            <span className="methods-tag is-planned">Default</span>
          </span>
          <span className="methods-window-note">The last four years before the pandemic</span>
        </li>
        {lines.map((l) => (
          <li key={l.win} className="methods-window">
            <span className="methods-window-head">
              <LineIcon icon={WINDOW_ICONS[l.win] ?? CalendarRange} className="methods-window-icon" />
              <span className="methods-window-name">{l.win}</span>
            </span>
            {l.shaded > 0 ? (
              <>
                <span className="methods-window-stats">
                  <span className="methods-stat-chip">{l.paler} paler</span>
                  <span className="methods-stat-chip">{l.darker} darker</span>
                  <span className="methods-stat-chip">{l.flipped} flip</span>
                </span>
                <span className="methods-window-note">Of {l.shaded} shaded latest readings</span>
              </>
            ) : (
              <span className="methods-window-note">{loading ? "Counting…" : "No comparison yet"}</span>
            )}
          </li>
        ))}
      </ul>
      <Points
        items={[
          {
            key: "paler",
            icon: Palette,
            lead: "Mostly paler",
            text: "Longer windows have a wider spread, so the same value sits fewer standard deviations from its average and most shades get paler.",
          },
          {
            key: "flip",
            icon: SlidersHorizontal,
            lead: "What a flip is",
            text: (
              <>
                The reading moves to the other side of the average. The 2010-19 window takes in 2010 to 2014, when {us ? "unemployment was" : "unemployment, inflation, gilt yields and mortgage rates were"} mostly higher than in {base}.{" "}
                <InfoTip label="Back to the default" content={`"Reset to baseline" returns to ${base} with shading on.`} />
              </>
            ),
          },
        ]}
      />
      <p className="methods-line">
        <a
          className="methods-link"
          href="?tab=prices"
          onClick={(event) => {
            if (event.metaKey || event.ctrlKey || event.shiftKey) return;
            event.preventDefault();
            openView("prices");
          }}
        >
          Advanced options on each heat map
          <ArrowRight size={14} aria-hidden="true" />
        </a>
      </p>
    </>
  );
}

/** A small fact with an icon: "Last checked", "17 Dec 2026". */
function IconStat({ icon: Icon, label, value }) {
  return (
    <div className="methods-icon-stat">
      <span className="methods-icon-stat-icon" aria-hidden="true">
        <Icon size={16} strokeWidth={1.75} />
      </span>
      <span className="methods-icon-stat-text">
        <span className="methods-icon-stat-label">{label}</span>
        <span className="methods-icon-stat-value">{value ?? "—"}</span>
      </span>
    </div>
  );
}

/**
 * The Sources and methods tab (PLAN.md section 4): an in-page nav, then a
 * card for each part: what the dashboard shows, how to read its colours,
 * the baseline windows, every series (the series files' own metadata,
 * read at build), updates and the release calendar, revisions and model
 * versions, what is left out, the glossary and the all-data downloads
 * (offered only here).
 *
 * @param {Object} props
 * @param {{excel?: string|null, csv?: string|null}} [props.files] - The all-data files, once published
 * @param {{label: string, date?: string}|null} [props.latest] - The newest release the tracker holds (manifest.latest_release)
 */
export default function MethodsContent({ files = null, latest: latestProp = null }) {
  const { registry = [], updated, checked } = useRegistry();
  const { releases = [], notes = [], today } = useReleases();
  const manifest = useManifest();
  const { base: dataBase, code, methods: words = null } = useCountry();
  const us = code === "us";
  const spell = (text) => usSpelling(text, code);
  const sections = us ? US_METHOD_SECTIONS : METHOD_SECTIONS;
  const latest = latestProp ?? manifest?.latest_release ?? null;
  const base = baselineLabel(DEFAULT_BASELINE);
  const [active, setActive] = useActiveSection(sections);
  const onGo = (id) => {
    setActive(id);
    goTo(id);
  };

  // Every series
  const rows = useMemo(() => seriesRows(registry, { releases, today, country: code }), [registry, releases, today, code]);
  const [view, setView] = useState(DEFAULT_VIEW);

  // Baselines
  const { lines, loading } = useWindowLines();

  // Updates and releases
  const held = newestInTracker(releases);
  const newestEntry = registry.reduce(
    (a, b) => (b.release?.last_release && (!a || String(b.release.last_release) > String(a.release.last_release)) ? b : a),
    null,
  );
  const newest = latest?.label
    ? [latest.label, latest.date && formatDate(latest.date)].filter(Boolean).join(", ")
    : held
      ? `${held.label}, ${formatDate(held.date)}`
      : newestEntry
        ? `${displayLabel(newestEntry, newestEntry.id)}, ${formatDate(String(newestEntry.release.last_release))}`
        : null;

  // What's not included, the glossary, the model
  const left = leftOut(manifest?.excluded, words?.leftOut);
  const [glossaryQuery, setGlossaryQuery] = useState("");
  const glossaryTerms = code === "us" ? US_GLOSSARY_TERMS : GLOSSARY_TERMS;
  // The model's versions, from the figures that used it (as the About panel)
  const households = useDataFile(FILES.households, PARSE.households);
  const pe = households.rows?.policyengine ?? manifest?.policyengine;
  const versions = [pe?.version && `PolicyEngine ${pe.version}`, pe?.policyengine_uk && `PolicyEngine UK ${pe.policyengine_uk}`, pe?.policyengine_us && `PolicyEngine US ${pe.policyengine_us}`].filter(Boolean);

  const card = (id, props, children) => (
    <MethodCard id={id} title={spell(TITLES[id])} icon={ICONS[id]} {...props}>
      {children}
    </MethodCard>
  );

  return (
    <div className="results-container methods-page">
      <div className="methods-layout">
        <MethodsNav active={active} onGo={onGo} sections={sections.map(([id, title, icon]) => [id, spell(title), icon])} />
        <div className="charts-stack methods-sections">
          {card(
            "method-shows",
            { lead: `${us ? "US" : "UK"} official statistics, as published, each against its own ${base} average.` },
            <Points
              label="What the tracker shows"
              items={[
                { key: "topics", icon: Database, lead: "Official statistics", text: "Prices, jobs, pay and incomes, growth and spending, money and housing, and the public finances." },
                { key: "layout", icon: LayoutGrid, lead: "How each tab is laid out", text: "Each tab opens with a heat map of its measures, then a chart for each group of them." },
                { key: "neutral", icon: Scale, lead: "Figures as published", text: "No forecasts, and no figure rated good or bad." },
                {
                  key: "households",
                  icon: Users,
                  lead: "Households",
                  text: words?.households ?? "PolicyEngine UK calculations of benefit uprating, the triple lock and fiscal drag.",
                },
                ...(words?.shows ?? []).map((point) => ({ ...point, icon: SHOWS_ICONS[point.key] ?? Ruler })),
              ]}
            />,
          )}

          {us && card("method-cbo", { lead: "The Congressional Budget Office's projections, read from CBO's own GitHub repos at pinned commits." }, <UsCboSection />)}

          {card(
            "method-baseline",
            { lead: `Each value is compared with its own ${base} average, the last four years before the pandemic.` },
            <>
              <div className="methods-formula" role="math" aria-label={`z equals the value minus the ${base} average, divided by the ${base} standard deviation`}>
                z = (value − {base} average) ÷ {base} standard deviation
              </div>
              <LegendBox label={spell("Colour scale")} className="methods-legend">
                <DeviationScale label={base} />
              </LegendBox>
              <Points
                items={[
                  {
                    key: "neutral",
                    icon: Scale,
                    lead: spell("Neither colour is good or bad"),
                    text: "It shows only the distance from the average.",
                  },
                  {
                    key: "deepen",
                    icon: Palette,
                    lead: spell("How the colours deepen"),
                    text: "Smoothly with the distance, up to 3 standard deviations either way, near-white at the average. Text turns white on the deepest tiles.",
                  },
                  { key: "short", icon: Ruler, lead: "Short baseline", text: "A series that starts after 2016 uses the years it has, and is flagged." },
                  { key: "unshaded", icon: SquareDashed, lead: "Not shaded", text: "Fewer than 24 monthly or 8 quarterly values before 2020." },
                ]}
              />
            </>,
          )}

          {card(
            "method-windows",
            {
              lead: "Each heat map can also compare values with a 2015-19 or 2010-19 average.",
              download: { csv: () => baselinesCsv(lines.filter((l) => l.shaded > 0)) },
            },
            <BaselineCompare us={us} lines={lines} loading={loading} base={base} />,
          )}

          {card(
            "method-series",
            {
              lead: "Every series on the dashboard, with its source and release dates.",
              download: { csv: () => seriesCsv(seriesView(rows, view).rows), image: false },
            },
            <SeriesTable rows={rows} view={view} onView={setView} />,
          )}

          {card(
            "method-calendar",
            {
              lead: words?.calendar ?? "The tracker checks every source each morning at 07:20 and again shortly after each scheduled release; new data goes live once all checks pass.",
              download: { csv: () => releasesCsv(releases, today), image: false },
            },
            <>
              <div className="methods-icon-stats">
                <IconStat icon={RefreshCw} label="Last checked" value={checked} />
                <IconStat icon={Clock} label="Last update" value={updated} />
                <IconStat icon={ChartColumn} label="Newest data" value={newest} />
              </div>
              <ReleaseCalendar id="method-release-dates" bare />
              {notes.length > 0 && (
                <Points
                  label="Releases without a date"
                  items={notes.map((n) => ({ key: `${n.publisher}-${n.label}`, icon: CalendarOff, lead: [n.publisher, n.label].filter(Boolean).join(": "), text: n.note }))}
                />
              )}
            </>,
          )}

          {card(
            "method-versions",
            { lead: "Which published figure the tracker uses, and the model behind the Households tab." },
            <Points
              label="Revisions and models"
              items={[
                { key: "latest", icon: RefreshCw, lead: "Revisions included", text: "The latest published values, except where a rule uses a figure as it stood." },
                {
                  key: "first",
                  icon: History,
                  lead: "Rules that use a figure as published",
                  text:
                    words?.revisions ??
                    "Benefit uprating and the triple lock use September CPI as first published in October. The triple lock's earnings figure is May to July average weekly earnings growth as published in ONS's October release, the figure DWP uses.",
                },
                { key: "model", icon: Calculator, lead: "Model", text: words?.model ?? "The Households tab's figures come from PolicyEngine UK." },
                {
                  key: "versions",
                  icon: Cpu,
                  lead: "Model versions",
                  text: versions.length ? (
                    <span className="methods-version-chips">
                      {versions.map((v) => (
                        <span key={v} className="methods-tag">
                          <LineIcon icon={Package} size={12} className="methods-tag-icon" />
                          {v}
                        </span>
                      ))}
                    </span>
                  ) : (
                    "They appear here once the household figures are published."
                  ),
                },
              ]}
            />,
          )}

          {card(
            "method-not-shown",
            { lead: "Series the tracker leaves out for now, and why.", download: { csv: () => leftOutCsv(left) } },
            <ul className="methods-left-out">
              {left.map((item) => (
                <li key={item.id}>
                  <span className="methods-left-out-name">
                    <LineIcon icon={leftOutIcon(item.tag)} className="methods-left-out-icon" />
                    {item.name}
                  </span>
                  <span className={`methods-tag${/^Planned/.test(item.tag) ? " is-planned" : ""}`}>{spell(item.tag)}</span>
                  <span className="methods-left-out-reason">{spell(item.reason)}</span>
                </li>
              ))}
            </ul>,
          )}

          {card(
            "method-glossary",
            { lead: "The terms used on the charts, A to Z.", download: { csv: () => glossaryCsv(glossaryTerms.filter((t) => termMatches(t, glossaryQuery))) } },
            <GlossaryList query={glossaryQuery} onQuery={setGlossaryQuery} terms={glossaryTerms} />,
          )}

          {us && card("method-credits", { lead: "Where the tracker's ideas come from." }, <UsCredits />)}

          {card(
            "method-downloads",
            { iconNode: <Download size={18} aria-hidden="true" />, lead: "Every series in one file: the only place to download all the data at once." },
            <AllDataLinks files={allDataFiles(files, manifest?.files, dataBase)} />,
          )}
        </div>
      </div>
    </div>
  );
}
