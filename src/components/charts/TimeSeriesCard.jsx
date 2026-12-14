import { useState } from "react";
import ChartCard from "../ChartCard";
import { HistoryChart, lineLegendItems } from "./HistoryChart";
import SeriesToggle from "../SeriesToggle";
import ViewToggle from "../ViewToggle";
import { buildChartCsv } from "../../utils/chartCsv";
import { SERIES_COLOURS, fittedAxis, useNarrowViewport } from "../../utils/chartTheme";

/**
 * A multi-line time-series chart card: the card (ChartCard: title, one-sentence
 * headline, Download, "About this chart"), a chart/table switch in its
 * header, the lines drawn on one axis, and one chip per line under the plot
 * that shows or hides it (SeriesToggle; hovering a chip brings its line
 * forward). The table view lists the shown lines by period. The CSV holds
 * every line, shown or not.
 *
 * @param {Object} props
 * @param {string} props.id - The card's element id and download file name
 * @param {string} props.title
 * @param {string} [props.icon] - A TitleIcon name
 * @param {string} [props.summary] - The headline sentence
 * @param {string} [props.period] - The years covered, for the downloads' title
 * @param {Array<Object>} props.rows - One object per period, keyed by `xKey` and each series' key
 * @param {Array<{key: string, label: string, colour?: string, dash?: string, short?: string}>} props.series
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
  // Passed to HistoryChart: label only these x values, with this format
  xTickValues = null,
  xTickFormat,
  dots = true,
  // [from, to] x values to shade (the baseline years) and its label
  highlight = null,
  highlightLabel = null,
  // [{ y, label }]: a target or other reference line
  referenceLines = [],
  // Number of decimals in the CSV
  csvDecimals = 4,
}) {
  const narrow = useNarrowViewport();
  const [view, setView] = useState("chart");
  const [shown, setShown] = useState(() => series.map((s) => s.key));
  const [hovered, setHovered] = useState(null);
  const styled = series.map((s, i) => ({ ...s, colour: s.colour ?? SERIES_COLOURS[i % SERIES_COLOURS.length] }));
  const lines = styled
    .filter((s) => shown.includes(s.key))
    .map((s) => ({ key: s.key, name: s.label, colour: s.colour, dash: s.dash, connect: s.connect }));
  const csv = () =>
    buildChartCsv({
      title,
      units,
      source: sourceText,
      columns: [{ key: xKey, label: "Period" }, ...styled.map((s) => ({ key: s.key, label: s.label, decimals: csvDecimals }))],
      rows,
      notes: [],
    });
  const chips =
    styled.length > 1 ? (
      <SeriesToggle
        series={styled.map((s) => ({ key: s.key, label: s.label, short: s.short, colour: s.colour, dash: s.dash }))}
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
                    <td key={l.key}>{row[l.key] == null ? "–" : valueFormat(row[l.key])}</td>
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

  const values = [...rows.flatMap((r) => lines.map((l) => r[l.key])), ...referenceLines.map((l) => l.y)].filter((v) => v != null);
  const axis = fittedAxis(values);
  return (
    <ChartCard {...common} download={{ filename: id, legendItems: lineLegendItems(lines), csv }}>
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
        dots={dots}
        highlight={highlight}
        highlightLabel={highlightLabel}
        referenceLines={referenceLines}
      />
    </ChartCard>
  );
}
