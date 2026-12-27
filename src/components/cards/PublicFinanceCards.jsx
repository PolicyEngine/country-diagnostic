import { useMemo, useState } from "react";
import ChartCard from "../ChartCard";
import ViewToggle from "../ViewToggle";
import LegendBox from "../legend/LegendBox";
import { HistoryChart, lineLegendItems } from "../charts/HistoryChart";
import CardState from "./CardState";
import { sourceEntry } from "./SeriesCard";
import YearShare from "./finance/YearShare";
import { OutturnTable } from "./finance/FinanceVisuals";
import { bn, forecastSentence, fytdHeadline as headline, monthsInto, outturnSentence, sameMonthShare, yearShares } from "./finance/financeData";
import useDataFile from "../../hooks/useDataFile";
import { useManifest } from "../../hooks/useManifest";
import { FILES, PARSE } from "../../utils/dataContract";
import { buildChartCsv } from "../../utils/chartCsv";
import { CHART_COLOURS, fittedAxis } from "../../utils/chartTheme";
import { financialYearToDate } from "../../utils/transforms";
import { fyLabel } from "../../utils/format";
import { formatPeriod, observationLabel, periodOrdinal } from "../../utils/periods";
import { isFlat, unitOf } from "../../utils/values";
import { dataThroughText, staleList, staleSource } from "../../utils/headline";
import { useReleases } from "../../utils/releases";
import { levelLabel } from "../../utils/displayLabels";
import { DIALS } from "../../utils/views";
import "./cards.css";

/** A £ series in £ billion: £m files are divided by 1,000. */
export function inBillions(series) {
  const factor = unitOf(series.unit) === "gbp_m" ? 1 / 1000 : 1;
  return series.observations.map((o) => ({ ...o, value: o.value == null ? null : o.value * factor }));
}

/**
 * The year-to-date comparison in words: "Borrowing from April to October
 * 2026 was £118.0bn, £9.2bn more than a year earlier." Within 1% reads
 * "about the same as a year earlier".
 */
export const fytdHeadline = (rows, years, lastMonthLabel) =>
  headline(rows, years, lastMonthLabel, (before, now) => isFlat(before, now, "gbp_bn", { level: before }));

/** The monthly borrowing these cards add up: £ million as published, where the file's label names the heat map's share of GDP. */
const monthlySource = (series) => sourceEntry({ ...series, label: levelLabel(series) });

/**
 * Where the full-year forecast is read from: the latest forecast's own
 * workbook (the borrowing vintages file names it) and its table. Not
 * obr_comparison.json's `publication`, which is the economy workbook.
 */
export function forecastSource(vintages, psnb) {
  const workbook = vintages?.source_files?.findLast((f) => /detailed forecast tables/i.test(f?.publication ?? ""))?.publication;
  if (!workbook) return null;
  const table = /^Table [\d.]*\d/.exec(psnb?.forecast_source ?? "")?.[0];
  return [workbook, table].filter(Boolean).join(", ");
}

/** The OBR's hand-entered calendar note ("No date for the next OBR forecast…"), if any. */
function useObrNote() {
  const { notes = [] } = useReleases() ?? {};
  return notes.find((n) => /OBR|Office for Budget Responsibility/i.test(`${n.publisher ?? ""} ${n.label ?? ""}`))?.note ?? null;
}

/** Public sector net borrowing so far this financial year against the same months of the last. */
export function BorrowingYearToDate({ card }) {
  const file = useDataFile(FILES.series(card.series), PARSE.series);
  const manifest = useManifest();
  const [view, setView] = useState("chart");
  const series = file.rows;
  const { rows, years } = useMemo(() => financialYearToDate(series ? inBillions(series) : []), [series]);
  if (file.status !== "ready" || !series || !years.length) {
    return <CardState title={card.title} icon={card.icon} status={file.status === "ready" ? "missing" : file.status} line={card.line} />;
  }
  const shownYears = years.slice(-2);
  const last = series.observations.filter((o) => o.value != null).at(-1);
  const lines = shownYears.map((y, i) => ({
    key: String(y),
    name: fyLabel(y),
    colour: i === shownYears.length - 1 ? CHART_COLOURS.after : CHART_COLOURS.before,
    dash: i === shownYears.length - 1 ? undefined : "6 4",
  }));
  const data = rows.map((r) => ({ month: r.month, ...Object.fromEntries(shownYears.map((y) => [String(y), r[y] ?? null])) }));
  const axis = fittedAxis(data.flatMap((r) => shownYears.map((y) => r[String(y)])));
  const csv = () =>
    buildChartCsv({
      title: card.title,
      units: "£ billion, cumulative from April",
      licence: series.source?.licence ?? null,
      columns: [{ key: "month", label: "Month" }, ...lines.map((l) => ({ key: l.key, label: l.name, decimals: 1 }))],
      rows: data,
    });
  return (
    <ChartCard
      id={card.id}
      title={card.title}
      icon={card.icon}
      summary={fytdHeadline(rows, years, formatPeriod(last.period))}
      viewToggle={<ViewToggle value={view} onChange={setView} name={card.title} />}
      download={{ filename: card.id, csv, legendItems: lineLegendItems(lines) }}
      dates={{ text: dataThroughText([series]), stale: staleList([series], manifest), series: [series.id ?? card.series] }}
      info={{
        shows: "Public sector net borrowing excluding public sector banks, added up month by month from April, this financial year and last.",
        read: ["The solid line is this financial year; the dashed line the same months of last year."],
        how: ["Each month's borrowing added up from April, the start of the financial year. Not seasonally adjusted."],
        caveats: ["Monthly borrowing is first published as an estimate and revised for several months, most for the latest month."],
        sources: [monthlySource(series)],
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
                    <td key={l.key}>{r[l.key] == null ? "—" : bn(r[l.key])}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <>
          <HistoryChart data={data} series={lines} xKey="month" xFormat={String} yFormat={(v) => `£${v}bn`} tooltipFormat={bn} yDomain={axis.domain} yTicks={axis.ticks} legend={false} />
          <LegendBox items={lines.map((l) => ({ key: l.key, label: l.name, colour: l.colour, kind: l.dash ? "dash" : "line", dash: l.dash }))} label={`${card.title} legend`} />
        </>
      )}
    </ChartCard>
  );
}

/**
 * Borrowing so far this year beside the OBR's latest forecast for the
 * whole year, as a share of it month by month (YearShare): the pipeline's
 * figures (obr_comparison.json `psnb`) when published, else the series
 * summed from April and the vintages file's latest forecast. Last year is
 * drawn as a share of its own final borrowing, when the series has all of
 * it.
 */
export function BorrowingAgainstForecast({ card }) {
  const file = useDataFile(FILES.series(card.series), PARSE.series);
  const manifest = useManifest();
  const forecasts = useDataFile(FILES.vintages(card.variable), PARSE.vintages);
  const comparison = useDataFile(FILES.obrComparison, PARSE.obrComparison);
  const obrNote = useObrNote();
  const [view, setView] = useState("chart");
  const series = file.rows;
  const fytd = useMemo(() => (series ? financialYearToDate(inBillions(series)) : null), [series]);
  const obr = comparison.rows?.psnb ?? null;
  let figures = null;
  if (obr && obr.year_to_date_gbp_bn != null) {
    figures = {
      ytd: obr.year_to_date_gbp_bn,
      full: obr.obr_full_year_gbp_bn ?? null,
      months: monthsInto(obr.year_to_date_to),
      to: obr.year_to_date_to ? formatPeriod(obr.year_to_date_to) : obr.year_to_date_name,
      year: obr.fiscal_year,
      vintage: comparison.rows.vintage ? formatPeriod(comparison.rows.vintage) : null,
      note: obr.note ?? null,
    };
  } else if (series && fytd) {
    const { rows, years } = fytd;
    const year = years.at(-1);
    const filled = rows.filter((r) => r[year] != null);
    const latest = forecasts.rows?.vintages?.at(-1) ?? null;
    const last = series.observations.filter((o) => o.value != null).at(-1);
    figures = {
      ytd: filled.at(-1)?.[year] ?? null,
      full: latest?.values?.find((v) => v.period === fyLabel(year))?.value ?? null,
      months: filled.length,
      to: formatPeriod(last.period),
      year: fyLabel(year),
      vintage: latest?.label ?? null,
      note: null,
    };
  }
  if (!figures || figures.ytd == null) {
    const statuses = [file.status, comparison.status];
    // A failed load is an error, never "coming soon"
    const status = statuses.includes("loading") ? "loading" : statuses.includes("error") ? "error" : "missing";
    return <CardState title={card.title} icon={card.icon} status={status} line={card.line} />;
  }
  // The same month's share of last year, only when the series' latest year is the forecast's
  const past = fytd && fyLabel(fytd.years.at(-1)) === figures.year ? sameMonthShare(fytd.rows, fytd.years, figures.months) : null;
  // Month by month, only when the series' latest year is the forecast's
  const data = past || (fytd && fyLabel(fytd.years.at(-1)) === figures.year) ? yearShares(fytd.rows, { year: fytd.years.at(-1), full: figures.full, pastTotal: past?.total ?? 0 }) : [];
  const csv = () =>
    buildChartCsv({
      title: card.title,
      units: "Per cent of the year's total, running total from April",
      columns: [
        { key: "month", label: "To the end of" },
        { key: "now", label: `${figures.year}, % of the OBR forecast of ${bn(figures.full)}${figures.vintage ? ` (${figures.vintage})` : ""}`, decimals: 1 },
        ...(past ? [{ key: "past", label: `${past.year}, % of that year's final borrowing of ${bn(past.total)}`, decimals: 1 }] : []),
      ],
      rows: data,
    });
  return (
    <ChartCard
      id={card.id}
      title={card.title}
      icon={card.icon}
      summary={forecastSentence(figures)}
      viewToggle={data.length ? <ViewToggle value={view} onChange={setView} name={card.title} /> : undefined}
      download={data.length ? { filename: card.id, csv } : undefined}
      dates={series ? { text: dataThroughText([series]), stale: staleList([series], manifest), series: [series.id ?? card.series] } : { text: `Data through ${figures.to}`, series: [] }}
      info={{
        shows: `Public sector net borrowing from April to ${figures.to} against the OBR's forecast for the whole of ${figures.year}.`,
        read: [
          "The solid line is this year's borrowing so far as a share of the OBR's forecast for the whole year; the diamond is that forecast, 100%.",
          past ? `The dashed line is the share of ${past.year}'s final borrowing that had been borrowed by the end of each month.` : null,
          "A line that falls is a month with a surplus, as January usually is.",
        ],
        caveats: [
          "Borrowing builds unevenly through the year, so the months so far are not a fixed share of the full-year forecast.",
          figures.note,
          obrNote,
        ],
        sources: [
          ...(series ? [monthlySource(series)] : []),
          { label: forecastSource(forecasts.rows, obr) ?? `Office for Budget Responsibility, Economic and fiscal outlook${figures.vintage ? `, ${figures.vintage}` : ""}`, href: "https://obr.uk/" },
        ],
      }}
    >
      <YearShare data={data} ytd={figures.ytd} full={figures.full} months={figures.months} year={figures.year} past={past} view={view} title={card.title} />
    </ChartCard>
  );
}

/**
 * The latest outturn against the OBR's forecast for the same period, for
 * each dial the OBR forecasts (dials.json references of kind
 * "obr_forecast"), preferring obr_comparison.json. Only rows with both an
 * outturn and a forecast are shown: average earnings have none, because
 * the OBR's earnings forecast is not on the basis of ONS AWE (KAC3).
 */
export function ForecastComparisonTable({ card }) {
  const file = useDataFile(FILES.dials, PARSE.dials);
  const manifest = useManifest();
  const comparison = useDataFile(FILES.obrComparison, PARSE.obrComparison);
  const obrNote = useObrNote();
  const dials = file.rows;
  const fromFile = (comparison.rows?.rows ?? [])
    .filter((r) => r.outturn != null && r.forecast != null)
    .map((r) => ({
      key: r.series ?? r.measure,
      series: r.series ?? null,
      raw: r.period ?? null,
      title: r.measure,
      measure: r.measure,
      period: r.period_name ?? observationLabel(r),
      outturn: r.outturn,
      forecast: r.forecast,
      forecastSource: r.forecast_source ?? null,
      unit: r.unit ?? "percent",
    }));
  const fromDials = DIALS.map((spec) => {
    const dial = dials?.[spec.key] ?? dials?.[spec.series];
    const forecast = dial?.references?.find((r) => r.kind === "obr_forecast" && r.value != null);
    if (!dial || dial.value == null || !forecast) return null;
    return {
      key: spec.key,
      series: spec.series,
      raw: dial.period ?? null,
      title: spec.title,
      measure: dial.label ?? spec.subtitle,
      period: observationLabel({ period: dial.period, label: dial.period_label }),
      outturn: dial.value,
      forecast: forecast.value,
      forecastLabel: forecast.label ?? "OBR forecast",
      unit: dial.unit ?? "percent",
    };
  }).filter(Boolean);
  const rows = fromFile.length ? fromFile : fromDials;
  if (!rows.length) {
    const statuses = [file.status, comparison.status];
    // A failed load is an error, never "coming soon"
    const status = statuses.includes("loading") ? "loading" : statuses.includes("error") ? "error" : "missing";
    return <CardState title={card.title} icon={card.icon} status={status} line={card.line} />;
  }
  const vintage = comparison.rows?.vintage ? formatPeriod(comparison.rows.vintage) : null;
  // "Data through": the latest period across the rows, and the earliest when they differ
  const ends = rows.filter((r) => r.raw).sort((a, b) => periodOrdinal(a.raw) - periodOrdinal(b.raw));
  const through = ends.length
    ? ends[0].period === ends.at(-1).period
      ? `Data through ${ends.at(-1).period}`
      : `Data through ${ends.at(-1).period}; ${ends[0].title} ${ends[0].period}`
    : null;
  const stale = rows.map((r) => ({ series: { id: r.key, label: r.title }, source: staleSource(r.series, manifest) })).filter((x) => x.source);
  const csv = () =>
    buildChartCsv({
      title: card.title,
      units: "Each measure's own unit; difference in percentage points",
      columns: [
        { key: "measure", label: "Measure" },
        { key: "period", label: "Period" },
        { key: "outturn", label: "Latest", decimals: 2 },
        { key: "forecast", label: "OBR forecast", decimals: 2 },
        { key: "difference", label: "Difference", decimals: 2 },
      ],
      rows: rows.map((r) => ({ ...r, difference: r.outturn - r.forecast })),
    });
  return (
    <ChartCard
      id={card.id}
      title={card.title}
      icon={card.icon}
      summary={outturnSentence(rows)}
      download={{ filename: card.id, csv }}
      dates={{ text: through, stale, series: rows.map((r) => r.series).filter(Boolean) }}
      info={{
        shows: `Each latest figure against the OBR's ${vintage ? `${vintage} ` : ""}forecast for the same period.`,
        read: [
          "Gap: the latest figure minus the forecast, in percentage points. The hollow dot is the forecast, the filled dot the latest figure.",
          "Higher or lower than forecast is not good or bad in itself.",
        ],
        how: ["The sentence names a measure when it is 0.2 points or more from the forecast."],
        caveats: [
          "Latest figures are often revised.",
          "Average earnings are not in the table: the OBR's earnings forecast is not on the same basis as ONS average weekly earnings (KAC3), so the two do not compare like for like.",
          obrNote,
        ],
        sources: comparison.rows?.publication ? [{ label: comparison.rows.publication, href: "https://obr.uk/" }] : [],
      }}
    >
      <OutturnTable rows={rows} />
    </ChartCard>
  );
}
