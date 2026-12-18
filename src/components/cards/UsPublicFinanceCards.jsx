import { useMemo, useState } from "react";
import ChartCard from "../ChartCard";
import ViewToggle from "../ViewToggle";
import LegendBox from "../legend/LegendBox";
import { HistoryChart, lineLegendItems } from "../charts/HistoryChart";
import CardState from "./CardState";
import { sourceEntry } from "./SeriesCard";
import YearShare from "./finance/YearShare";
import { yearShares } from "./finance/financeData";
import { OutturnTable } from "./finance/FinanceVisuals";
import useDataFile from "../../hooks/useDataFile";
import { useManifest } from "../../hooks/useManifest";
import { FILES, PARSE } from "../../utils/dataContract";
import { buildChartCsv } from "../../utils/chartCsv";
import { CHART_COLOURS, fittedAxis } from "../../utils/chartTheme";
import { formatPeriod, observationLabel, periodKind, periodOrdinal } from "../../utils/periods";
import { formatValue, isFlat } from "../../utils/values";
import { dataThroughText, staleList, staleSource } from "../../utils/headline";
import { useCountry } from "../../utils/country";
import "./cards.css";

/**
 * The US Public finances cards (PLAN-US.md section 4): the deficit so far
 * this fiscal year against the same months of the last, the year so far
 * against CBO's projection for the whole year, and the latest outturns
 * against CBO's projections. US federal fiscal years run from October to
 * September and are named by the year they end in (FY2027 starts on
 * 1 October 2026).
 */

const US_FY_MONTHS = ["Oct", "Nov", "Dec", "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep"];

export const usd = (v) => formatValue(v, "usd_bn");

/** The US fiscal year a month falls in: October 2026 is in FY2027. */
export const usFiscalYearOf = (period) => {
  const [y, m] = String(period).split("-").map(Number);
  return m >= 10 ? y + 1 : y;
};

/** Months of the fiscal year to a month ("2026-11" is the 2nd: October is the 1st). */
export const usMonthsInto = (period) => {
  const m = /^\d{4}-(\d{2})$/.exec(String(period ?? ""));
  return m ? ((Number(m[1]) + 2) % 12) + 1 : null;
};

/**
 * Fiscal-year-to-date sums of a monthly series, one row per month of the
 * fiscal year (October first) with a column per fiscal year (by the year
 * it ends in): { month: "Oct", index: 0, "2026": 284.3, "2027": 404.1 }.
 */
export function usFiscalYearToDate(observations = []) {
  const totals = {};
  const rows = US_FY_MONTHS.map((month, index) => ({ index, month }));
  const years = new Set();
  const sorted = [...observations].filter((o) => o.value != null && periodKind(o.period) === "month");
  sorted.sort((a, b) => periodOrdinal(a.period) - periodOrdinal(b.period));
  for (const o of sorted) {
    const year = usFiscalYearOf(o.period);
    const index = usMonthsInto(o.period) - 1;
    totals[year] = (totals[year] ?? 0) + o.value;
    rows[index][year] = totals[year];
    years.add(year);
  }
  // A fiscal year the series starts part-way through has no true year to date
  const first = sorted[0];
  if (first && usMonthsInto(first.period) !== 1) years.delete(usFiscalYearOf(first.period));
  return { rows, years: [...years].sort((a, b) => a - b) };
}

/**
 * "The deficit from October to November 2026 was $586.6bn, $X more than a
 * year earlier." Within 1% reads "about the same as a year earlier".
 */
export function usDeficitHeadline(rows, years, lastMonthLabel) {
  if (!years.length) return null;
  const year = years.at(-1);
  const filled = rows.filter((r) => r[year] != null);
  if (!filled.length) return null;
  const now = filled.at(-1)[year];
  const before = filled.at(-1)[year - 1];
  const first = `The deficit from October to ${lastMonthLabel} was ${usd(now)}`;
  if (before == null) return `${first}.`;
  if (isFlat(before, now, "usd_bn", { level: before })) return `${first}, about the same as a year earlier.`;
  return `${first}, ${usd(Math.abs(now - before))} ${now > before ? "more" : "less"} than a year earlier.`;
}

const TREASURY_NOTE = "Monthly Treasury Statement figures are first published about the eighth business day of the next month; Treasury revises them in later statements.";

/** The federal deficit so far this fiscal year against the same months of the last. */
export function DeficitYearToDate({ card }) {
  const file = useDataFile(FILES.series(card.series), PARSE.series);
  const manifest = useManifest();
  const [view, setView] = useState("chart");
  const series = file.rows;
  const { rows, years } = useMemo(() => usFiscalYearToDate(series?.observations ?? []), [series]);
  if (file.status !== "ready" || !series || !years.length) {
    return <CardState title={card.title} icon={card.icon} status={file.status === "ready" ? "missing" : file.status} line={card.line} />;
  }
  const shownYears = years.slice(-2);
  const last = series.observations.filter((o) => o.value != null).at(-1);
  const lines = shownYears.map((y, i) => ({
    key: String(y),
    name: `FY${y}`,
    colour: i === shownYears.length - 1 ? CHART_COLOURS.after : CHART_COLOURS.before,
    dash: i === shownYears.length - 1 ? undefined : "6 4",
  }));
  const data = rows.map((r) => ({ month: r.month, ...Object.fromEntries(shownYears.map((y) => [String(y), r[y] ?? null])) }));
  const axis = fittedAxis(data.flatMap((r) => shownYears.map((y) => r[String(y)])));
  const csv = () =>
    buildChartCsv({
      title: card.title,
      units: "$ billion, cumulative from October",
      licence: series.source?.licence ?? null,
      columns: [{ key: "month", label: "Month" }, ...lines.map((l) => ({ key: l.key, label: l.name, decimals: 1 }))],
      rows: data,
    });
  return (
    <ChartCard
      id={card.id}
      title={card.title}
      icon={card.icon}
      summary={usDeficitHeadline(rows, years, formatPeriod(last.period))}
      viewToggle={<ViewToggle value={view} onChange={setView} name={card.title} />}
      download={{ filename: card.id, csv, legendItems: lineLegendItems(lines) }}
      dates={{ text: dataThroughText([series]), stale: staleList([series], manifest), series: [series.id ?? card.series] }}
      info={{
        shows: "The federal deficit added up month by month from October, the start of the fiscal year, this fiscal year and last.",
        read: ["The solid line is this fiscal year; the dashed line the same months of last year. A line that falls is a month with a surplus."],
        how: ["Each month's deficit (outlays minus receipts) from the Monthly Treasury Statement, added up from October. Not seasonally adjusted: a month's deficit moves with when payments fall due, so compare the same months."],
        caveats: [TREASURY_NOTE, "Fiscal years run from October to September and are named by the year they end in: FY2027 runs from October 2026 to September 2027."],
        sources: [sourceEntry(series)],
      }}
    >
      {view === "table" ? (
        <div className="chart-plot ls-table-wrapper">
          <table className="data-table">
            <thead>
              <tr>
                <th scope="col">Month</th>
                {lines.map((l) => (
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
                  {lines.map((l) => (
                    <td key={l.key}>{r[l.key] == null ? "—" : usd(r[l.key])}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <>
          <HistoryChart data={data} series={lines} xKey="month" xFormat={String} yFormat={(v) => `$${v.toLocaleString("en-US")}bn`} tooltipFormat={usd} yDomain={axis.domain} yTicks={axis.ticks} legend={false} />
          <LegendBox items={lines.map((l) => ({ key: l.key, label: l.name, colour: l.colour, kind: l.dash ? "dash" : "line", dash: l.dash }))} label={`${card.title} legend`} />
        </>
      )}
    </ChartCard>
  );
}

/**
 * The deficit so far this fiscal year beside CBO's latest projection for
 * the whole year (vintages/deficit.json, its latest baseline), as a share of
 * it month by month, with last year as a share of its own final deficit
 * (YearShare, as the UK's borrowing card).
 */
export function DeficitAgainstCbo({ card }) {
  const file = useDataFile(FILES.series(card.series), PARSE.series);
  const manifest = useManifest();
  const [view, setView] = useState("chart");
  const projections = useDataFile(FILES.vintages(card.variable), PARSE.vintages);
  const series = file.rows;
  const fytd = useMemo(() => (series ? usFiscalYearToDate(series.observations) : null), [series]);
  if (!series || !fytd?.years.length || projections.status === "loading") {
    const statuses = [file.status, projections.status];
    const status = statuses.includes("loading") ? "loading" : statuses.includes("error") ? "error" : "missing";
    return <CardState title={card.title} icon={card.icon} status={status} line={card.line} />;
  }
  const { rows, years } = fytd;
  const year = years.at(-1);
  const filled = rows.filter((r) => r[year] != null);
  const latest = projections.rows?.vintages?.at(-1) ?? null;
  const last = series.observations.filter((o) => o.value != null).at(-1);
  const full = latest?.values?.find((v) => String(v.period) === String(year))?.value ?? null;
  const ytd = filled.at(-1)?.[year] ?? null;
  const months = filled.length;
  const fy = `FY${year}`;
  const before = years.length > 1 ? year - 1 : null;
  const pastTotal = before != null ? rows[11]?.[before] : null;
  const pastSoFar = before != null ? rows[months - 1]?.[before] : null;
  const past = pastTotal != null && pastSoFar != null && pastTotal > 0 ? { year: `FY${before}`, share: (pastSoFar / pastTotal) * 100, total: pastTotal } : null;
  const to = formatPeriod(last.period);
  const summary = `${usd(ytd)} deficit in the first ${months} ${months === 1 ? "month" : "months"} of ${fy}${full != null ? `, against a CBO projection of ${usd(full)} for the year` : ""}.`;
  const data = yearShares(rows, { year, full, pastTotal: pastTotal ?? 0 });
  const csv = () =>
    buildChartCsv({
      title: card.title,
      units: "Percent of the year's total, running total from October",
      columns: [
        { key: "month", label: "To the end of" },
        { key: "now", label: `${fy}, % of CBO's projection of ${usd(full)}${latest ? ` (${latest.label})` : ""}`, decimals: 1 },
        ...(past ? [{ key: "past", label: `${past.year}, % of that year's final deficit of ${usd(past.total)}`, decimals: 1 }] : []),
      ],
      rows: data,
    });
  return (
    <ChartCard
      id={card.id}
      title={card.title}
      icon={card.icon}
      summary={summary}
      viewToggle={<ViewToggle value={view} onChange={setView} name={card.title} />}
      download={{ filename: card.id, csv }}
      dates={{ text: dataThroughText([series]), stale: staleList([series], manifest), series: [series.id ?? card.series] }}
      info={{
        shows: `The federal deficit from October to ${to} against CBO's projection for the whole of ${fy}.`,
        read: [
          "The solid line is this fiscal year's deficit so far as a share of CBO's projection for the whole year; the diamond is that projection, 100%.",
          past ? `The dashed line is the share of ${past.year}'s final deficit run up by the end of each month.` : null,
          "A line that falls is a month with a surplus, as April usually is.",
        ],
        caveats: [
          "The deficit builds unevenly through the year (large October and December payments, April tax receipts), so the months so far are not a fixed share of the full year.",
          "CBO's projection leaves out Fannie Mae and Freddie Mac, as its eval-projections files do; Treasury's monthly figures count them only through their payments to and from the Treasury.",
          TREASURY_NOTE,
        ],
        sources: [
          sourceEntry(series),
          { label: `Congressional Budget Office, ${latest?.label ?? "latest"} baseline (US-CBO/eval-projections)`, href: "https://github.com/US-CBO/eval-projections" },
        ],
      }}
    >
      <YearShare data={data} ytd={ytd} full={full} months={months} year={fy} past={past} fmt={usd} noun="deficit" who="CBO" forecastWord="projection" view={view} title={card.title} monthNames={US_FY_MONTHS} />
    </ChartCard>
  );
}

/**
 * The latest outturn against CBO's projection for the same calendar year,
 * for each dial CBO projects (dials.json references of kind
 * "cbo_projection", the first per dial: its projection of the measure
 * itself, not potential output or the noncyclical rate).
 */
export function UsForecastComparisonTable({ card }) {
  const file = useDataFile(FILES.dials, PARSE.dials);
  const manifest = useManifest();
  const { dials: specs } = useCountry();
  const dials = file.rows;
  const rows = specs
    .map((spec) => {
      const dial = dials?.[spec.key] ?? dials?.[spec.series];
      const forecast = dial?.references?.find((r) => r.kind === "cbo_projection" && r.value != null);
      if (!dial || dial.value == null || !forecast) return null;
      return {
        key: spec.key,
        series: spec.series,
        raw: dial.period ?? null,
        title: spec.measure ?? spec.title,
        measure: dial.label ?? spec.subtitle,
        period: observationLabel({ period: dial.period, label: dial.period_label, name: dial.period_name }),
        outturn: dial.value,
        forecast: forecast.value,
        forecastLabel: forecast.label ?? "CBO projection",
        unit: dial.unit ?? "percent",
      };
    })
    .filter(Boolean);
  if (!rows.length) return <CardState title={card.title} icon={card.icon} status={file.status === "ready" ? "missing" : file.status} line={card.line} />;
  const ends = rows.filter((r) => r.raw).sort((a, b) => periodOrdinal(a.raw) - periodOrdinal(b.raw));
  const through = ends.length ? (ends[0].period === ends.at(-1).period ? `Data through ${ends.at(-1).period}` : `Data through ${ends.at(-1).period}; ${ends[0].title} ${ends[0].period}`) : null;
  const stale = rows.map((r) => ({ series: { id: r.key, label: r.title }, source: staleSource(r.series, manifest) })).filter((x) => x.source);
  const apart = rows.filter((r) => Math.abs(Math.round((r.outturn - r.forecast) * 10) / 10) >= 0.2);
  const word = (r) => ({ prices: "inflation", jobs: "unemployment", growth: "growth" })[r.key] ?? r.title.toLowerCase();
  const summary = apart.length
    ? `${apart.map((r, i) => `${i === 0 ? word(r).charAt(0).toUpperCase() + word(r).slice(1) : word(r)}${i === 0 ? " is" : ""} ${r.outturn > r.forecast ? "higher" : "lower"}`).join(apart.length > 2 ? ", " : " and ")} than CBO projected for this year.`
    : "The latest figures are close to CBO's projections for this year.";
  const csv = () =>
    buildChartCsv({
      title: card.title,
      units: "Each measure's own unit; difference in percentage points",
      columns: [
        { key: "measure", label: "Measure" },
        { key: "period", label: "Period" },
        { key: "outturn", label: "Latest", decimals: 2 },
        { key: "forecast", label: "CBO projection", decimals: 2 },
        { key: "forecastLabel", label: "Projection" },
        { key: "difference", label: "Difference", decimals: 2 },
      ],
      rows: rows.map((r) => ({ ...r, difference: r.outturn - r.forecast })),
    });
  return (
    <ChartCard
      id={card.id}
      title={card.title}
      icon={card.icon}
      summary={summary}
      download={{ filename: card.id, csv }}
      dates={{ text: through, stale, series: rows.map((r) => r.series).filter(Boolean) }}
      info={{
        shows: "Each latest figure against CBO's projection for this calendar year, from its latest baseline.",
        read: [
          "Gap: the latest figure minus the projection, in percentage points. The hollow dot is the projection, the filled dot the latest figure.",
          "Higher or lower than projected is not good or bad in itself.",
        ],
        how: [
          "The sentence names a measure when it is 0.2 points or more from the projection.",
          "CBO projects calendar-year averages (and growth of the annual average), while the latest figures are for one month or quarter, so the gap shows where the year is heading, not a final error.",
        ],
        caveats: ["Latest figures are often revised. Real hourly earnings are not in the table: CBO does not project them."],
        sources: [{ label: "Congressional Budget Office, economic projections (US-CBO/cbo-data)", href: "https://github.com/US-CBO/cbo-data" }],
      }}
    >
      <OutturnTable rows={rows} who="CBO" />
    </ChartCard>
  );
}
