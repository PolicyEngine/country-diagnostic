import { useMemo, useState } from "react";
import ControlBar from "../ControlBar";
import TimeSeriesCard from "../charts/TimeSeriesCard";
import CardState from "./CardState";
import CardFoot from "./CardFoot";
import { useDataFiles } from "../../hooks/useDataFile";
import { FILES, PARSE } from "../../utils/dataContract";
import { applyTransform } from "../../utils/transforms";
import { formatPeriod, periodKind, periodOrdinal } from "../../utils/periods";
import { formatValue, unitWords } from "../../utils/values";
import { dataThroughText, seriesHeadline } from "../../utils/headline";
import { DEFAULT_BASELINE, baselineLabel } from "../../utils/deviation";
import { useManifest } from "../../hooks/useManifest";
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

/** Each January's period in the rows (or each first quarter), for the x axis. */
function yearTicks(rows) {
  const starts = rows.filter((r) => /-(01|Q1)$/.test(r.period)).map((r) => r.period);
  // Every other year when there are many
  return starts.length > 8 ? starts.filter((_, i) => i % Math.ceil(starts.length / 8) === 0) : starts;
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
          return { ...series, observations, unit, decimals: transformed ? 1 : series.decimals, transformedBy: transformed ? wanted : null };
        }),
    [loaded, view.series, card.transform],
  );

  if (loaded.status !== "ready" || !seriesList.length) {
    return <CardState title={card.title} icon={card.icon} status={loaded.status} line={card.line} />;
  }

  const first = seriesList[0];
  const unit = first.unit;
  const all = mergeRows(seriesList);
  const rows = rowsInRange(all, range);
  const monthly = rows.length && periodKind(rows[0].period) === "month";
  const mixed = new Set(seriesList.map((s) => periodKind(s.observations.find((o) => o.value != null)?.period))).size > 1;
  const fmt = (v) => formatValue(v, unit, { decimals: first.decimals });
  const baseline = DEFAULT_BASELINE;
  const band = monthly
    ? [baseline.start, baseline.end]
    : [`${baseline.start.slice(0, 4)}-Q1`, `${baseline.end.slice(0, 4)}-Q4`];
  // The card's own name for its first series, only when that series loaded
  const headline = view.name && first.id === view.series[0]
    ? seriesHeadline({
        name: view.name,
        observations: first.observations,
        unit,
        decimals: first.decimals,
        flatThreshold: first.flat_threshold,
      })
    : seriesHeadline({ name: first.short_label, observations: first.observations, unit, decimals: first.decimals });
  const stale = seriesList.filter((s) => manifest?.sources?.[s.id]?.status === "stale").map((s) => ({ series: s, source: manifest.sources[s.id] }));
  const periodText = rows.length ? `${formatPeriod(rows[0].period, { short: true })} to ${formatPeriod(rows.at(-1).period, { short: true })}` : "";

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
      subtitle={card.subtitle}
      summary={headline}
      period={periodText}
      rows={rows}
      // Series of different frequencies share the rows, so each has gaps
      // at the other's periods: join across them
      series={seriesList.map((s) => ({ key: s.id, label: s.label, short: s.short_label, connect: mixed }))}
      xFormat={(p) => formatPeriod(p, { short: true })}
      xTickValues={yearTicks(rows)}
      xTickFormat={(p) => String(p).slice(0, 4)}
      dots={rows.length <= 24}
      yFormat={(v) => formatValue(v, unit, { decimals: Math.abs(v) < 10 && !Number.isInteger(v) ? 1 : 0 })}
      valueFormat={fmt}
      yLabel={unitWords(unit) || undefined}
      units={unitWords(unit)}
      sourceText={seriesList.map((s) => [s.source?.publisher, s.source?.series_id].filter(Boolean).join(" ")).join("; ")}
      highlight={band}
      highlightLabel={`${baselineLabel(baseline)}`}
      referenceLines={view.value === "main" && card.target ? [{ y: card.target.value, label: card.target.label }] : []}
      controls={controls}
      foot={<CardFoot text={dataThroughText(seriesList)} stale={stale} />}
      info={{
        shows: card.line,
        how: [
          ...seriesList.filter((s) => s.transformedBy).map((s) => `${s.label}: ${TRANSFORM_WORDS[s.transformedBy]}`),
          `The shaded years are the ${baselineLabel(baseline)} baseline the heat map compares against.`,
          card.target ? `The dashed line marks the ${card.target.label}.` : null,
        ].filter(Boolean),
        caveats: [
          card.subtitle,
          seriesList.some((s) => s.period_convention === "middle_month_of_rolling_quarter")
            ? "ONS dates a 3-month window by its middle month; the chart and table use ONS's dates."
            : null,
        ].filter(Boolean),
        sources: seriesList.map(sourceEntry),
      }}
    />
  );
}
