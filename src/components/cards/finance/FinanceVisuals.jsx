import InfoTip from "../../InfoTip";
import { formatValue } from "../../../utils/values";
import { bn, formatPts, measureNames } from "./financeData";

const MONTHS = ["Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec", "Jan", "Feb", "Mar"];

/**
 * Borrowing so far against the OBR's full-year forecast as a bullet bar:
 * the track is the forecast, the bar what has been borrowed, a marker the
 * share a past year had borrowed by the same month (when the data gives
 * it); under it the year's 12 months, those published filled.
 *
 * @param {{ytd: number, full: number|null, months: number|null, year: string, past?: {year: string, share: number}|null}} props
 */
export function BorrowingBullet({ ytd, full, months, year, past = null, fmt = bn, verb = "borrowed", who = "OBR", forecastWord = "forecast", monthNames = MONTHS }) {
  const scale = Math.max(full ?? 0, ytd) || 1;
  const fill = (ytd / scale) * 100;
  const pastAt = past && full != null ? Math.min(100, past.share) : null;
  return (
    <div className="bullet">
      <div className="bullet-head">
        <span className="bullet-value">{fmt(ytd)} {verb}</span>
        {full != null && <span className="bullet-target-text">{who} {forecastWord} {fmt(full)}</span>}
      </div>
      <div
        className="bullet-track"
        role="img"
        aria-label={`${fmt(ytd)} ${verb} so far${full != null ? `, ${Math.round((ytd / full) * 100)}% of the ${who}'s full-year ${forecastWord} of ${fmt(full)}` : ""}${pastAt != null ? `; by the same month, ${past.year} had ${verb} ${Math.round(past.share)}% of its year's total` : ""}.`}
      >
        <span className="bullet-fill" style={{ width: `${Math.min(100, fill)}%` }} />
        {full != null && <span className="bullet-target" style={{ left: `${Math.min(100, (full / scale) * 100)}%` }} />}
        {pastAt != null && <span className="bullet-past" style={{ left: `${pastAt}%` }} />}
      </div>
      {pastAt != null && (
        <div className="bullet-past-label" aria-hidden="true">
          <span style={{ left: `${pastAt}%` }} data-align={pastAt > 65 ? "end" : pastAt < 35 ? "start" : undefined}>
            {past.year} by now: {Math.round(past.share)}%
          </span>
        </div>
      )}
      {months != null && (
        <div className="bullet-months">
          <ol className="bullet-month-track" aria-label={`${months} of 12 months of ${year}`}>
            {monthNames.map((m, i) => (
              <li key={m} className={i < months ? "is-done" : undefined} title={m}>
                <span className="bullet-month-label"><span className="bullet-month-full">{m}</span><span className="bullet-month-initial">{m[0]}</span></span>
              </li>
            ))}
          </ol>
          <span className="bullet-months-text">
            {months} of 12 months
          </span>
        </div>
      )}
    </div>
  );
}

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
