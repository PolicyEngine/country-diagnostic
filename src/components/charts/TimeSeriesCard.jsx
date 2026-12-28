import { useState } from "react";
import ChartCard from "../ChartCard";
import { ChartRows, HistoryChart, lineAxis, lineLegendItems } from "./HistoryChart";
import SeriesToggle from "../SeriesToggle";
import ViewToggle from "../ViewToggle";
import { buildChartCsv } from "../../utils/chartCsv";
import { SERIES_COLOURS, SERIES_DASHES, useNarrowViewport } from "../../utils/chartTheme";

/**
 * A multi-line time-series chart card: the card (ChartCard: title, one-sentence
 * headline, Download, "About this chart"), a chart/table switch in its
 * header, the lines drawn on one axis fitted to their values, and one
 * legend box of chips under the plot, each showing or hiding its line
 * (SeriesToggle; hovering a chip brings its line forward). The table view
 * lists the shown lines by period. The CSV holds exactly the lines shown,
 * over the rows shown.
 *
 * @param {Object} props
 * @param {string} props.id - The card's element id and download file name
 * @param {string} props.title
 * @param {string} [props.icon] - A TitleIcon name
 * @param {string} [props.summary] - The headline sentence
 * @param {string} [props.period] - The years covered, for the downloads' title
 * @param {Array<Object>} props.rows - One object per period, keyed by `xKey` and each series' key
 * @param {Array<{key: string, label: string, title?: string, colour?: string, dash?: string, short?: string}>} props.series
 *   (`label` the short name on the chip; `title` the full name, in the
 *   chip's tooltip, the chart's tooltip, the table and the CSV)
 * @param {string} [props.xKey] - The rows' period key (default "period")
 * @param {(x: any) => string} [props.xFormat] - A period as text
 * @param {(v: number) => string} [props.yFormat] - An axis tick
 * @param {(v: number) => string} [props.valueFormat] - A value in the tooltip and table
 * @param {string} [props.yLabel] - The axis unit, above the plot
 * @param {string} [props.units] - The units line in the CSV
 * @param {React.ReactNode} [props.source] - The source, shown in "About this chart"
 * @param {string} [props.sourceText] - The source in plain words, for the downloads
 * @param {import("../InfoSections").ChartInfo} [props.info] - "About this chart"
 * @param {React.ReactNode} [props.controls] - The card's controls pill (ControlBar)
 * @param {{text: string, stale?: Array, series?: string[]}} [props.dates] - The card's
 *   dates (ChartCard): one short foot line, the rest in About this chart
 * @param {string} [props.licence] - The data's licence code, for the CSV ("OGL-UK-3.0")
 * @param {boolean} [props.monthAxis] - Monthly or quarterly rows: two-level month ticks where they fit
 * @param {boolean} [props.zeroAxis] - Keep 0 on the y axis (a measure that needs it)
 */
export default function TimeSeriesCard({
  id,
  title,
  icon,
  summary,
  period,
  rows,
  series,
  xKey = "period",
  // The CSV's heading for the periods
  periodLabel = "Period",
  xFormat = String,
  yFormat = (v) => String(v),
  valueFormat = yFormat,
  yLabel,
  units = "",
  source,
  sourceText = "",
  info,
  controls = null,
  subtitle,
  foot = null,
  dates = null,
  licence = null,
  monthAxis = false,
  zeroAxis = false,
  // Passed to HistoryChart: label only these x values, with this format
  xTickValues = null,
  xTickFormat,
  // [from, to] x values to shade (the baseline years) and its label
  highlight = null,
  highlightLabel = null,
  // [{ y, label }]: a target or other reference line
  referenceLines = [],
  // Number of decimals in the CSV
  csvDecimals = 4,
  // Lines under the CSV's rows (why a period has no value)
  csvNotes = [],
  // Lines of different units in stacked panels on one time axis:
  // [{ keys, label, yFormat, valueFormat }], each with its own labelled y axis
  panels = null,
}) {
  const narrow = useNarrowViewport();
  const [view, setView] = useState("chart");
  const [shown, setShown] = useState(() => series.map((s) => s.key));
  const [hovered, setHovered] = useState(null);
  const styled = series.map((s, i) => ({
    ...s,
    colour: s.colour ?? SERIES_COLOURS[i % SERIES_COLOURS.length],
    dash: s.dash ?? (s.colour ? undefined : SERIES_DASHES[i % SERIES_DASHES.length]),
  }));
  const visible = styled.filter((s) => shown.includes(s.key));
  // The full name in the chart's tooltip and the table; the short one on the chip
  const lines = visible.map((s) => ({ key: s.key, name: s.title ?? s.label, colour: s.colour, dash: s.dash, connect: s.connect }));
  // Each line's values in its own unit (a panel's), else the card's
  const formatOf = (key) => panels?.find((p) => p.keys.includes(key))?.valueFormat ?? valueFormat;
  const csv = () =>
    buildChartCsv({
      title,
      units,
      source: sourceText || undefined,
      licence,
      columns: [{ key: xKey, label: periodLabel }, ...visible.map((s) => ({ key: s.key, label: s.title ?? s.label, decimals: csvDecimals }))],
      rows,
      notes: csvNotes,
    });
  const chips =
    styled.length > 1 ? (
      <SeriesToggle
        series={styled.map((s) => ({ key: s.key, label: s.label, title: s.title, short: s.short, colour: s.colour, dash: s.dash }))}
        shown={shown}
        onChange={setShown}
        onHover={setHovered}
        label="Lines"
        narrow={narrow}
      />
    ) : null;
  const common = {
    id,
    title,
    subtitle,
    foot,
    dates,
    icon,
    period,
    summary,
    source,
    sourceText,
    info: info && { ...info, sources: info.sources ?? (source ? [{ label: source }] : []) },
    controls,
    viewToggle: <ViewToggle value={view} onChange={setView} name={title} />,
  };

  if (view === "table") {
    return (
      <ChartCard {...common} download={{ filename: id, csv }}>
        <div className="chart-plot ls-table-wrapper">
          <table className="ls-table">
            <thead>
              <tr>
                <th>Period</th>
                {lines.map((l) => (
                  <th key={l.key}>{l.name}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row[xKey]}>
                  <td>{xFormat(row[xKey])}</td>
                  {lines.map((l) => (
                    <td key={l.key}>{row[l.key] == null ? "–" : formatOf(l.key)(row[l.key])}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {chips && <div className="chart-legend">{chips}</div>}
      </ChartCard>
    );
  }

  const legendAll = lineLegendItems(visible.map((s) => ({ key: s.key, name: s.label, colour: s.colour, dash: s.dash })));
  if (panels) {
    const heights = panels.map((_, i) => (narrow ? 150 : 180) + (i === panels.length - 1 ? 30 : 0));
    return (
      // html: every panel is in the image, not the first chart alone
      <ChartCard {...common} download={{ filename: id, legendItems: legendAll, csv, html: true }}>
        <ChartRows height={heights.reduce((a, b) => a + b, 0)} legend={false} keyContent={chips}>
          <div className="ls-panels">
            {panels.map((p, i) => {
              const own = lines.filter((l) => p.keys.includes(l.key));
              const axis = lineAxis(rows.flatMap((r) => own.map((l) => r[l.key])).filter((v) => v != null), { zero: p.zero });
              return (
                <HistoryChart
                  key={p.keys.join("-")}
                  data={rows}
                  series={own.length ? own : [{ ...lines[0], hidden: true }]}
                  xKey={xKey}
                  xFormat={xFormat}
                  yFormat={p.yFormat ?? yFormat}
                  tooltipFormat={p.valueFormat ?? valueFormat}
                  yLabel={p.label}
                  yDomain={axis.domain}
                  yTicks={axis.ticks}
                  legend={false}
                  focusKey={hovered}
                  monthAxis={monthAxis}
                  highlight={highlight}
                  highlightLabel={i === 0 ? highlightLabel : null}
                  referenceLines={i === 0 ? referenceLines : []}
                  panelHeight={heights[i]}
                  hideXAxis={i < panels.length - 1}
                />
              );
            })}
          </div>
        </ChartRows>
      </ChartCard>
    );
  }
  const values = [...rows.flatMap((r) => lines.map((l) => r[l.key])), ...referenceLines.map((l) => l.y)].filter((v) => v != null);
  const axis = lineAxis(values, { zero: zeroAxis });
  const legendItems = lineLegendItems(visible.map((s) => ({ key: s.key, name: s.label, colour: s.colour, dash: s.dash })));
  return (
    <ChartCard {...common} download={{ filename: id, legendItems, csv }}>
      <HistoryChart
        data={rows}
        series={lines}
        xKey={xKey}
        xFormat={xFormat}
        yFormat={yFormat}
        tooltipFormat={valueFormat}
        yLabel={yLabel}
        yDomain={axis.domain}
        yTicks={axis.ticks}
        legend={false}
        focusKey={hovered}
        keyContent={chips}
        xTickValues={xTickValues}
        xTickFormat={xTickFormat ?? xFormat}
        monthAxis={monthAxis}
        highlight={highlight}
        highlightLabel={highlightLabel}
        referenceLines={referenceLines}
      />
    </ChartCard>
  );
}
