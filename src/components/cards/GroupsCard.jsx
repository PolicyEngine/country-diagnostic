import { useState } from "react";
import ChartCard from "../ChartCard";
import ViewToggle from "../ViewToggle";
import { HistoryBarChart } from "../charts/HistoryChart";
import CardState from "./CardState";
import CardFoot from "./CardFoot";
import { useManifest } from "../../hooks/useManifest";
import { sourceEntry } from "./SeriesCard";
import { useDataFiles } from "../../hooks/useDataFile";
import { FILES, PARSE } from "../../utils/dataContract";
import { buildChartCsv } from "../../utils/chartCsv";
import { SERIES_COLOURS, fittedAxis } from "../../utils/chartTheme";
import { dataThroughText, staleList } from "../../utils/headline";
import { observationLabel } from "../../utils/periods";
import { formatValue } from "../../utils/values";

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

export default function GroupsCard({ card }) {
  const ids = Array.isArray(card.series) ? card.series : [card.series];
  const loaded = useDataFiles(ids.map((id) => FILES.series(id)), PARSE.series);
  const [view, setView] = useState("chart");
  const seriesList = ids.map((id) => loaded.files[FILES.series(id)]).filter(Boolean);
  const manifest = useManifest();
  const series = seriesList[0];
  const rows = latestByGroup(seriesList);
  if (loaded.status !== "ready" || !rows.length) {
    return <CardState title={card.title} status={loaded.status === "ready" ? "missing" : loaded.status} line={card.line} />;
  }
  const unit = series.unit ?? "percent";
  const fmt = (v) => formatValue(v, unit, { decimals: series.decimals ?? 1 });
  const sorted = [...rows].sort((a, b) => b.value - a.value);
  const period = observationLabel(rows.at(-1));
  const summary =
    sorted.length > 1
      ? `In ${period}, the 12-month rate was highest for ${sorted[0].group} (${fmt(sorted[0].value)}) and lowest for ${sorted.at(-1).group} (${fmt(sorted.at(-1).value)}).`
      : `${sorted[0].group}: ${fmt(sorted[0].value)} in ${period}.`;
  const axis = fittedAxis(rows.map((r) => r.value));
  const csv = () =>
    buildChartCsv({
      title: card.title,
      units: "Per cent, change on a year earlier",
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
      subtitle={card.subtitle}
      summary={summary}
      viewToggle={<ViewToggle value={view} onChange={setView} name={card.title} />}
      download={{ filename: card.id, csv }}
      foot={<CardFoot text={dataThroughText(seriesList)} stale={staleList(seriesList, manifest)} />}
      info={{ shows: card.line, caveats: [card.subtitle].filter(Boolean), sources: [sourceEntry(series)] }}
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
          yFormat={(v) => `${v}%`}
          tooltipFormat={fmt}
          yLabel="Per cent"
          yDomain={axis.domain}
          yTicks={axis.ticks}
          legendItems={[{ label: `12-month rate, ${period}`, color: SERIES_COLOURS[0] }]}
        />
      )}
    </ChartCard>
  );
}
