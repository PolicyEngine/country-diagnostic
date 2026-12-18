import { useState } from "react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, XAxis, YAxis } from "recharts";
import ChartCard from "../ChartCard";
import ViewToggle from "../ViewToggle";
import LegendBox from "../legend/LegendBox";
import { ChartRows, HistoryChart, lineAxis } from "../charts/HistoryChart";
import { Tooltip } from "../ViewportTooltip";
import { TOOLTIP_PROPS } from "../ChartTooltip";
import CardState from "./CardState";
import FigureCard from "./FigureCard";
import { CalendarLine, KpiChip, KpiFlow } from "./households/HouseholdVisuals";
import { STATE_TEXT } from "./HouseholdCards";
import useDataFile from "../../hooks/useDataFile";
import useElementWidth from "../../hooks/useElementWidth";
import { buildChartCsv } from "../../utils/chartCsv";
import { AXIS_LINE, GRID_PROPS, SERIES_COLOURS, TICK_STYLE, axisWidth, fittedAxis, useNarrowViewport } from "../../utils/chartTheme";
import { formatPeriod } from "../../utils/periods";
import { formatValue } from "../../utils/values";
import "./cards.css";

/**
 * The US Households tab (PLAN-US.md section 8): the Social Security
 * cost-of-living adjustment (the triple lock's counterpart), benefits and
 * tax indexing with the Columbus example family (benefit uprating's), and
 * the thresholds the law never indexed (fiscal drag's). Reads
 * households.json and frozen_thresholds.json, written by us-households.
 */

const pct = (v, decimals = 1) => formatValue(v, "percent", { decimals });
const dollars = (v, decimals = 0) =>
  v == null || !Number.isFinite(Number(v)) ? "—" : `${v < 0 ? "−" : ""}$${Math.abs(v).toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}`;
const signedDollars = (v) => (v == null ? "—" : v === 0 ? "$0" : `${v > 0 ? "+" : "−"}$${Math.abs(Math.round(v)).toLocaleString("en-US")}`);
const pctTick = (v) => `${v}%`;
const yWidth = (ticks, format) => axisWidth(ticks?.length ? ticks : [0], format, { title: false }) + 12;

const SSA_COLA = { label: "Social Security Administration, cost-of-living adjustments", href: "https://www.ssa.gov/oact/cola/colaseries.html" };
const BLS_CPIW = { label: "BLS, CPI-W (CWUR0000SA0)", href: "https://data.bls.gov/timeseries/CWUR0000SA0" };
const peSource = (hh) => ({
  label: `PolicyEngine US${hh?.policyengine?.policyengine_us ? ` ${hh.policyengine.policyengine_us}` : ""}, parameters and household calculation`,
  href: "https://policyengine.org/us",
});

// The US households files have their own shapes (schemas/us), read as they are
const parseJson = (text) => JSON.parse(text);
const useHouseholds = () => useDataFile("households.json", parseJson);
const useFrozen = () => useDataFile("frozen_thresholds.json", parseJson);

const wait = (card, file, extra = null) => (
  <CardState title={card.title} icon={card.icon} status={file.status === "ready" ? "missing" : file.status} line={extra ? `${card.line} ${extra}` : card.line} />
);

/** A table in the shared table style: the first column names the row. */
function Table({ rows, columns, caption }) {
  return (
    <div className="chart-plot ls-table-wrapper">
      <table className="data-table">
        {caption && <caption className="policy-sr-only">{caption}</caption>}
        <thead>
          <tr>
            {columns.map((c) => (
              <th key={c.key} scope="col">
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className={r.strong ? "is-total" : undefined}>
              {columns.map((c, j) => {
                const value = c.format ? c.format(r[c.key], r) : r[c.key] ?? "—";
                return j === 0 ? (
                  <th key={c.key} scope="row">
                    {value}
                  </th>
                ) : (
                  <td key={c.key} className={c.text ? "is-text" : undefined}>
                    {value}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** "the 2027 COLA" state, in words: inputs pending, input known, announced, in force. */
const stateText = (state) => STATE_TEXT[state] ?? state ?? null;

/**
 * The cost-of-living adjustment for next January: the July-September CPI-W
 * average against the same quarter a year earlier, the COLA it sets, and
 * the SSI federal benefit rates before and after.
 */
export function ColaNow({ card }) {
  const file = useHouseholds();
  const ss = file.rows?.social_security;
  const now = ss?.current;
  if (!now?.cola_percent && now?.cola_percent !== 0) return wait(card, file);
  const next = ss.next;
  const ssi = ss.ssi?.rows ?? [];
  const csv = () =>
    buildChartCsv({
      title: card.title,
      units: "Index (CPI-W, 1982-84 = 100); per cent; $ a month",
      columns: [
        { key: "label", label: "Figure" },
        { key: "value", label: "Value", decimals: 3 },
      ],
      rows: [
        { label: `CPI-W, July to September ${now.base_year} average`, value: now.base_average },
        { label: `CPI-W, July to September ${now.year - 1} average`, value: now.q3_average },
        { label: `COLA from January ${now.year}, per cent`, value: now.cola_percent },
        ...ssi.flatMap((r) => [
          { label: `SSI federal benefit rate, ${r.label}, ${ss.ssi.year_before}`, value: r.before },
          { label: `SSI federal benefit rate, ${r.label}, ${ss.ssi.year} (after the COLA, approximate)`, value: r.after_approx },
        ]),
      ],
    });
  return (
    <FigureCard
      id={card.id}
      title={card.title}
      icon={card.icon}
      summary={`The CPI-W rose ${pct(now.cola_percent)} over the year to July-September ${now.year - 1}, so Social Security and SSI rise ${pct(now.cola_percent)} from January ${now.year}.`}
      badge={stateText(now.state)}
      csv={csv}
      dates={{ text: `Data through September ${now.year - 1}`, series: [] }}
      info={{
        shows: "The cost-of-living adjustment (COLA) to Social Security and SSI benefits for next January, its two inputs and the SSI rates it sets.",
        how: [
          ss.rule,
          now.state_note,
          now.policyengine_cola != null && Math.abs(now.policyengine_cola - now.cola_percent) >= 0.05
            ? `policyengine-us ${file.rows?.policyengine?.policyengine_us ?? ""} holds ${pct(now.policyengine_cola)} for ${now.year}: ${now.policyengine_note ?? "a projection"}. The card uses the rule on BLS's published CPI-W.`
            : null,
          ss.ssi?.rule,
        ],
        caveats: [ss.caveat],
        sources: [BLS_CPIW, SSA_COLA, peSource(file.rows)],
      }}
    >
      <KpiFlow
        steps={[
          { key: "base", value: now.base_average.toFixed(3), label: `CPI-W, Jul-Sep ${now.base_year}` },
          { key: "q3", value: now.q3_average.toFixed(3), label: `CPI-W, Jul-Sep ${now.year - 1}` },
          { key: "cola", value: `${pct(now.cola_percent)} COLA`, label: `From January ${now.year}`, sub: "Social Security and SSI" },
        ]}
      />
      {ssi.map((r) => (
        <KpiChip key={r.label}>
          SSI federal benefit rate, {r.label.toLowerCase()}: {dollars(r.before)} in {ss.ssi.year_before}, about {dollars(r.after_approx, 2)} in {ss.ssi.year}
        </KpiChip>
      ))}
      {next && (
        <CalendarLine>
          {`January ${next.year}: ${(stateText(next.state) ?? "inputs pending").toLowerCase()}. Its inputs are July to September ${next.q3_year} CPI-W, the last out in October ${next.q3_year}.`}
          {next.latest_readings?.implied_cola_percent != null
            ? ` On the ${next.latest_readings.label} (${next.latest_readings.months.map((m) => formatPeriod(m, { short: true })).join(", ")}), the COLA would be ${pct(next.latest_readings.implied_cola_percent)}.`
            : ""}
        </CalendarLine>
      )}
    </FigureCard>
  );
}

const COLA_KEYS = [
  { key: "rise_percent", name: "CPI-W rise, July-September", colour: SERIES_COLOURS[1] },
  { key: "cola_percent", name: "COLA", colour: SERIES_COLOURS[0] },
];

/** The CPI-W rise and the COLA it set, each January since 2012. */
export function ColaHistory({ card }) {
  const file = useHouseholds();
  const [view, setView] = useState("chart");
  const narrow = useNarrowViewport();
  const [ref, width] = useElementWidth();
  const history = file.rows?.social_security?.history ?? [];
  if (!history.length) return wait(card, file);
  const every = width && width < 520 ? 2 : 1;
  const axis = fittedAxis(history.flatMap((h) => COLA_KEYS.map((k) => h[k.key])));
  const zeros = history.filter((h) => h.cola_percent === 0).map((h) => h.year);
  const csv = () =>
    buildChartCsv({
      title: card.title,
      units: "Per cent",
      columns: [
        { key: "year", label: "January" },
        { key: "q3_year", label: "Inputs, July-September of" },
        { key: "rise_percent", label: "CPI-W rise", decimals: 3 },
        { key: "cola_percent", label: "COLA", decimals: 1 },
      ],
      rows: history,
    });
  const legendItems = COLA_KEYS.map((k) => ({ key: k.key, label: k.name, colour: k.colour, kind: "bar" }));
  return (
    <ChartCard
      id={card.id}
      title={card.title}
      icon={card.icon}
      summary={`From ${history[0].year} to ${history.at(-1).year}, the COLA ranged from ${pct(Math.min(...history.map((h) => h.cola_percent)))} to ${pct(Math.max(...history.map((h) => h.cola_percent)))}.`}
      viewToggle={<ViewToggle value={view} onChange={setView} name={card.title} />}
      download={{ filename: card.id, csv, legendItems: legendItems.map((i) => ({ label: i.label, color: i.colour })) }}
      dates={{ text: `Data through September ${history.at(-1).q3_year}`, series: [] }}
      info={{
        shows: card.line,
        read: ["Each pair of bars is one January: the CPI-W rise the rule measured, and the COLA it set, rounded to 0.1%."],
        how: [
          "The rise is the July-September CPI-W average over the same quarter in the last year a COLA took effect; with no COLA the year before, the base stays at that earlier quarter.",
          zeros.length ? `No COLA in ${zeros.join(", ")}: the CPI-W was below its base.` : null,
        ],
        caveats: ["The tracker recomputes each COLA from BLS's CPI-W; every one matches SSA's published COLA."],
        sources: [BLS_CPIW, SSA_COLA],
      }}
    >
      {view === "table" ? (
        <Table
          rows={history}
          caption={card.title}
          columns={[
            { key: "year", label: "January", text: true },
            { key: "rise_percent", label: "CPI-W rise", format: (v) => pct(v, 2) },
            { key: "cola_percent", label: "COLA", format: (v) => pct(v) },
          ]}
        />
      ) : (
        <>
          <ChartRows plotRef={ref} height={narrow ? 220 : 300} legend={false}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={history} margin={{ top: 12, right: 16, left: 0, bottom: 0 }} barGap={2}>
                <CartesianGrid {...GRID_PROPS} />
                <XAxis dataKey="year" tick={TICK_STYLE} axisLine={AXIS_LINE} tickLine={false} interval={every - 1} />
                <YAxis domain={axis.domain} ticks={axis.ticks} tickFormatter={pctTick} tick={TICK_STYLE} axisLine={false} tickLine={false} width={yWidth(axis.ticks, pctTick)} />
                <Tooltip
                  {...TOOLTIP_PROPS}
                  content={({ active, payload, label }) =>
                    active && payload?.length ? (
                      <div className="chart-tooltip">
                        <p className="chart-tooltip-label">January {label}</p>
                        {COLA_KEYS.map((k) => (
                          <div key={k.key} className="chart-tooltip-row">
                            <span className="chart-tooltip-swatch" style={{ background: k.colour }} />
                            <span>
                              {k.name}: {pct(payload[0].payload[k.key], k.key === "rise_percent" ? 2 : 1)}
                            </span>
                          </div>
                        ))}
                      </div>
                    ) : null
                  }
                />
                {COLA_KEYS.map((k) => (
                  <Bar key={k.key} dataKey={k.key} name={k.name} fill={k.colour} isAnimationActive={false} maxBarSize={18} />
                ))}
              </BarChart>
            </ResponsiveContainer>
          </ChartRows>
          <LegendBox items={legendItems} label={`${card.title} legend`} />
        </>
      )}
    </ChartCard>
  );
}

/** IRS amounts for this year and next: the standard deduction, CTC and EITC. */
export function IrsIndexing({ card }) {
  const file = useHouseholds();
  const irs = file.rows?.indexing?.irs;
  if (!irs?.rows?.length) return wait(card, file);
  const [a, b] = irs.years;
  const rows = irs.rows.map((r) => ({ ...r, change: r[b] - r[a], pct: r[a] ? ((r[b] - r[a]) / r[a]) * 100 : null }));
  const sd = rows.find((r) => /standard deduction, single/i.test(r.label));
  const csv = () =>
    buildChartCsv({
      title: card.title,
      units: "$ a year",
      columns: [
        { key: "label", label: "Amount" },
        { key: a, label: a, decimals: 0 },
        { key: b, label: b, decimals: 0 },
        { key: "change", label: "Change, $", decimals: 0 },
        { key: "pct", label: "Change, %", decimals: 1 },
      ],
      rows,
    });
  return (
    <ChartCard
      id={card.id}
      title={card.title}
      icon={card.icon}
      summary={sd ? `The standard deduction for a single filer rises from ${dollars(sd[a])} in ${a} to ${dollars(sd[b])} in ${b}.` : null}
      download={{ filename: card.id, csv }}
      dates={{ text: `Data through ${b} amounts`, series: [] }}
      info={{ shows: card.line, how: [irs.rule], caveats: [irs.note], sources: [peSource(file.rows), { label: "IRS, inflation adjustments (Revenue Procedures)", href: "https://www.irs.gov/newsroom" }] }}
    >
      <Table
        rows={rows}
        caption={card.title}
        columns={[
          { key: "label", label: "Amount", text: true },
          { key: a, label: a, format: (v) => dollars(v) },
          { key: b, label: b, format: (v) => dollars(v) },
          { key: "change", label: "Change", format: signedDollars },
          { key: "pct", label: "%", format: (v) => (v == null ? "—" : formatValue(v, "percent", { plus: true })) },
        ]}
      />
    </ChartCard>
  );
}

/** SNAP maximum allotments and the HHS poverty guidelines, by household size. */
export function SnapAndPoverty({ card }) {
  const file = useHouseholds();
  const snap = file.rows?.indexing?.snap;
  const pg = file.rows?.indexing?.poverty_guidelines;
  if (!snap?.rows?.length && !pg?.rows?.length) return wait(card, file);
  const [fyA, fyB] = (snap?.fiscal_years ?? ["2026", "2027"]).map(String);
  const keyA = `fy${fyA}`;
  const keyB = `fy${fyB}`;
  const byPg = new Map((pg?.rows ?? []).map((r) => [r.household_size, r.amount]));
  const rows = (snap?.rows ?? []).map((r) => ({
    size: r.household_size,
    a: r[keyA]?.value,
    b: r[keyB]?.value,
    projected: r[keyB]?.projected,
    pg: byPg.get(r.household_size),
  }));
  const four = rows.find((r) => r.size === 4);
  const csv = () =>
    buildChartCsv({
      title: card.title,
      units: "SNAP: $ a month (48 states and DC); poverty guidelines: $ a year",
      columns: [
        { key: "size", label: "Household size" },
        { key: "a", label: `SNAP maximum, FY${fyA}`, decimals: 2 },
        { key: "b", label: `SNAP maximum, FY${fyB}`, decimals: 2 },
        { key: "proj", label: `FY${fyB} projected` },
        { key: "pg", label: `Poverty guideline, ${pg?.year ?? ""}`, decimals: 0 },
      ],
      rows: rows.map((r) => ({ ...r, proj: r.projected ? "yes" : "no" })),
    });
  return (
    <ChartCard
      id={card.id}
      title={card.title}
      icon={card.icon}
      summary={four ? `For four people, the SNAP maximum goes from ${dollars(four.a)} a month in FY${fyA} to ${dollars(four.b)} in FY${fyB}${four.projected ? " (projected)" : ""}.` : null}
      download={{ filename: card.id, csv }}
      dates={{ text: `Data through FY${fyB} and ${pg?.year ?? ""}`, series: [] }}
      info={{
        shows: card.line,
        how: [snap?.rule, pg?.next_year_projection?.rule, pg?.next_year_projection?.note ? `${pg.next_year_projection.year}: ${pg.next_year_projection.note}` : null],
        caveats: [snap?.note, `Poverty guidelines for the ${pg?.region ?? "48 contiguous states and DC"}; Alaska and Hawaii have their own.`],
        sources: [peSource(file.rows), { label: pg?.source ?? "HHS ASPE poverty guidelines", href: "https://aspe.hhs.gov/topics/poverty-economic-mobility/poverty-guidelines" }],
      }}
    >
      <Table
        rows={rows}
        caption={card.title}
        columns={[
          { key: "size", label: "People", text: true },
          { key: "a", label: `SNAP FY${fyA}`, format: (v) => dollars(v) },
          { key: "b", label: `SNAP FY${fyB}`, format: (v, r) => `${dollars(v)}${r.projected ? "*" : ""}` },
          { key: "pg", label: `Poverty line ${pg?.year ?? ""}`, format: (v) => dollars(v) },
        ]}
      />
      {rows.some((r) => r.projected) && <p className="hci-note">* Projected by policyengine-us; USDA&apos;s published figure may differ.</p>}
    </ChartCard>
  );
}

/** Chained CPI-U against CPI-U since 2017 (2017 = 100): how much more slowly the IRS's amounts now rise. */
export function ChainedCpi({ card }) {
  const file = useHouseholds();
  const c = file.rows?.indexing?.chained_vs_cpi_u;
  if (!c?.path?.length) return wait(card, file);
  const series = [
    { key: "cpi_u", name: "CPI-U", colour: SERIES_COLOURS[1] },
    { key: "chained_cpi_u", name: "Chained CPI-U", colour: SERIES_COLOURS[0], dash: "6 3" },
  ];
  // An index: the axis fits the values, not zero; each January labelled
  const axis = lineAxis(c.path.flatMap((r) => [r.cpi_u, r.chained_cpi_u]));
  const januaries = c.path.map((r) => r.period).filter((p) => p.endsWith("-01"));
  const gap = c.cpi_u - c.chained_cpi_u;
  return (
    <ChartCard
      id={card.id}
      title={card.title}
      icon={card.icon}
      summary={`Since 2017, CPI-U has risen ${gap.toFixed(1)} points more than chained CPI-U (${c.base}).`}
      download={{
        filename: card.id,
        legendItems: series.map((s) => ({ label: s.name, color: s.colour, type: "line", dash: s.dash })),
        csv: () =>
          buildChartCsv({
            title: card.title,
            units: `Index, ${c.base}`,
            columns: [{ key: "period", label: "Month" }, ...series.map((s) => ({ key: s.key, label: s.name, decimals: 2 }))],
            rows: c.path,
          }),
      }}
      dates={{ text: `Data through ${formatPeriod(c.through)}`, series: ["cpi", "c_cpi_u"] }}
      info={{
        shows: card.line,
        read: [`Both indices are set to 100 for the ${c.base.replace(" = 100", "")}.`],
        how: [c.note],
        caveats: ["Chained CPI-U is first published as an estimate and revised for about a year; CPI-U is not revised."],
        sources: [{ label: "BLS, CPI-U (CUUR0000SA0) and chained CPI-U (SUUR0000SA0)", href: "https://www.bls.gov/cpi/" }],
      }}
    >
      <HistoryChart
        data={c.path}
        series={series}
        xKey="period"
        xFormat={(p) => formatPeriod(p, { short: true })}
        xTickValues={januaries}
        xTickFormat={(p) => p.slice(0, 4)}
        dots={false}
        yFormat={(v) => String(v)}
        yDomain={axis.domain}
        yTicks={axis.ticks}
        legend={false}
      />
      <LegendBox items={series.map((s) => ({ key: s.key, label: s.name, colour: s.colour, kind: s.dash ? "dash" : "line", dash: s.dash }))} label={`${card.title} legend`} />
    </ChartCard>
  );
}

/** The Columbus family's taxes, credits, SNAP and net income this year and next, from policyengine-us. */
export function UsExampleFamily({ card }) {
  const file = useHouseholds();
  const fam = file.rows?.example_family;
  if (!fam?.rows?.length) return wait(card, file);
  const [a, b] = fam.years.map(String);
  const rows = fam.rows.map((r) => ({ ...r, change: r[b] - r[a], strong: /net income/i.test(r.label) }));
  const net = rows.find((r) => r.strong);
  const csv = () =>
    buildChartCsv({
      title: card.title,
      units: "$ a year, whole dollars",
      columns: [
        { key: "label", label: "Amount" },
        { key: a, label: a, decimals: 0 },
        { key: b, label: b, decimals: 0 },
        { key: "change", label: "Change, $", decimals: 0 },
      ],
      rows,
      notes: [`Family: ${fam.label}`],
    });
  return (
    <ChartCard
      id={card.id}
      title={card.title}
      icon={card.icon}
      summary={net ? `The family's net income goes from ${dollars(net[a])} in ${a} to ${dollars(net[b])} in ${b}, ${signedDollars(net.change)}.` : null}
      download={{ filename: card.id, csv }}
      dates={{ text: `Data through ${b} rules`, series: [] }}
      info={{
        shows: `What one example family pays and gets this year and next: ${fam.label}.`,
        how: ["PolicyEngine US calculates each amount for the family under each year's rules, with the same earnings both years, so the change is the rules' alone. Amounts are $ a year, rounded to whole dollars."],
        caveats: [fam.note, "The family is an example; other families' changes differ."],
        sources: [peSource(file.rows)],
      }}
    >
      <p className="hci-note">{fam.label}.</p>
      <Table
        rows={rows}
        caption={card.title}
        columns={[
          { key: "label", label: "$ a year", text: true },
          { key: a, label: a, format: (v) => dollars(v) },
          { key: b, label: b, format: (v) => dollars(v) },
          { key: "change", label: "Change", format: signedDollars },
        ]}
      />
    </ChartCard>
  );
}

/** Each threshold the law never indexed: its amount, and what it would be had it risen with CPI-U since it was set. */
/** "average of 2025-12 to 2026-11" → "Prices through November 2026 (12-month average)". */
function pricesThrough(latest) {
  const end = String(latest ?? "").match(/(\d{4}-\d{2})\s*$/);
  return end ? `Prices through ${formatPeriod(end[1])} (12-month average)` : `Prices through ${latest ?? ""}`;
}

export function FrozenThresholds({ card }) {
  const file = useFrozen();
  const d = file.rows;
  const [view, setView] = useState("chart");
  const narrow = useNarrowViewport();
  if (!d?.thresholds?.length) return wait(card, file);
  const rows = d.thresholds.flatMap((t) =>
    t.amounts.map((x) => ({
      id: `${t.id}-${x.filing}`,
      label: t.label,
      filing: x.filing,
      set_year: t.set_year,
      nominal: x.nominal,
      indexed: x.if_indexed_to_cpi_u,
      real: x.real_value_in_set_year_dollars,
      loss: t.real_loss_percent,
      law: t.law,
    })),
  );
  const bars = d.thresholds.map((t) => ({ label: `${t.label.replace(/\s*\(.*\)$/, "")} (${t.set_year})`, loss: t.real_loss_percent }));
  const biggest = [...d.thresholds].sort((x, y) => y.real_loss_percent - x.real_loss_percent)[0];
  const money = (v, r) => dollars(v, r.nominal < 100 ? 2 : 0);
  const csv = () =>
    buildChartCsv({
      title: card.title,
      units: "$; per cent",
      columns: [
        { key: "label", label: "Threshold" },
        { key: "filing", label: "Filing" },
        { key: "set_year", label: "Set in" },
        { key: "nominal", label: "Amount, $", decimals: 2 },
        { key: "indexed", label: "Had it risen with CPI-U, $", decimals: 2 },
        { key: "loss", label: "Real value lost since set, %", decimals: 1 },
        { key: "law", label: "Law" },
      ],
      rows,
    });
  return (
    <ChartCard
      id={card.id}
      title={card.title}
      icon={card.icon}
      summary={`${biggest.label.replace(/\s*\(.*\)$/, "")} has lost ${pct(biggest.real_loss_percent, 0)} of its real value since ${biggest.set_year}.`}
      viewToggle={<ViewToggle value={view} onChange={setView} name={card.title} />}
      download={{ filename: card.id, csv }}
      dates={{ text: pricesThrough(d.prices?.latest), series: ["cpi"] }}
      info={{
        shows: card.line,
        read: ["Each bar is the share of a threshold's value that price rises have taken since it was set: it catches more people each year without any change in the law."],
        how: [`Prices: ${d.prices?.measure}, ${d.prices?.latest} against the ${d.prices?.set_year_basis}.`, "The minimum wage is not a tax threshold, but it is the other large dollar amount the law leaves fixed, so it is shown for comparison."],
        caveats: ["Most federal tax amounts rise with chained CPI-U each year; these do not."],
        sources: [{ label: "BLS, CPI-U (CUUR0000SA0)", href: "https://www.bls.gov/cpi/" }, { label: "US Code, title 26 (Internal Revenue Code)", href: "https://www.law.cornell.edu/uscode/text/26" }],
      }}
    >
      {view === "table" ? (
        <Table
          rows={rows}
          caption={card.title}
          columns={[
            { key: "label", label: "Threshold", text: true, format: (v, r) => `${v}${r.filing !== "all" ? `, ${r.filing}` : ""}` },
            { key: "set_year", label: "Set", text: true },
            { key: "nominal", label: "Amount", format: money },
            { key: "indexed", label: "If indexed", format: money },
            { key: "loss", label: "Real loss", format: (v) => pct(v) },
          ]}
        />
      ) : (
        <ChartRows height={narrow ? 60 + bars.length * 44 : 60 + bars.length * 40} legend={false}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={bars} layout="vertical" margin={{ top: 8, right: 24, left: 8, bottom: 0 }}>
              <CartesianGrid {...GRID_PROPS} horizontal={false} vertical />
              <XAxis type="number" domain={[0, 100]} ticks={[0, 25, 50, 75, 100]} tickFormatter={pctTick} tick={TICK_STYLE} axisLine={AXIS_LINE} tickLine={false} />
              <YAxis type="category" dataKey="label" tick={{ ...TICK_STYLE, fontSize: narrow ? 11 : TICK_STYLE.fontSize }} width={narrow ? 130 : 260} axisLine={false} tickLine={false} />
              <Tooltip
                {...TOOLTIP_PROPS}
                content={({ active, payload }) =>
                  active && payload?.length ? (
                    <div className="chart-tooltip">
                      <p className="chart-tooltip-label">{payload[0].payload.label}</p>
                      <div className="chart-tooltip-row">
                        <span>Real value lost: {pct(payload[0].payload.loss)}</span>
                      </div>
                    </div>
                  ) : null
                }
              />
              <Bar dataKey="loss" name="Real value lost" fill={SERIES_COLOURS[0]} isAnimationActive={false} maxBarSize={22} />
            </BarChart>
          </ResponsiveContainer>
        </ChartRows>
      )}
    </ChartCard>
  );
}

/** Extra tax units caught by the frozen thresholds: coming once the policyengine-us microsimulation runs. */
export function FrozenCounts({ card }) {
  const file = useFrozen();
  const counts = file.rows?.counts;
  if (!counts || counts.status !== "ok") {
    return wait(card, file, file.status === "ready" ? `The PolicyEngine US estimate is coming soon (counterfactual: ${counts?.counterfactual ?? "each threshold rises with CPI-U from the year it was set"}).` : null);
  }
  return (
    <FigureCard
      id={card.id}
      title={card.title}
      icon={card.icon}
      items={(counts.items ?? []).map((i) => ({ key: i.id, label: i.label, value: i.value != null ? `${(i.value / 1e6).toFixed(1)} million` : "—" }))}
      info={{ shows: card.line, how: [counts.counterfactual], caveats: ["PolicyEngine estimates from survey data calibrated to official totals; IRS and SSA counts differ."], sources: [peSource(file.rows)] }}
    />
  );
}
