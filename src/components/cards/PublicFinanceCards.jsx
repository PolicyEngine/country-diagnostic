import { useMemo, useState } from "react";
import ChartCard from "../ChartCard";
import ViewToggle from "../ViewToggle";
import { HistoryChart, lineLegendItems } from "../charts/HistoryChart";
import CardState from "./CardState";
import CardFoot from "./CardFoot";
import FigureCard from "./FigureCard";
import { sourceEntry } from "./SeriesCard";
import useDataFile from "../../hooks/useDataFile";
import { useManifest } from "../../hooks/useManifest";
import { FILES, PARSE } from "../../utils/dataContract";
import { buildChartCsv } from "../../utils/chartCsv";
import { CHART_COLOURS, fittedAxis } from "../../utils/chartTheme";
import { financialYearToDate } from "../../utils/transforms";
import { fyLabel } from "../../utils/format";
import { formatPeriod, observationLabel, periodOrdinal } from "../../utils/periods";
import { formatValue, isFlat, unitOf } from "../../utils/values";
import { dataThroughText, staleList, staleSource } from "../../utils/headline";
import { DIALS } from "../../utils/views";

/** A £ series in £ billion: £m files are divided by 1,000. */
export function inBillions(series) {
  const factor = unitOf(series.unit) === "gbp_m" ? 1 / 1000 : 1;
  return series.observations.map((o) => ({ ...o, value: o.value == null ? null : o.value * factor }));
}

const bn = (v) => formatValue(v, "gbp_bn");


/**
 * The year-to-date comparison in words: "Borrowing from April to October
 * 2026 was £118.0 billion, £9.2 billion more than in the same months of
 * 2025-26." Within 1% reads "broadly the same as".
 */
export function fytdHeadline(rows, years, lastMonthLabel) {
  if (years.length < 1) return null;
  const year = years.at(-1);
  const filled = rows.filter((r) => r[year] != null);
  if (!filled.length) return null;
  const now = filled.at(-1)[year];
  const before = filled.at(-1)[year - 1];
  const first = `Borrowing from April to ${lastMonthLabel} was ${bn(now)}`;
  if (before == null) return `${first}.`;
  if (isFlat(before, now, "gbp_bn", { level: before })) return `${first}, broadly the same as in the same months of ${fyLabel(year - 1)}.`;
  return `${first}, ${bn(Math.abs(now - before))} ${now > before ? "more" : "less"} than in the same months of ${fyLabel(year - 1)}.`;
}

/** Public sector net borrowing so far this financial year against the same months of the last. */
export function BorrowingYearToDate({ card }) {
  const file = useDataFile(FILES.series(card.series), PARSE.series);
  const manifest = useManifest();
  const [view, setView] = useState("chart");
  const series = file.rows;
  const { rows, years } = useMemo(() => financialYearToDate(series ? inBillions(series) : []), [series]);
  if (file.status !== "ready" || !series || !years.length) {
    return <CardState title={card.title} status={file.status === "ready" ? "missing" : file.status} line={card.line} />;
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
      columns: [{ key: "month", label: "Month" }, ...lines.map((l) => ({ key: l.key, label: l.name, decimals: 1 }))],
      rows: data,
    });
  return (
    <ChartCard
      id={card.id}
      title={card.title}
      subtitle={card.subtitle}
      summary={fytdHeadline(rows, years, formatPeriod(last.period))}
      viewToggle={<ViewToggle value={view} onChange={setView} name={card.title} />}
      download={{ filename: card.id, csv, legendItems: lineLegendItems(lines) }}
      foot={<CardFoot text={dataThroughText([series])} stale={staleList([series], manifest)} />}
      info={{
        shows: card.line,
        how: ["Each month's borrowing added up from April, the start of the financial year."],
        caveats: ["Monthly borrowing is first published as an estimate and revised for several months, most for the latest month."],
        sources: [sourceEntry(series)],
      }}
    >
      {view === "table" ? (
        <div className="chart-plot ls-table-wrapper">
          <table className="ls-table">
            <thead>
              <tr>
                <th>Month</th>
                {lines.map((l) => (
                  <th key={l.key}>{l.name}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.map((r) => (
                <tr key={r.month}>
                  <td>{r.month}</td>
                  {lines.map((l) => (
                    <td key={l.key}>{r[l.key] == null ? "—" : bn(r[l.key])}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <HistoryChart data={data} series={lines} xKey="month" xFormat={String} yFormat={(v) => `£${v}bn`} tooltipFormat={bn} yLabel="£ billion" yDomain={axis.domain} yTicks={axis.ticks} />
      )}
    </ChartCard>
  );
}

/**
 * Borrowing so far this year beside the OBR's latest forecast for the
 * whole year: the pipeline's figures (obr_comparison.json `psnb`) when
 * published, else the series summed from April and the vintages file's
 * latest forecast.
 */
export function BorrowingAgainstForecast({ card }) {
  const file = useDataFile(FILES.series(card.series), PARSE.series);
  const manifest = useManifest();
  const forecasts = useDataFile(FILES.vintages(card.variable), PARSE.vintages);
  const comparison = useDataFile(FILES.obrComparison, PARSE.obrComparison);
  const series = file.rows;
  const obr = comparison.rows?.psnb ?? null;
  let figures = null;
  if (obr && obr.year_to_date_gbp_bn != null) {
    figures = {
      ytd: obr.year_to_date_gbp_bn,
      full: obr.obr_full_year_gbp_bn ?? null,
      months: obr.year_to_date_to ? ((Number(obr.year_to_date_to.slice(5, 7)) + 8) % 12) + 1 : null,
      to: obr.year_to_date_to ? formatPeriod(obr.year_to_date_to) : obr.year_to_date_name,
      year: obr.fiscal_year,
      vintage: comparison.rows.vintage ? formatPeriod(comparison.rows.vintage) : null,
      note: obr.note ?? null,
    };
  } else if (series) {
    const { rows, years } = financialYearToDate(inBillions(series));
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
    return <CardState title={card.title} status={status} line={card.line} />;
  }
  const items = [
    { key: "ytd", label: `Borrowed, April to ${figures.to}`, value: bn(figures.ytd), sub: figures.months ? `${figures.months} of 12 months` : undefined },
    {
      key: "forecast",
      label: `OBR forecast for ${figures.year}`,
      value: figures.full == null ? "—" : bn(figures.full),
      sub: figures.vintage ? `${figures.vintage} forecast` : "Forecast not published yet",
    },
  ];
  const summary =
    figures.full == null
      ? `Borrowing from April to ${figures.to} was ${bn(figures.ytd)}.`
      : `Borrowing from April to ${figures.to} was ${bn(figures.ytd)}, against an OBR forecast of ${bn(figures.full)} for the whole of ${figures.year}.`;
  return (
    <FigureCard
      id={card.id}
      title={card.title}
      subtitle={card.subtitle}
      summary={summary}
      items={items}
      foot={series ? <CardFoot text={dataThroughText([series])} stale={staleList([series], manifest)} /> : null}
      info={{
        shows: card.line,
        caveats: [
          "Borrowing is not spread evenly through the year, so the months so far are not a fixed share of the full-year forecast.",
          figures.note,
        ].filter(Boolean),
        sources: [
          ...(series ? [sourceEntry(series)] : []),
          { label: comparison.rows?.publication ?? "Office for Budget Responsibility, Economic and fiscal outlook", href: "https://obr.uk/" },
        ],
      }}
    />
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
  const dials = file.rows;
  const fromFile = (comparison.rows?.rows ?? []).filter((r) => r.outturn != null && r.forecast != null).map((r) => ({
    key: r.series ?? r.measure,
    series: r.series ?? null,
    raw: r.period ?? null,
    title: r.measure,
    measure: r.measure,
    period: r.period_name ?? observationLabel(r),
    outturn: r.outturn,
    forecast: r.forecast,
    unit: r.unit ?? "percent",
  }));
  const fromDials = DIALS.map((spec) => {
    const dial = dials?.[spec.key] ?? dials?.[spec.series];
    const forecast = dial?.references?.find((r) => r.kind === "obr_forecast" && r.value != null);
    if (!dial || dial.value == null || !forecast) return null;
    const unit = dial.unit ?? "percent";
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
      unit,
    };
  }).filter(Boolean);
  const rows = fromFile.length ? fromFile : fromDials;
  if (!rows.length) {
    const statuses = [file.status, comparison.status];
    // A failed load is an error, never "coming soon"
    const status = statuses.includes("loading") ? "loading" : statuses.includes("error") ? "error" : "missing";
    return <CardState title={card.title} status={status} line={card.line} />;
  }
  const vintage = comparison.rows?.vintage ? formatPeriod(comparison.rows.vintage) : null;
  // "Data through": the latest period across the rows, and the earliest when they differ
  const ends = rows.filter((r) => r.raw).sort((a, b) => periodOrdinal(a.raw) - periodOrdinal(b.raw));
  const through = ends.length
    ? ends[0].period === ends.at(-1).period
      ? `Data through ${ends.at(-1).period}`
      : `Data through ${ends.at(-1).period}; ${ends[0].title} ${ends[0].period}`
    : null;
  const stale = rows
    .map((r) => ({ series: { id: r.key, label: r.title }, source: staleSource(r.series, manifest) }))
    .filter((x) => x.source);
  const csv = () =>
    buildChartCsv({
      title: card.title,
      units: "Each measure's own unit; difference in percentage points",
      columns: [
        { key: "measure", label: "Measure" },
        { key: "period", label: "Period" },
        { key: "outturn", label: "Outturn", decimals: 2 },
        { key: "forecast", label: "OBR forecast", decimals: 2 },
        { key: "difference", label: "Difference", decimals: 2 },
      ],
      rows: rows.map((r) => ({ ...r, difference: r.outturn - r.forecast })),
    });
  return (
    <ChartCard
      id={card.id}
      title={card.title}
      subtitle={`Each latest figure against the OBR's ${vintage ? `${vintage} ` : ""}forecast for the same period. Latest figures are often revised.`}
      summary={`${rows
        .map((r, i) => `${r.title}: ${formatValue(r.outturn, r.unit)} against ${i === 0 ? "an OBR forecast of " : ""}${formatValue(r.forecast, r.unit)}`)
        .join("; ")}.`}
      download={{ filename: card.id, csv }}
      foot={<CardFoot text={through} stale={stale} />}
      info={{
        shows: card.line,
        caveats: ["Average earnings are not in the table: the OBR's earnings forecast is not on the same basis as ONS average weekly earnings (KAC3), so the two do not compare like for like."],
        sources: comparison.rows?.publication ? [{ label: comparison.rows.publication, href: "https://obr.uk/" }] : [],
      }}
    >
      <div className="chart-plot ls-table-wrapper">
        {/* On a phone each row stacks as a small card, every value under
            its column's name (cards.css); the roles keep it a table for
            assistive tech once the cells are laid out as blocks */}
        <table className="ls-table forecast-table" role="table">
          <thead role="rowgroup">
            <tr role="row">
              <th scope="col" role="columnheader">Measure</th>
              <th scope="col" role="columnheader">Period</th>
              <th scope="col" role="columnheader">Latest</th>
              <th scope="col" role="columnheader">OBR forecast</th>
              <th scope="col" role="columnheader">Difference</th>
            </tr>
          </thead>
          <tbody role="rowgroup">
            {rows.map((r) => (
              <tr key={r.key} role="row">
                <th scope="row" role="rowheader">{r.measure}</th>
                <td role="cell" data-label="Period">{r.period}</td>
                <td role="cell" data-label="Latest">{formatValue(r.outturn, r.unit)}</td>
                <td role="cell" data-label="OBR forecast">{formatValue(r.forecast, r.unit)}</td>
                <td role="cell" data-label="Difference">{formatValue(r.outturn - r.forecast, r.unit === "percent" ? "pp" : r.unit, { plus: true })}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </ChartCard>
  );
}

