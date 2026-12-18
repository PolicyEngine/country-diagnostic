import Figures from "../Figures";
import LegendBox from "../../legend/LegendBox";
import { HistoryChart } from "../../charts/HistoryChart";
import { CHART_COLOURS, fittedAxis } from "../../../utils/chartTheme";
import { bn, UK_FY_MONTHS } from "./financeData";

const pct = (v) => `${Math.round(v)}%`;
const pct1 = (v) => `${v.toFixed(1)}%`;

/**
 * Borrowing (or the deficit) so far as a share of the full-year forecast:
 * three figures (so far, its share of the forecast, the same share at this
 * point last year), then both years month by month as a share of the year's
 * total. The forecast is one annual figure, so it is a marker at the last
 * month: no monthly path is drawn to it.
 *
 * @param {{data: ReturnType<import("./financeData").yearShares>, ytd: number, full: number|null, months: number, year: string, past: {year: string, total: number, share: number}|null, fmt?: Function, noun?: string, who?: string, forecastWord?: string, view?: string, title: string}} props
 */
export default function YearShare({ data, ytd, full, months, year, past = null, fmt = bn, noun = "borrowing", who = "OBR", forecastWord = "forecast", view = "chart", title, monthNames = UK_FY_MONTHS }) {
  const share = full ? (ytd / full) * 100 : null;
  // "the OBR's forecast", "CBO's projection"
  const whose = who === "OBR" ? "the OBR's" : `${who}'s`;
  const Noun = noun[0].toUpperCase() + noun.slice(1);
  const lines = [
    past && { key: "past", name: `${past.year}, % of that year's final ${noun}`, colour: CHART_COLOURS.before, dash: "6 4", width: 2 },
    share != null && { key: "now", name: `${year}, % of ${whose} ${forecastWord}`, colour: CHART_COLOURS.after },
  ].filter(Boolean);
  const values = data.flatMap((r) => [r.now, r.past]).filter((v) => v != null);
  const axis = fittedAxis([0, 100, ...values]);
  const lastMonth = data.at(-1)?.month;
  const nowMonth = data[months - 1]?.month;
  return (
    <>
      <Figures
        label={title}
        items={[
          { key: "ytd", icon: "banknote", label: `${Noun} so far in ${year}`, value: fmt(ytd), note: `${months} of 12 months, ${monthNames[0]}${months > 1 ? ` to ${monthNames[months - 1]}` : ""}` },
          share != null && { key: "share", icon: "percent", label: `Share of ${whose} ${forecastWord}`, value: pct(share), note: `of ${fmt(full)} for all of ${year}` },
          past && { key: "past", icon: "history", label: "Same point last year", value: pct(past.share), note: `of ${past.year}'s final ${noun}, ${fmt(past.total)}` },
        ]}
      />
      {lines.length > 0 && view === "table" && (
        <div className="chart-plot ls-table-wrapper">
          <table className="data-table">
            <thead>
              <tr>
                <th scope="col">To the end of</th>
                {[...lines].reverse().map((l) => (
                  <th key={l.key} scope="col">
                    {l.name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.map((r) => (
                <tr key={r.month}>
                  <th scope="row">{r.month}</th>
                  {[...lines].reverse().map((l) => (
                    <td key={l.key}>{r[l.key] == null ? "—" : pct1(r[l.key])}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {lines.length > 0 && view !== "table" && (
        <>
          <HistoryChart
            data={data}
            series={lines}
            xKey="month"
            xFormat={String}
            yFormat={(v) => `${v}%`}
            tooltipFormat={pct1}
            yDomain={axis.domain}
            yTicks={axis.ticks}
            legend={false}
            forecastRegion={months < 12 ? { from: nowMonth, to: lastMonth, label: "Still to come", position: "insideBottomRight" } : null}
            marks={[
              share != null && { key: "now", x: nowMonth, y: share, label: pct(share), colour: CHART_COLOURS.after, text: CHART_COLOURS.brandText, place: past && past.share > share ? "bottom" : "top" },
              full != null && { key: "full", x: lastMonth, y: 100, label: `${who} ${forecastWord}, ${fmt(full)}`, colour: CHART_COLOURS.ink, text: CHART_COLOURS.ink, place: "topEnd", shape: "diamond" },
            ]}
          />
          <LegendBox
            label={`${title} legend`}
            items={[...lines].reverse().map((l) => ({ key: l.key, label: l.name, colour: l.colour, kind: l.dash ? "dash" : "line", dash: l.dash }))}
          />
        </>
      )}
      <p className="year-share-note">
        {who === "OBR" ? "The OBR" : who} gives one figure for the year, not a path to it. {noun === "deficit" ? "The deficit" : Noun} builds unevenly from month to month, so the share so far does not show where the year will end.
      </p>
    </>
  );
}
