import { useState } from "react";
import { Bar, BarChart, CartesianGrid, Customized, ResponsiveContainer, XAxis, YAxis } from "recharts";
import ChartCard from "../ChartCard";
import ViewToggle from "../ViewToggle";
import { ChartRows } from "../charts/HistoryChart";
import { Tooltip } from "../ViewportTooltip";
import { TOOLTIP_PROPS } from "../ChartTooltip";
import CardState from "./CardState";
import CardFoot from "./CardFoot";
import { useManifest } from "../../hooks/useManifest";
import { staleSource } from "../../utils/headline";

// The manifest's sources behind the HCI groups file (any one stale marks the card)
const HCI_SOURCES = ["hci_all", "hci_decile_1", "hci_decile_10", "hci_retired", "hci_private_renter"];
import useDataFile from "../../hooks/useDataFile";
import ChartUnitLabel, { UNIT_LABEL_TOP_MARGIN } from "../../utils/ChartUnitLabel";
import { FILES, PARSE } from "../../utils/dataContract";
import { buildChartCsv } from "../../utils/chartCsv";
import { AXIS_LINE, GRID_PROPS, SERIES_COLOURS, TICK_STYLE, fittedAxis, useNarrowViewport } from "../../utils/chartTheme";
import { observationLabel } from "../../utils/periods";
import { formatValue } from "../../utils/values";

/** ONS group names in sentence case: "Income Decile 1" as "Income decile 1". */
export const groupName = (name) => {
  const text = String(name).toLowerCase();
  return text.charAt(0).toUpperCase() + text.slice(1);
};

/** Short names for the chart's axis; the table and tooltip keep ONS's full names. */
const SHORT_NAMES = {
  "mortgagor and other owner occupier": "Mortgagors",
  "outright owner occupier": "Outright owners",
  "social and other renter": "Social renters",
  "private renter": "Private renters",
};
export const shortGroupName = (name) => SHORT_NAMES[String(name).toLowerCase()] ?? groupName(name);

/** A group's name on one line (recharts would wrap it at the axis width). */
function GroupTick({ x, y, payload }) {
  return (
    <text x={x} y={y} dy={4} textAnchor="end" style={TICK_STYLE} fill={TICK_STYLE.fill}>
      {payload?.value}
    </text>
  );
}

/** "a", "a and b", "a, b and c". */
const listText = (items) => (items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`);

/**
 * The headline: every group tied for the highest and for the lowest rate
 * (at the published 1 decimal place), then the all-households rate.
 */
export function hciHeadline(groups, period, fmt) {
  const others = groups.filter((g) => !/^all households$/i.test(g.group));
  const all = groups.find((g) => /^all households$/i.test(g.group));
  if (others.length < 2) return null;
  const values = others.map((g) => g.value);
  const at = (v) => listText(others.filter((g) => fmt(g.value) === fmt(v)).map((g) => groupName(g.group).toLowerCase()));
  const high = Math.max(...values);
  const low = Math.min(...values);
  const lead = `In ${period}, the 12-month rate was highest, at ${fmt(high)}, for ${at(high)}; and lowest, at ${fmt(low)}, for ${at(low)}.`;
  return all ? `${lead} For all households it was ${fmt(all.value)}.` : lead;
}

/**
 * The Household Costs Indices by household group (hci_groups.json): the
 * latest 12-month rate for each group as one horizontal bar, all in one
 * colour, in the order ONS publishes them.
 */
export default function HciGroupsCard({ card }) {
  const file = useDataFile(FILES.hciGroups, PARSE.hciGroups);
  const [view, setView] = useState("chart");
  const narrow = useNarrowViewport();
  const data = file.rows;
  const manifest = useManifest();
  if (file.status !== "ready" || !data) {
    return <CardState title={card.title} status={file.status === "ready" ? "missing" : file.status} line={card.line} />;
  }
  const fmt = (v) => formatValue(v, data.unit, { decimals: 1 });
  const period = observationLabel({ period: data.period, label: data.label });
  const rows = data.groups.map((g) => ({ ...g, name: groupName(g.group), short: shortGroupName(g.group) }));
  const axis = fittedAxis([0, ...rows.map((r) => r.value)]);
  const source = data.source
    ? { label: [data.source.publisher, data.source.dataset].filter(Boolean).join(", "), href: data.source.file ?? undefined }
    : { label: "ONS, Household Costs Indices" };
  const csv = () =>
    buildChartCsv({
      title: card.title,
      units: "Per cent, change on a year earlier",
      columns: [
        { key: "name", label: "Household group" },
        { key: "value", label: `12-month rate, ${period}`, decimals: 1 },
      ],
      rows,
    });
  return (
    <ChartCard
      id={card.id}
      title={card.title}
      subtitle={card.subtitle}
      summary={hciHeadline(data.groups, period, fmt)}
      viewToggle={<ViewToggle value={view} onChange={setView} name={card.title} />}
      download={{ filename: card.id, csv, legendItems: [{ label: `12-month rate, ${period}`, color: SERIES_COLOURS[0] }] }}
      foot={
        <CardFoot
          text={`Data through ${period}`}
          stale={HCI_SOURCES.map((id) => ({ series: { id, label: manifest?.sources?.[id]?.label ?? id }, source: staleSource(id, manifest) })).filter((x) => x.source)}
        />
      }
      info={{ shows: card.line, caveats: [card.subtitle].filter(Boolean), sources: [source] }}
    >
      {view === "table" ? (
        <div className="chart-plot ls-table-wrapper">
          <table className="ls-table">
            <thead>
              <tr>
                <th scope="col">Household group</th>
                <th scope="col">{period}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.group}>
                  <th scope="row">{r.name}</th>
                  <td>{fmt(r.value)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <ChartRows height={rows.length * 22 + 48} legendItems={[{ label: `12-month rate, ${period}`, color: SERIES_COLOURS[0] }]}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={rows} layout="vertical" margin={{ top: UNIT_LABEL_TOP_MARGIN, right: 16, left: 0, bottom: 0 }} barCategoryGap={3}>
              <CartesianGrid {...GRID_PROPS} horizontal={false} vertical />
              <XAxis type="number" domain={axis.domain} ticks={axis.ticks} tickFormatter={(v) => `${v}%`} tick={TICK_STYLE} axisLine={AXIS_LINE} tickLine={false} />
              <YAxis type="category" dataKey="short" tick={<GroupTick />} axisLine={false} tickLine={false} width={narrow ? 112 : 128} interval={0} />
              <Tooltip
                {...TOOLTIP_PROPS}
                content={({ active, payload }) =>
                  active && payload?.length ? (
                    <div className="chart-tooltip">
                      <p className="chart-tooltip-label">{payload[0].payload.name}</p>
                      <div className="chart-tooltip-row">
                        <span className="chart-tooltip-swatch" style={{ background: SERIES_COLOURS[0] }} />
                        <span>
                          {period}: {fmt(payload[0].payload.value)}
                        </span>
                      </div>
                    </div>
                  ) : null
                }
              />
              <Bar dataKey="value" name="12-month rate" fill={SERIES_COLOURS[0]} isAnimationActive={false} maxBarSize={14} />
              <Customized component={<ChartUnitLabel text="Per cent" horizontal />} />
            </BarChart>
          </ResponsiveContainer>
        </ChartRows>
      )}
    </ChartCard>
  );
}
