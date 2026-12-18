import ChartCard from "../ChartCard";
import { buildChartCsv } from "../../utils/chartCsv";
import "./cards.css";

/**
 * A card of headline figures in the chart card's frame (title, headline,
 * Download, "About this chart"): each figure a large value, what it is,
 * and an optional muted line. The CSV lists the figures.
 *
 * @param {Object} props
 * @param {string} props.id
 * @param {string} props.title
 * @param {string} [props.subtitle]
 * @param {string} [props.summary]
 * @param {Array<{key: string, label: string, value: string, sub?: string, raw?: number|null}>} props.items
 * @param {React.ReactNode} [props.children] - Anything under the figures
 * @param {React.ReactNode} [props.foot] - The older foot; prefer `dates`
 * @param {{text?: string|null, stale?: Array, series?: string[]}} [props.dates] - ChartCard's dates
 * @param {Object} [props.info]
 * @param {() => string} [props.csv] - The card's own CSV, in place of the figures list
 */
export default function FigureCard({ id, title, subtitle, summary, items = [], children, foot, dates, info, icon, csv: ownCsv }) {
  const csv = ownCsv ?? (() =>
    buildChartCsv({
      title,
      units: "As labelled",
      columns: [
        { key: "label", label: "Figure" },
        { key: "value", label: "Value" },
        { key: "sub", label: "Note" },
      ],
      rows: items.map((item) => ({ label: item.label, value: item.value, sub: item.sub ?? "" })),
    }));
  return (
    <ChartCard id={id} title={title} subtitle={subtitle} summary={summary} icon={icon} info={info} foot={foot} dates={dates} download={{ filename: id, csv }}>
      <div className="chart-plot figure-card-plot">
        {items.length > 0 && (
          <dl className="figure-grid" style={{ "--figure-count": Math.min(items.length, 3) }}>
            {items.map((item) => (
              <div key={item.key} className="figure-item">
                <dt>{item.label}</dt>
                <dd className="figure-value">{item.value}</dd>
                {item.sub && <dd className="figure-sub">{item.sub}</dd>}
              </div>
            ))}
          </dl>
        )}
        {children}
      </div>
    </ChartCard>
  );
}
