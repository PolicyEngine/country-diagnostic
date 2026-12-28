import { useMemo, useRef, useState } from "react";
import { CalendarRange, X } from "lucide-react";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from "@policyengine/ui-kit/primitives";
import { AboutThisChart, withDates } from "../ChartCard";
import ChartDownloadMenu from "../ChartDownloadMenu";
import { markedItem } from "../InfoSections";
import ViewToggle from "../ViewToggle";
import TitleIcon from "../TitleIcon";
import LegendBox from "../legend/LegendBox";
import { tagWords, useCardDates } from "./CardFoot";
import { sourceEntry } from "./SeriesCard";
import SeriesHistoryDialogChart from "./SeriesHistoryDialogChart";
import useDataFile from "../../hooks/useDataFile";
import { useManifest } from "../../hooks/useManifest";
import { FILES, PARSE } from "../../utils/dataContract";
import { buildChartCsv } from "../../utils/chartCsv";
import { CHART_COLOURS, REFERENCE_DASH, useViewportMatch } from "../../utils/chartTheme";
import { CHART_LOGO } from "../../utils/chartLogo";
import { DEFAULT_BASELINE, baselineLabel, describeZ, goodText } from "../../utils/deviation";
import { dataThroughText, seriesHeadline, staleList } from "../../utils/headline";
import { observationLabel, periodOrdinal } from "../../utils/periods";
import { changeTag, changeUnit, formatValue, labelWithTag, unitWords, usSpelling } from "../../utils/values";
import { useCountry } from "../../utils/country";
import { fillPeriods, gapCaveats, gapLabel, gapNote, withBridges } from "../../utils/gaps";
import { DIALS } from "../../utils/views";
import { periodHeading, windowName, windowOffset, withWindow } from "../../utils/periods";
import { floorText } from "../heatmap/heatmapRows";
import { chipStyle, shortPeriod, windowBaseline, zChipText, zOf } from "../dials/dialScale";
import "./SeriesHistoryDialog.css";

/** The ranges the dialog offers; "Since 2010" by default, so the 2016-19 baseline shows. */
export const DIALOG_RANGES = [
  { value: "1y", label: "1y", name: "1 year", months: 12 },
  { value: "5y", label: "5y", name: "5 years", months: 60 },
  { value: "10y", label: "10y", name: "10 years", months: 120 },
  { value: "2010", label: "Since 2010", name: "Since 2010", from: "2010-01" },
  { value: "all", label: "All", name: "All years" },
];
export const DEFAULT_RANGE = "2010";

/** The points a range keeps, counted back from the latest. */
export function pointsInRange(points, range) {
  if (!points.length) return points;
  const spec = DIALOG_RANGES.find((r) => r.value === range) ?? DIALOG_RANGES[3];
  if (!spec.months && !spec.from) return points;
  const last = periodOrdinal(points.at(-1).period);
  const from = spec.from ? periodOrdinal(spec.from) : last - spec.months + 1;
  return points.filter((p) => periodOrdinal(p.period) >= from);
}

const TRANSFORM_WORDS = {
  change_12m: "Change on the same month a year earlier, in percentage points for a rate.",
  pct_change_12m: "Change on the same month a year earlier, in per cent.",
  pct_change_4q: "Change on the same quarter a year earlier, in per cent.",
  pct_change_3m_on_3m: "The latest 3 months against the previous 3 months, in per cent.",
};

/**
 * The values the heat map shows: the pipeline's transformed values when
 * the series is transformed (house prices as change on a year earlier),
 * else the published observations (with their labels). `offset` is the
 * 3-month window's, where each value covers one (periods.windowOffset).
 */
export function shownValues(series) {
  if (!series) return { points: [], unit: "", transformed: false, offset: null };
  const transformed = Boolean(series.transform && series.transform !== "level" && series.transformed?.length > 0);
  const offset = windowOffset(series.period_convention, transformed ? series.transform : null);
  const points = withWindow(
    (transformed ? series.transformed : series.observations).filter((o) => o.value != null && Number.isFinite(periodOrdinal(o.period))),
    offset,
  );
  return { points, unit: transformed ? changeUnit(series.transform, series.transformed_unit ?? series.unit) : series.unit, transformed, offset };
}

/**
 * A baseline handed in by the dial ({mean, sd, low, high}) or a heat-map
 * row ({mean, sd, sd_floor}), as {mean, sd, low, high} with the SD floor
 * applied; null if it has no usable SD.
 */
export function givenBaseline(baseline) {
  if (!baseline || baseline.mean == null || baseline.sd == null) return null;
  const mean = Number(baseline.mean);
  const sd = Math.max(Number(baseline.sd), Number(baseline.sd_floor) || 0);
  if (!Number.isFinite(mean) || !(sd > 0)) return null;
  return { mean, sd, low: mean - sd, high: mean + sd };
}

/** A segmented control for the range: a radio group; the arrow keys move along it. */
function RangeControl({ value, onChange, name }) {
  const move = (event) => {
    const keys = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 };
    if (!(event.key in keys)) return;
    event.preventDefault();
    const at = DIALOG_RANGES.findIndex((r) => r.value === value);
    const next = DIALOG_RANGES[(at + keys[event.key] + DIALOG_RANGES.length) % DIALOG_RANGES.length];
    onChange(next.value);
    const group = event.currentTarget;
    requestAnimationFrame(() => group?.querySelector(`[data-value="${next.value}"]`)?.focus());
  };
  return (
    <div className="history-range" role="radiogroup" aria-label={`${name}: range`} onKeyDown={move}>
      <CalendarRange className="history-range-icon" size={15} aria-hidden="true" />
      {DIALOG_RANGES.map((r) => {
        const checked = r.value === value;
        return (
          <button
            key={r.value}
            type="button"
            role="radio"
            data-value={r.value}
            aria-checked={checked}
            aria-label={r.name}
            tabIndex={checked ? 0 : -1}
            className={`history-range-option${checked ? " is-checked" : ""}`}
            onClick={() => onChange(r.value)}
          >
            {r.label}
          </button>
        );
      })}
    </div>
  );
}

/** A distance in SD for the table: "+2.0 SD", "−0.4 SD", "0.0 SD". */
const sdText = (z) => {
  if (z == null) return "—";
  const size = Math.abs(z).toFixed(1);
  return `${size === "0.0" ? "" : z < 0 ? "−" : "+"}${size} SD`;
};

/**
 * A measure's history in a dialog (PLAN.md section 5: Enter or a click on
 * a heat-map row; section 3: a dial's History link). Header: the icon, the
 * short name and a muted "History", the close button, the headline
 * sentence once and the latest value's distance from the 2016-19 average
 * as a chip in its tile colour. Body: the range (Since 2010 by default, so
 * the baseline shows) left, and chart/table and Download right, on one
 * row; then the chart (SeriesHistoryDialogChart) or its table, and the
 * legend centred under it. Footer: About this chart, with the dates.
 * Escape, the close button or a click on the backdrop closes it; focus
 * stays inside while open and returns to where it was opened. On a phone
 * it is a full-height sheet.
 *
 * @param {Object} props
 * @param {string} props.seriesId - The series file's id
 * @param {string} props.title - The measure's name ("CPI, 12-month rate")
 * @param {string} [props.icon] - A TitleIcon name (else the series' tab's)
 * @param {{mean: number, sd: number, low: number, high: number}|null} [props.baseline]
 *   - The 2016-19 average and SD as the heat map and dials have them (else
 *   computed from the series by the pipeline's rule)
 * @param {{value: number, label: string}|null} [props.target] - A target line
 *   (else the dial's for this series, if any)
 * @param {"higher"|"lower"|"neutral"|null} [props.good] - Which way is better
 *   (the heat-map row's or dial's), for the chip's and latest dot's colour
 * @param {number|null} [props.changeDecimals] - The decimals the heat-map row or dial
 *   prints with, for a transformed series (1 by default): the file's own are its level's
 * @param {() => void} props.onClose
 */
export default function SeriesHistoryDialog({ seriesId, title, icon = null, baseline = null, target = null, good = null, changeDecimals = null, onClose }) {
  const country = useCountry();
  const countryCode = country.code;
  const [range, setRange] = useState(DEFAULT_RANGE);
  const [view, setView] = useState("chart");
  const plotRef = useRef(null);
  // Where focus was when it opened (the heat-map row, the dial's History),
  // to go back to on close: the dialog has no Radix trigger of its own
  const [returnTo] = useState(() => (typeof document === "undefined" ? null : document.activeElement));
  const reduced = useViewportMatch("(prefers-reduced-motion: reduce)");
  const loaded = useDataFile(FILES.series(seriesId), PARSE.series);
  // The dialog shows a transformed series' changes, so its label says so
  const file = useMemo(() => {
    const s = loaded.rows;
    if (loaded.status !== "ready" || !s || !shownValues(s).transformed) return loaded;
    return { ...loaded, rows: { ...s, label: labelWithTag(s.label, changeTag(s.transform, s.unit)) } };
  }, [loaded]);
  const dials = useDataFile(FILES.dials, PARSE.dials);
  const manifest = useManifest();
  const series = file.status === "ready" ? file.rows : null;
  const { points, unit, transformed, offset } = useMemo(() => shownValues(series), [series]);
  const decimals = series?.decimals ?? 1;
  // "Fed funds rate, 12-month change": the line's name where the short one reads as a level
  const shortName = [series?.short_label ?? title, transformed ? changeTag(series.transform, series.unit) : null].filter(Boolean).join(", ");
  const label = baselineLabel(DEFAULT_BASELINE);
  const base = useMemo(
    () =>
      givenBaseline(baseline) ??
      windowBaseline(points, DEFAULT_BASELINE, {
        sdFloor: series?.sd_floor ?? null,
        convention: series?.period_convention,
        minCount: series?.frequency === "Q" ? 8 : 24,
      }),
    [baseline, points, series],
  );
  // The dial's target for this series (CPI's 2%), when not given
  const dialTarget = useMemo(() => {
    const dial = dials.rows?.[seriesId];
    const ref = dial?.series === seriesId ? (dial.references ?? []).find((r) => r.kind === "target" && r.value != null) : null;
    return ref ? { value: ref.value, label: ref.label ?? `Target ${formatValue(ref.value, dial.unit)}` } : null;
  }, [dials.rows, seriesId]);
  const line = target ?? dialTarget;
  // A change is printed as where it was opened from prints it, not with the level's decimals
  const shownDecimals = transformed ? changeDecimals ?? 1 : decimals;
  const fmt = (v) => formatValue(v, unit, { decimals: shownDecimals });
  const latest = points.at(-1) ?? null;
  const z = latest ? zOf(latest.value, base) : null;
  const chip = zChipText(z, { signed: true });
  const headline = series ? seriesHeadline({ name: title, observations: points, unit, decimals: shownDecimals, flatThreshold: series.flat_threshold }) : null;
  const shown = pointsInRange(points, range);
  // Every month (or quarter) in the range: a missing one is a break, joined by a dotted line
  const bridged = withBridges(fillPeriods(shown.map((p) => ({ period: p.period, value: p.value }))), [{ key: "value" }]);
  const rows = bridged.rows.map((r) => ({ ...r, x: periodOrdinal(r.period) }));
  const gaps = { periods: bridged.periods, bridges: bridged.bridges.map((b) => b.key), label: gapLabel(bridged.periods, country), short: gapLabel(bridged.periods, country, { short: true }), note: (p) => gapNote(p, country) };
  const latestPeriod = latest ? shortPeriod(observationLabel(latest)) : null;
  // The dial's icon for a dial's series, else a line (a heat-map row's
  // topic icon, if HeatMap passes it)
  const iconName = icon ?? DIALS.find((d) => d.series === seriesId)?.icon ?? "line";
  const cardDates = useCardDates(series ? { text: dataThroughText([{ ...series, observations: points }]), series: [seriesId], stale: staleList([series], manifest) } : null);
  const fullTitle = `${title}: history`;
  const zWords = z != null ? describeZ(z) : null;

  const legendItems = [
    { key: "outturn", label: "Outturn", colour: CHART_COLOURS.brand, kind: "line" },
    ...(base
      ? [
          { key: "average", label: `${label} average`, colour: CHART_COLOURS.reference, kind: "dash", dash: REFERENCE_DASH },
          { key: "band", label: "±1 SD band", colour: CHART_COLOURS.reference, kind: "band" },
        ]
      : []),
    ...(line ? [{ key: "target", label: line.label, colour: CHART_COLOURS.ink, kind: "line" }] : []),
  ];

  const csv = () =>
    buildChartCsv({
      title: fullTitle,
      units: usSpelling(unitWords(unit), countryCode) || unit,
      source: [series?.source?.publisher, series?.source?.dataset, series?.source?.series_id].filter(Boolean).join(", ") || undefined,
      licence: series?.source?.licence ?? null,
      columns: [
        { key: "period", label: periodHeading(offset) },
        { key: "value", label: series?.label ?? title, decimals: 4 },
        { key: "z", label: `Distance from the ${label} average (SD)`, decimals: 2 },
        { key: "mean", label: `${label} average`, decimals: 4 },
        { key: "low", label: `${label} average minus 1 SD`, decimals: 4 },
        { key: "high", label: `${label} average plus 1 SD`, decimals: 4 },
        ...(line ? [{ key: "target", label: line.label, decimals: 4 }] : []),
      ],
      notes: gapCaveats(bridged.periods, country),
      rows: bridged.rows.map((p) => ({
        period: p.period,
        value: p.value,
        z: zOf(p.value, base),
        mean: base?.mean ?? null,
        low: base?.low ?? null,
        high: base?.high ?? null,
        target: line?.value ?? null,
      })),
    });

  const info = series && {
    shows: `${series.label}: every published value in the chosen range, against the ${label} average.`,
    read: [
      markedItem({ kind: "line", colour: CHART_COLOURS.brand }, "The teal line joins each published value with straight segments."),
      markedItem({ kind: "band", colour: CHART_COLOURS.highlight }, `The shaded years are the ${label} baseline.`),
      base ? markedItem({ kind: "dash", colour: CHART_COLOURS.reference, dash: REFERENCE_DASH }, `The dashed line is the ${label} average; the faint band is one standard deviation either side of it.`) : `This series has too few values in ${label} for an average.`,
      line ? markedItem({ kind: "line", colour: CHART_COLOURS.ink }, `The dark line is the ${line.label}.`) : null,
      base
        ? markedItem({ kind: "dot", colour: CHART_COLOURS.ink }, `The dot on the latest value and the chip above the chart are coloured by distance from the ${label} average, deeper further away. ${goodText(good)}`)
        : null,
    ].filter(Boolean),
    how: [
      transformed ? usSpelling(TRANSFORM_WORDS[series.transform], countryCode) ?? series.transform_label ?? null : null,
      base ? "The average and the sample standard deviation are taken over January 2016 to December 2019." : null,
      floorText({ baseline, unit }, label),
    ].filter(Boolean),
    caveats: [...gapCaveats(bridged.periods, country), series.period_convention === "middle_month_of_rolling_quarter" ? "Each value covers 3 months. ONS dates it by the middle month, which is where the chart places it and the date in the CSV." : null].filter(Boolean),
    sources: [sourceEntry(series)],
  };

  const plotLabel = [`${fullTitle}.`, headline, zWords ? `${zWords[0].toUpperCase()}${zWords.slice(1)}.` : null].filter(Boolean).join(" ");

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        className="history-dialog"
        showCloseButton={false}
        data-reduced-motion={reduced || undefined}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          if (returnTo?.isConnected && typeof returnTo.focus === "function") returnTo.focus();
        }}
      >
        <header className="history-dialog-header">
          <div className="history-dialog-heading">
            <DialogTitle className="history-dialog-title">
              <TitleIcon name={iconName} />
              <span className="history-dialog-name">{title}</span>
              <span className="policy-sr-only">: history</span>
              <span className="history-dialog-kicker" aria-hidden="true">
                History
              </span>
            </DialogTitle>
            <DialogClose asChild>
              <button type="button" className="history-dialog-close" aria-label="Close">
                <X size={18} aria-hidden="true" />
              </button>
            </DialogClose>
          </div>
          <DialogDescription className="history-dialog-headline">
            {file.status === "ready" ? headline ?? "No values are published yet." : file.status === "loading" ? "Loading the series…" : "This series could not be loaded."}
          </DialogDescription>
          {chip && (
            <p className="history-dialog-chip-row">
              <span className="history-dialog-chip" style={chipStyle(z, good)} title={describeZ(z, DEFAULT_BASELINE, { long: true })}>
                {chip}
              </span>
            </p>
          )}
        </header>
        <div className="history-dialog-body">
          {series && points.length > 0 && (
            <>
              <div className="history-dialog-controls">
                <RangeControl value={range} onChange={setRange} name={title} />
                <div className="history-dialog-actions">
                  <ViewToggle value={view} onChange={setView} name={title} />
                  <ChartDownloadMenu
                    download={{
                      chartRef: plotRef,
                      name: `${seriesId}-history`,
                      exportOptions: {
                        title: fullTitle,
                        legendItems: legendItems.map((item) => ({ label: item.label, color: item.colour, type: item.kind === "band" ? "rect" : "line", dash: item.dash })),
                        logo: CHART_LOGO,
                        reservedLegendHeight: 0,
                        tags: () => tagWords(cardDates),
                      },
                      csv,
                    }}
                    chartTitle={fullTitle}
                  />
                </div>
              </div>
              <div ref={plotRef} className="history-dialog-plot">
                {view === "chart" ? (
                  <SeriesHistoryDialogChart
                    rows={rows}
                    unit={unit}
                    decimals={shownDecimals}
                    base={base}
                    target={line}
                    latestZ={z}
                    good={good}
                    latestPeriod={latestPeriod}
                    periodName={(p) => windowName(p, offset)}
                    name={shortName}
                    label={plotLabel}
                    baseline={DEFAULT_BASELINE}
                    baselineText={label}
                    gaps={gaps}
                    animate={!reduced}
                  />
                ) : (
                  <div className="history-dialog-table">
                    <table className="data-table">
                      <caption className="policy-sr-only">{fullTitle}, newest first</caption>
                      <thead>
                        <tr>
                          <th scope="col">Period</th>
                          <th scope="col">{shortName}</th>
                          <th scope="col">From the {label} average</th>
                        </tr>
                      </thead>
                      <tbody>
                        {[...bridged.rows].reverse().map((p) => (
                          <tr key={p.period}>
                            <td className="is-text">{observationLabel(shown.find((o) => o.period === p.period) ?? { ...p, window_offset: offset })}</td>
                            <td>{p.value == null ? <span title={gapNote(p.period, country)}>–</span> : fmt(p.value)}</td>
                            <td>{sdText(zOf(p.value, base))}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
              {view === "chart" && <LegendBox items={legendItems} label={`${title}: legend`} />}
            </>
          )}
        </div>
        {info && (
          <footer className="history-dialog-footer">
            <AboutThisChart info={withDates(info, cardDates)} />
          </footer>
        )}
      </DialogContent>
    </Dialog>
  );
}
