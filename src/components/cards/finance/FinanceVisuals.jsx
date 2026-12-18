import InfoTip from "../../InfoTip";
import { formatValue } from "../../../utils/values";
import { formatPts, measureNames } from "./financeData";

/**
 * The OBR's forecast against the latest outturn on a shared scale of the
 * gap: the forecast a hollow grey dot at the centre, the outturn a filled
 * dot that far to the left or right. Neutral colours: higher or lower is
 * not good or bad.
 */
function GapDots({ diff, extent }) {
  const at = (v) => 50 + (Math.max(-extent, Math.min(extent, v)) / extent) * 46;
  const x = at(diff);
  return (
    <span className="gap-dots" aria-hidden="true">
      <span className="gap-dots-axis" />
      <span className="gap-dots-stem" style={{ left: `${Math.min(50, x)}%`, width: `${Math.abs(x - 50)}%` }} />
      <span className="gap-dots-obr" style={{ left: "50%" }} />
      <span className="gap-dots-latest" style={{ left: `${x}%` }} />
    </span>
  );
}

/**
 * The outturn table: a short name per measure (its full definition behind
 * an info icon), its period in small muted text, the latest figure and the
 * OBR's forecast, and the gap as dots and a signed chip.
 */
export function OutturnTable({ rows, who = "OBR" }) {
  const extent = Math.max(0.5, ...rows.map((r) => Math.abs(r.outturn - r.forecast) * 1.15));
  return (
    <div className="chart-plot ls-table-wrapper">
      <table className="data-table outturn-table">
        <thead>
          <tr>
            <th scope="col">Measure</th>
            <th scope="col">Latest</th>
            <th scope="col">{who}</th>
            <th scope="col" className="outturn-gap-head">
              Gap
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const { short } = measureNames(r);
            const diff = r.outturn - r.forecast;
            return (
              <tr key={r.key}>
                <th scope="row">
                  <span className="row-name">
                    <span className="row-name-text">{short}</span>
                    <InfoTip
                      label={short}
                      content={[
                        ["Measure", r.measure],
                        ["Period", r.period],
                        ["Forecast", r.forecastLabel ?? r.forecastSource ?? null],
                      ]}
                    />
                  </span>
                  <span className="outturn-period">{r.period}</span>
                </th>
                <td>{formatValue(r.outturn, r.unit)}</td>
                <td>{formatValue(r.forecast, r.unit)}</td>
                <td className="outturn-gap">
                  <GapDots diff={diff} extent={extent} />
                  <span className="gap-chip">{r.unit === "percent" ? formatPts(diff) : formatValue(diff, r.unit, { plus: true })}</span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
