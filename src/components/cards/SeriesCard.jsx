import { useMemo, useState } from "react";
import ControlBar from "../ControlBar";
import { markedItem } from "../InfoSections";
import TimeSeriesCard from "../charts/TimeSeriesCard";
import CardState from "./CardState";
import { useDataFiles } from "../../hooks/useDataFile";
import { FILES, PARSE } from "../../utils/dataContract";
import { applyTransform } from "../../utils/transforms";
import { formatPeriod, monthFromOrdinal, periodHeading, periodKind, periodOrdinal, windowName, windowOffset, withWindow } from "../../utils/periods";
import { formatValue, unitWords, usSpelling } from "../../utils/values";
import { useCountry } from "../../utils/country";
import { fillPeriods, gapCaveats, withBridges } from "../../utils/gaps";
import { CHART_COLOURS } from "../../utils/chartTheme";
import { dataThroughText, seriesHeadline } from "../../utils/headline";
import { DEFAULT_BASELINE, baselineLabel } from "../../utils/deviation";
import { useManifest } from "../../hooks/useManifest";
import { displayLabel, levelLabel } from "../../utils/displayLabels";
import "./cards.css";

/** The ranges a history card offers, newest data last. */
export const HISTORY_RANGES = [
  { value: "5y", label: "5 years", months: 60 },
  { value: "10y", label: "10 years", months: 120 },
  { value: "2000", label: "Since 2000", from: "2000-01" },
];

const TRANSFORM_WORDS = {
  pct_change_12m: "Change on the same month a year earlier, in per cent.",
  pct_change_4q: "Change on the same quarter a year earlier, in per cent.",
  pct_change_3m_on_3m: "The latest 3 months against the previous 3 months, in per cent.",
};

/** The source of a series as an "About this chart" entry. */
export function sourceEntry(series) {
  const s = series.source ?? {};
  const parts = [s.publisher, s.dataset, s.series_id].filter(Boolean);
  return {
    label: `${parts.join(", ")}${parts.length ? ": " : ""}${series.label}`,
    href: s.url && /^https?:/.test(s.url) ? s.url : undefined,
    note: s.licence ? `Licence: ${s.licence}` : undefined,
  };
}

/**
 * Rows for a time-series chart: one per period, each series' value under
 * its id, oldest first.
 */
export function mergeRows(seriesList) {
  const byPeriod = new Map();
  for (const { id, observations } of seriesList) {
    for (const o of observations) {
      if (o.value == null) continue;
      const row = byPeriod.get(o.period) ?? { period: o.period };
      row[id] = o.value;
      byPeriod.set(o.period, row);
    }
  }
  return [...byPeriod.values()].sort((a, b) => periodOrdinal(a.period) - periodOrdinal(b.period));
}

/** The rows a range keeps, counted back from the latest period. */
export function rowsInRange(rows, range) {
  if (!rows.length) return rows;
  const spec = HISTORY_RANGES.find((r) => r.value === range) ?? HISTORY_RANGES[0];
  const last = periodOrdinal(rows.at(-1).period);
  const from = spec.from ? periodOrdinal(spec.from) : last - spec.months + 1;
  return rows.filter((r) => periodOrdinal(r.period) >= from);
}

// Units the tick labels carry themselves ("3%", "£50bn"): no title above the plot
const UNITS_IN_TICKS = new Set(["percent", "pp", "gbp_bn", "gbp_m", "gbp"]);

/** A y tick: as few decimals as the value needs ("3%", "2.5%"), never "3.0%". */
export function tickValue(v, unit) {
  const whole = Number.isInteger(Math.round(v * 1e6) / 1e6);
  const tenths = Number.isInteger(Math.round(v * 10 * 1e6) / 1e6);
  return formatValue(v, unit, { decimals: whole ? 0 : tenths ? 1 : 2 });
}

/**
 * The card's headline as one short sentence: no parentheses, and the
 * earlier value's date dropped when the sentence runs past 15 words
 * ("…, down from 4.1%." for "…, down from 4.1% in June to August 2026.").
 */
export function shortHeadline(text) {
  if (!text) return text;
  let out = String(text).replace(/\s*\([^)]*\)/g, "");
  if (out.split(/\s+/).length > 15) out = out.replace(/(from \S+) in [^,.]+\.$/, "$1.");
  return out;
}

/**
 * A topic tab's history card (views.js `kind: "series"`): its series'
 * files, drawn as lines over the chosen range, with the 2016-19 years
 * shaded, any target line, a one-sentence headline computed from the
 * first series, "Data through" in its foot and "About this chart" built
 * from the files' metadata. `alt` adds a second view of other series
 * (mortgage approvals beside the rates), chosen in the Options pill.
 *
 * @param {Object} props
 * @param {Object} props.card - The card's spec from views.js
 */
export default function SeriesCard({ card }) {
  const country = useCountry();
  const countryCode = country.code;
  const [range, setRange] = useState("5y");
  const [show, setShow] = useState("main");
  const views = [
    { value: "main", label: card.mainLabel ?? "Rates", series: card.series, name: card.name },
    ...(card.extra?.length ? [{ value: "extra", label: card.extraLabel ?? "Approvals", series: card.extra, name: null }] : []),
  ];
  const view = views.find((v) => v.value === show) ?? views[0];
  const names = useMemo(() => view.series.map(FILES.series), [view.series]);
  const loaded = useDataFiles(names, PARSE.series);
  const manifest = useManifest();

  const seriesList = useMemo(
    () =>
      view.series
        .map((id) => loaded.files[FILES.series(id)])
        .filter(Boolean)
        .map((series) => {
          const wanted = typeof card.transform === "string" ? card.transform : card.transform?.[series.id];
          const { observations, unit, transformed } = applyTransform(series, wanted);
          const transformedBy = transformed ? (wanted === "as_file" ? series.transform : wanted) : null;
          const offset = windowOffset(series.period_convention, transformedBy);
          return {
            ...series,
            label: transformed ? series.label : levelLabel(series),
            observations: withWindow(observations, offset),
            offset,
            unit,
            decimals: transformed ? 1 : series.decimals,
            transformedBy,
          };
        }),
    [loaded, view.series, card.transform],
  );

  if (loaded.status !== "ready" || !seriesList.length) {
    return <CardState title={card.title} icon={card.icon} status={loaded.status} line={card.line} />;
  }

  const first = seriesList[0];
  const unit = first.unit;
  const mixed = new Set(seriesList.map((s) => periodKind(s.observations.find((o) => o.value != null)?.period))).size > 1;
  // Every month (or quarter) in the range, a missing one kept as a break
  const all = mixed ? mergeRows(seriesList) : fillPeriods(mergeRows(seriesList));
  const rows = rowsInRange(all, range);
  const monthly = rows.length && periodKind(rows[0].period) === "month";
  const breaks = mixed ? [] : withBridges(rows, seriesList.map((s) => ({ key: s.id }))).periods;
  const breakNotes = gapCaveats(breaks, country);
  const fmt = (v) => formatValue(v, unit, { decimals: first.decimals });
  const baseline = DEFAULT_BASELINE;
  const band = monthly
    ? [baseline.start, baseline.end]
    : [`${baseline.start.slice(0, 4)}-Q1`, `${baseline.end.slice(0, 4)}-Q4`];
  // A series that starts after 2016 has no average period to shade
  const hasBaseline = band.every((p) => all.some((r) => r.period === p));
  // The card's own name for its first series, only when that series loaded
  const fullHeadline = view.name && first.id === view.series[0]
    ? seriesHeadline({
        name: view.name,
        verb: card.verb,
        observations: first.observations,
        unit,
        decimals: first.decimals,
        flatThreshold: first.flat_threshold,
      })
    : seriesHeadline({ name: first.short_label, observations: first.observations, unit, decimals: first.decimals });
  const headline = shortHeadline(fullHeadline);
  const labelled = seriesList.map((s) => ({ id: s.id, short: displayLabel(s), full: s.label }));
  const stale = seriesList.filter((s) => manifest?.sources?.[s.id]?.status === "stale").map((s) => ({ series: s, source: manifest.sources[s.id] }));
  // The 3-month window the card's monthly values cover, where they all share one
  const offsets = [...new Set(seriesList.filter((s) => s.observations.some((o) => periodKind(o.period) === "month")).map((s) => s.offset))];
  const offset = offsets.length === 1 ? offsets[0] : null;
  const xFormat = (p) => windowName(p, offset, { short: true });
  // The span in single months, a window by the month it ends in
  const endMonth = (p) => formatPeriod(offset ? monthFromOrdinal(periodOrdinal(p) + offset) : p, { short: true });
  const periodText = rows.length ? `${endMonth(rows[0].period)} to ${endMonth(rows.at(-1).period)}` : "";

  // Lines in different units or on different scales: a panel each (card.panels)
  const panels =
    view.value === "main" && card.panels
      ? card.panels
          .map((p) => {
            const own = seriesList.find((sl) => p.series.includes(sl.id));
            if (!own) return null;
            return {
              keys: p.series,
              label: p.label,
              yFormat: (v) => tickValue(v, own.unit),
              valueFormat: (v) => formatValue(v, own.unit, { decimals: own.decimals }),
            };
          })
          .filter(Boolean)
      : null;

  const controls = (
    <ControlBar
      name={card.title}
      options={[
        { label: "Range", value: range, onChange: setRange, options: HISTORY_RANGES.map(({ value, label }) => ({ value, label })) },
        views.length > 1 && { label: "Show", value: view.value, onChange: setShow, options: views.map(({ value, label }) => ({ value, label })) },
      ]}
    />
  );

  return (
    <TimeSeriesCard
      key={view.value}
      id={card.id}
      title={card.title}
      summary={headline}
      period={periodText}
      rows={rows}
      // Series of different frequencies share the rows, so each has gaps
      // at the other's periods: join across them. The chip shows the short
      // name; the full one is in its tooltip, the chart's tooltip and the CSV
      series={labelled.map((s) => ({ key: s.id, label: s.short, title: s.full, connect: mixed }))}
      xFormat={xFormat}
      xTickFormat={(p) => formatPeriod(p, { short: true })}
      periodLabel={periodHeading(offset)}
      monthAxis
      yFormat={(v) => tickValue(v, unit)}
      valueFormat={fmt}
      yLabel={UNITS_IN_TICKS.has(unit) ? undefined : unitWords(unit) || undefined}
      units={usSpelling(unitWords(unit), countryCode)}
      sourceText={seriesList.map((s) => [s.source?.publisher, s.source?.series_id].filter(Boolean).join(" ")).join("; ")}
      licence={first.source?.licence ?? null}
      highlight={band}
      highlightLabel={`${baselineLabel(baseline)}`}
      referenceLines={view.value === "main" && card.target ? [{ y: card.target.value, label: card.target.label }] : []}
      controls={controls}
      dates={{ text: dataThroughText(seriesList), stale, series: seriesList.map((s) => s.id) }}
      csvNotes={breakNotes}
      panels={panels}
      info={{
        shows: card.line,
        read: [
          labelled.length > 1 ? "Each chip under the chart shows or hides its line." : null,
          hasBaseline
            ? markedItem({ kind: "band", colour: CHART_COLOURS.highlight }, `The shaded years are the ${baselineLabel(baseline)} average period the heat map compares against.`)
            : null,
          card.target ? markedItem({ kind: "dash", colour: CHART_COLOURS.reference }, `The dashed line marks the ${card.target.label}.`) : null,
        ].filter(Boolean),
        how: seriesList.filter((s) => s.transformedBy).map((s) => `${displayLabel(s)}: ${usSpelling(TRANSFORM_WORDS[s.transformedBy], countryCode)}`),
        definitions: labelled.filter((s) => s.full && s.full !== s.short).map((s) => ({ term: s.short, meaning: s.full })),
        caveats: [
          card.subtitle,
          ...(card.caveats ?? []),
          // Read from the source with the figures (the use behind the energy price cap)
          ...(card.caveats ? seriesList.flatMap((s) => s.notes ?? []) : []),
          ...breakNotes,
          seriesList.some((s) => s.period_convention === "middle_month_of_rolling_quarter")
            ? "Each value covers 3 months. ONS dates it by the middle month, which is where the chart places it and the date in the CSV."
            : null,
        ].filter(Boolean),
        sources: seriesList.map(sourceEntry),
      }}
    />
  );
}
