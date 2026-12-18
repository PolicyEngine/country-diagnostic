import { useState } from "react";
import ChartCard from "../ChartCard";
import ViewToggle from "../ViewToggle";
import { HistoryBarChart } from "../charts/HistoryChart";
import CardState from "./CardState";
import { useManifest } from "../../hooks/useManifest";
import { sourceEntry } from "./SeriesCard";
import { useDataFiles } from "../../hooks/useDataFile";
import { FILES, PARSE } from "../../utils/dataContract";
import { buildChartCsv } from "../../utils/chartCsv";
import { useCountry } from "../../utils/country";
import { SERIES_COLOURS, fittedAxis } from "../../utils/chartTheme";
import { dataThroughText, staleList } from "../../utils/headline";
import { tickValue } from "./SeriesCard";
import { observationLabel } from "../../utils/periods";
import { formatValue, usSpelling } from "../../utils/values";
import { applyTransform } from "../../utils/transforms";

/**
 * The latest value of each group of a measure published by group (the
 * Household Costs Indices by income decile, tenure and for retired
 * households): one bar per group, all in one colour, with the headline
 * naming the highest and lowest. The groups are either one file per group
 * (`card.series` a list of ids; each file's short label names its group)
 * or one file with a `breakdown` ([{ id, label, observations }]).
 */
export function latestByGroup(seriesList) {
  const groups = seriesList.flatMap((series) =>
    series.breakdown?.length ? series.breakdown : [{ label: series.short_label ?? series.label, observations: series.observations }],
  );
  // Words every group's name starts with ("HCI") are the measure's, not the group's
  const words = groups.map((g) => String(g.label).split(" "));
  let common = 0;
  while (groups.length > 1 && words.every((w) => w.length > common + 1 && w[common] === words[0][common])) common += 1;
  return groups
    .map((group) => ({ ...group, label: String(group.label).split(" ").slice(common).join(" ") }))
    .map((group) => {
      const last = group.observations.filter((o) => o.value != null).at(-1);
      return last ? { group: group.label, value: last.value, period: last.period, label: last.label ?? null } : null;
    })
    .filter(Boolean);
}

/**
 * The card's headline, one short sentence: "In July to September 2026,
 * the 12-month rate ranged from 3.2% to 4.3% across groups." Which group
 * is highest and lowest is in About this chart (groupsExtremes).
 */
export function groupsHeadline(rows, fmt, period) {
  const sorted = [...rows].sort((a, b) => b.value - a.value);
  if (!sorted.length) return null;
  if (sorted.length === 1) return `The 12-month rate was ${fmt(sorted[0].value)} in ${period}.`;
  return `In ${period}, the 12-month rate ranged from ${fmt(sorted.at(-1).value)} to ${fmt(sorted[0].value)} across groups.`;
}

/** The highest and lowest groups, for About this chart. */
export function groupsExtremes(rows, fmt) {
  const sorted = [...rows].sort((a, b) => b.value - a.value);
  if (sorted.length < 2) return [];
  return [`Highest: ${sorted[0].group}, ${fmt(sorted[0].value)}.`, `Lowest: ${sorted.at(-1).group}, ${fmt(sorted.at(-1).value)}.`];
}

export default function GroupsCard({ card }) {
  const { code: country } = useCountry();
  const ids = Array.isArray(card.series) ? card.series : [card.series];
  const loaded = useDataFiles(ids.map((id) => FILES.series(id)), PARSE.series);
  const [view, setView] = useState("chart");
  // A card's `transform` ("as_file": the US files' own 12-month changes) applies to each group
  const seriesList = ids
    .map((id) => loaded.files[FILES.series(id)])
    .filter(Boolean)
    .map((s) => (card.transform ? { ...s, ...applyTransform(s, card.transform), decimals: 1 } : s))
    // A card's own short names for the bars (`labels`: { id: name })
    .map((s) => (card.labels?.[s.id] ? { ...s, short_label: card.labels[s.id] } : s));
  const manifest = useManifest();
  const series = seriesList[0];
  const rows = latestByGroup(seriesList);
  if (loaded.status !== "ready" || !rows.length) {
    return <CardState title={card.title} status={loaded.status === "ready" ? "missing" : loaded.status} line={card.line} />;
  }
  const unit = series.unit ?? "percent";
  const fmt = (v) => formatValue(v, unit, { decimals: series.decimals ?? 1 });
  // The period in words, without a publisher's "(provisional)"
  const period = observationLabel(rows.at(-1)).replace(/\s*\([^)]*\)/g, "");
  const summary = groupsHeadline(rows, fmt, period);
  // Bars start from zero
  const axis = fittedAxis(rows.map((r) => r.value));
  const csv = () =>
    buildChartCsv({
      title: card.title,
      units: usSpelling("Per cent, change on a year earlier", country),
      source: [series.source?.publisher, series.source?.dataset, series.source?.series_id].filter(Boolean).join(", ") || undefined,
      licence: series.source?.licence ?? null,
      columns: [
        { key: "group", label: "Group" },
        { key: "period", label: "Period" },
        { key: "value", label: "12-month rate", decimals: 2 },
      ],
      rows,
    });
  return (
    <ChartCard
      id={card.id}
      title={card.title}
      summary={summary}
      viewToggle={<ViewToggle value={view} onChange={setView} name={card.title} />}
      download={{ filename: card.id, csv, legendItems: [{ label: `12-month rate, ${period}`, color: SERIES_COLOURS[0] }] }}
      dates={{ text: dataThroughText(seriesList), stale: staleList(seriesList, manifest), series: ids }}
      info={{
        shows: card.line,
        read: ["One bar per group: its latest 12-month rate.", ...groupsExtremes(rows, fmt)],
        caveats: [card.subtitle].filter(Boolean),
        sources: [sourceEntry(series)],
      }}
    >
      {view === "table" ? (
        <div className="chart-plot ls-table-wrapper">
          <table className="ls-table">
            <thead>
              <tr>
                <th scope="col">Group</th>
                <th scope="col">{period}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.group}>
                  <th scope="row">{r.group}</th>
                  <td>{fmt(r.value)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <HistoryBarChart
          data={rows}
          series={[{ key: "value", name: "12-month rate", colour: SERIES_COLOURS[0] }]}
          xKey="group"
          xFormat={String}
          yFormat={(v) => tickValue(v, unit)}
          tooltipFormat={fmt}
          yDomain={axis.domain}
          yTicks={axis.ticks}
          legendItems={[{ label: `12-month rate, ${period}`, color: SERIES_COLOURS[0] }]}
        />
      )}
    </ChartCard>
  );
}
