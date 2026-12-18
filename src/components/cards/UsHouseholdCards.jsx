import { useState } from "react";
import { Bar, BarChart, CartesianGrid, Cell, ReferenceLine, ResponsiveContainer, XAxis, YAxis } from "recharts";
import ChartCard from "../ChartCard";
import ViewToggle from "../ViewToggle";
import { Segmented } from "../ControlBar";
import LegendBox from "../legend/LegendBox";
import { ChartRows, HistoryChart, lineAxis } from "../charts/HistoryChart";
import { Tooltip } from "../ViewportTooltip";
import { TOOLTIP_PROPS } from "../ChartTooltip";
import CardState from "./CardState";
import FigureCard from "./FigureCard";
import TitleIcon from "../TitleIcon";
import { Answer, Breakdown, Part, StatusTag, Steps } from "./households/Answer";
import { AddsUpBar, ChangeBars, DataTag, FrozenBars, NotKnownYet, PairedBars, QuarterLine, SizeAxis, SizeColumns, SwatchKey, Waterfall } from "./households/UsVisuals";
import { FamilyFacts } from "./households/HouseholdVisuals";
import { familyFacts, frozenRows, usFamilyRows } from "./households/householdData";
import { listText } from "./hci/hciData";
import useDataFile from "../../hooks/useDataFile";
import useElementWidth from "../../hooks/useElementWidth";
import { buildChartCsv } from "../../utils/chartCsv";
import { AXIS_LINE, CHART_COLOURS, GRID_PROPS, SERIES_COLOURS, TICK_STYLE, axisWidth, fittedAxis, useNarrowViewport } from "../../utils/chartTheme";
import { formatPeriod } from "../../utils/periods";
import { useCountry } from "../../utils/country";
import { fillPeriods, gapCaveats, withBridges } from "../../utils/gaps";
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

/** A COLA's status: worked out here from BLS's CPI-W, or announced only when the data says so. */
const COLA_STATUS = {
  input_known: { kind: "computed", text: "Set by published CPI-W" },
  announced: { kind: "done", text: "Announced by SSA" },
  in_force: { kind: "done", text: "In force" },
  inputs_pending: { kind: "waiting", text: "Not known yet" },
};

const PEOPLE = [
  [/^individual/i, "One person", "user"],
  [/^couple/i, "A couple", "users"],
];

/**
 * SSI's maximum payments before and after the COLA, in whole dollars, as
 * SSA sets them. An amount the data does not mark as published is worked
 * out from the COLA, so it is approximate ("about").
 */
export const ssiRows = (rows = []) =>
  rows.map((r) => {
    const [, label, icon] = PEOPLE.find(([pattern]) => pattern.test(r.label)) ?? [null, r.label, "user"];
    const from = Math.round(r.before);
    const to = Math.round(r.after_approx);
    return { key: r.label, icon, label, from, to, change: to - from, about: r.published !== true, source: r.source ?? null, href: r.source_url ?? null };
  });

/** "2025-07" to "2025-09" as the months of a July-September quarter. */
const quarter = (year) => ({ from: `${year}-07`, to: `${year}-09` });

/**
 * The CPI-W months the strip draws: from January of the COLA's base year
 * to the latest, gaps kept as gaps.
 */
export function cpiWPoints(series, baseYear) {
  const obs = (series?.observations ?? []).filter((o) => o.period >= `${baseYear}-01` && o.value != null);
  return obs.length ? fillPeriods(obs.map((o) => ({ period: o.period, value: o.value }))) : [];
}

const useCpiW = () => useDataFile("series/cpi_w.json", parseJson);

/**
 * The cost-of-living adjustment for next January: the rise and its status
 * beside what it means for SSI's maximum payments, then the CPI-W months
 * it is worked out from, and when the one after it will be known.
 */
export function ColaNow({ card }) {
  const file = useHouseholds();
  const cpiW = useCpiW();
  const ss = file.rows?.social_security;
  const now = ss?.current;
  if (!now?.cola_percent && now?.cola_percent !== 0) return wait(card, file);
  const next = ss.next;
  const ssi = ssiRows(ss.ssi?.rows);
  const readings = next?.latest_readings;
  // SSA's own notice, where the data gives it
  const announced = ssi.find((r) => r.source && !r.about);
  const status = COLA_STATUS[now.state];
  const points = cpiWPoints(cpiW.rows, now.base_year);
  const quarters = [now.base_year, now.year - 1].map((y) => ({ key: String(y), ...quarter(y), label: `Jul-Sep ${y}` }));
  const csv = () =>
    buildChartCsv({
      title: card.title,
      units: "Index (CPI-W, 1982-84 = 100); percent; $ a month",
      columns: [
        { key: "label", label: "Figure" },
        { key: "value", label: "Value", decimals: 3 },
      ],
      rows: [
        { label: `CPI-W, July to September ${now.base_year} average`, value: now.base_average },
        { label: `CPI-W, July to September ${now.year - 1} average`, value: now.q3_average },
        { label: `COLA from January ${now.year}, percent`, value: now.cola_percent },
        ...ssi.flatMap((r) => [
          { label: `SSI maximum federal payment, ${r.label.toLowerCase()}, ${ss.ssi.year_before}`, value: r.from },
          { label: `SSI maximum federal payment, ${r.label.toLowerCase()}, ${ss.ssi.year}${r.about ? " (approximate)" : ""}`, value: r.to },
        ]),
      ],
    });
  return (
    <FigureCard
      id={card.id}
      title={card.title}
      icon={card.icon}
      csv={csv}
      dates={{ text: `Data through September ${now.year - 1}`, series: [] }}
      info={{
        shows: "The cost-of-living adjustment (COLA) to Social Security and SSI benefits for next January, its two inputs and the SSI payments it sets.",
        read: [
          ssi.length ? `Each pair of bars is SSI's maximum federal payment a month in ${ss.ssi.year_before} (grey) and ${ss.ssi.year} (teal), from zero on one scale.` : null,
          points.length ? "The line is CPI-W each month; the shaded months are the two July-September quarters the COLA compares." : null,
        ],
        how: [
          ss.rule,
          now.state_note,
          now.policyengine_cola != null && Math.abs(now.policyengine_cola - now.cola_percent) >= 0.05
            ? `policyengine-us ${file.rows?.policyengine?.policyengine_us ?? ""} holds ${pct(now.policyengine_cola)} for ${now.year}: ${now.policyengine_note ?? "a projection"}. The card uses the rule on BLS's published CPI-W.`
            : null,
          ss.ssi?.rule,
          readings?.implied_cola_percent != null
            ? `The average CPI-W for ${listText(readings.months.map((m) => formatPeriod(m)))} is ${pct(readings.implied_cola_percent)} above July to September ${next.year - 2}. That covers only the few months since then, not a year, so it does not show what the January ${next.year} COLA will be.`
            : null,
        ],
        caveats: [ssi.some((r) => r.about) ? "SSI amounts marked “about” are this year's rate times the COLA, to the whole dollar; SSA's figure can differ by a dollar." : null, ss.caveat],
        sources: [...(announced ? [{ label: announced.source, href: announced.href }] : []), BLS_CPIW, SSA_COLA, peSource(file.rows)],
      }}
    >
      <div className="cola-grid">
        <div className="cola-lead">
          <span className="answer-value">{pct(now.cola_percent)}</span>
          <p className="cola-lead-text">Social Security and SSI payments rise from January {now.year}.</p>
          {status && (
            <StatusTag kind={status.kind} href={now.state === "announced" ? now.source_url ?? announced?.href : undefined}>
              {status.text}
            </StatusTag>
          )}
          {next && (
            <NotKnownYet title={`January ${next.year}: ${(COLA_STATUS[next.state] ?? COLA_STATUS.inputs_pending).text.toLowerCase()}.`}>
              It depends on CPI-W for July to September {next.q3_year}; the last of the three comes out in October {next.q3_year}.
            </NotKnownYet>
          )}
        </div>
        {ssi.length > 0 && (
          <section className="cola-money">
            <h4 className="answer-part-title">
              <TitleIcon name="banknote" size={15} className="answer-part-icon" />
              What it means in dollars
              <span className="answer-part-note">SSI maximum federal payment, a month</span>
            </h4>
            <PairedBars
              years={[String(ss.ssi.year_before), String(ss.ssi.year)]}
              rows={ssi.map((r) => ({
                key: r.key,
                icon: r.icon,
                label: r.label,
                from: r.from,
                to: r.to,
                fromText: dollars(r.from),
                toText: `${r.about ? "about " : ""}${dollars(r.to)}`,
                changeText: `${r.about ? "about " : ""}${signedDollars(r.change)}`,
                unit: "a month",
              }))}
            />
          </section>
        )}
        <section className="answer-part cola-how">
          <h4 className="answer-part-title">
            <TitleIcon name="calculator" size={15} className="answer-part-icon" />
            How it&apos;s worked out
            <span className="answer-part-note">average CPI-W, the price index for wage earners, in the two shaded quarters</span>
          </h4>
          {points.length > 0 && (
            <QuarterLine
              points={points}
              quarters={quarters}
              label={`CPI-W each month from January ${now.base_year} to ${formatPeriod(points.at(-1).period)}, with July to September ${now.base_year} and ${now.year - 1} shaded`}
            />
          )}
          <Steps
            steps={[
              { key: "base", icon: "calendar", label: `July to September ${now.base_year}`, value: now.base_average.toFixed(3) },
              { key: "q3", icon: "calendar", label: `July to September ${now.year - 1}`, value: now.q3_average.toFixed(3) },
              { key: "cola", icon: "trend", label: "Rise, to the nearest 0.1%", value: formatValue(now.cola_percent, "percent", { plus: true }), result: true },
            ]}
          />
        </section>
      </div>
    </FigureCard>
  );
}

// The COLA to a decimal place is its CPI-W rise rounded (or zero where CPI-W fell)
const sameAsRise = (h) => Math.abs(Math.max(0, h.rise_percent) - h.cola_percent) <= 0.051;

/** The COLA each January since 2012, with its average, its peak and the latest labelled. */
export function ColaHistory({ card }) {
  const file = useHouseholds();
  const [view, setView] = useState("chart");
  const narrow = useNarrowViewport();
  const [ref, width] = useElementWidth();
  const history = file.rows?.social_security?.history ?? [];
  if (!history.length) return wait(card, file);
  const every = width && width < 520 ? 3 : 1;
  const colas = history.map((h) => h.cola_percent);
  const average = colas.reduce((sum, v) => sum + v, 0) / colas.length;
  const peak = Math.max(...colas);
  const last = history.at(-1);
  const axis = fittedAxis([0, ...colas, peak * 1.08]);
  const zeros = history.filter((h) => h.cola_percent === 0).map((h) => h.year);
  const labelled = (h) => h === last || h.cola_percent === peak || h.cola_percent === 0;
  const csv = () =>
    buildChartCsv({
      title: card.title,
      units: "Percent",
      columns: [
        { key: "year", label: "January" },
        { key: "q3_year", label: "Inputs, July-September of" },
        { key: "rise_percent", label: "CPI-W rise", decimals: 3 },
        { key: "cola_percent", label: "COLA", decimals: 1 },
      ],
      rows: history,
    });
  const legendItems = [
    { key: "latest", label: `COLA, January ${last.year}`, colour: CHART_COLOURS.after, kind: "bar" },
    { key: "earlier", label: "Earlier Januaries", colour: CHART_COLOURS.before, kind: "bar" },
    { key: "average", label: `Average, ${history[0].year} to ${last.year}: ${pct(average)}`, colour: CHART_COLOURS.reference, kind: "dash", dash: "4 4" },
  ];
  return (
    <ChartCard
      id={card.id}
      title={card.title}
      icon={card.icon}
      summary={`From ${history[0].year} to ${last.year}, the COLA ranged from ${pct(Math.min(...colas))} to ${pct(peak)} and averaged ${pct(average)}.`}
      viewToggle={<ViewToggle value={view} onChange={setView} name={card.title} />}
      download={{ filename: card.id, csv, legendItems: legendItems.map((i) => ({ label: i.label, color: i.colour, ...(i.dash ? { type: "line", dash: i.dash } : {}) })) }}
      dates={{ text: `Data through September ${last.q3_year}`, series: [] }}
      info={{
        shows: card.line,
        read: [`Each bar is one January's COLA. The dashed line is the plain average over the years shown.${zeros.length ? " “0%” marks a January with no increase." : ""}`],
        how: [
          "The rise is the July-September CPI-W average over the same quarter in the last year a COLA took effect; with no COLA the year before, the base stays at that earlier quarter.",
          history.every(sameAsRise) ? "The COLA is that CPI-W rise rounded to 0.1%, so the chart draws the two as one bar; the table gives both." : null,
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
              <BarChart data={history} margin={{ top: 12, right: 16, left: 0, bottom: 0 }}>
                <CartesianGrid {...GRID_PROPS} />
                <XAxis dataKey="year" tick={TICK_STYLE} axisLine={AXIS_LINE} tickLine={false} interval={every - 1} />
                <YAxis domain={axis.domain} ticks={axis.ticks} tickFormatter={pctTick} tick={TICK_STYLE} axisLine={false} tickLine={false} width={yWidth(axis.ticks, pctTick)} />
                <Tooltip
                  {...TOOLTIP_PROPS}
                  content={({ active, payload, label }) =>
                    active && payload?.length ? (
                      <div className="chart-tooltip">
                        <p className="chart-tooltip-label">January {label}</p>
                        <div className="chart-tooltip-row">
                          <span>
                            COLA: {pct(payload[0].payload.cola_percent)} (CPI-W rise {pct(payload[0].payload.rise_percent, 2)})
                          </span>
                        </div>
                      </div>
                    ) : null
                  }
                />
                <Bar dataKey="cola_percent" name="COLA" isAnimationActive={false} maxBarSize={30} label={<ColaLabel history={history} labelled={labelled} />}>
                  {history.map((h) => (
                    <Cell key={h.year} fill={h === last ? CHART_COLOURS.after : CHART_COLOURS.before} />
                  ))}
                </Bar>
                <ReferenceLine
                  y={average}
                  stroke={CHART_COLOURS.reference}
                  strokeDasharray="4 4"
                  strokeWidth={1.5}
                />
              </BarChart>
            </ResponsiveContainer>
          </ChartRows>
          <LegendBox items={legendItems} label={`${card.title} legend`} />
        </>
      )}
    </ChartCard>
  );
}

/** A bar's figure over it, for the latest, the highest and a year with none. */
function ColaLabel({ x, y, width, index, history, labelled }) {
  const h = history[index];
  if (!h || !labelled(h)) return null;
  const latest = h === history.at(-1);
  return (
    <text x={x + width / 2} y={y - 6} textAnchor="middle" fontSize={12} fontWeight={600} fill={latest ? CHART_COLOURS.brandText : CHART_COLOURS.text}>
      {h.cola_percent === 0 ? "0%" : pct(h.cola_percent)}
    </text>
  );
}

const IRS_ICONS = [
  [/jointly/i, "users"],
  [/standard deduction/i, "user"],
  [/child tax credit/i, "baby"],
  [/EITC|earned income/i, "handCoins"],
];

/** IRS amounts for this year and next: the standard deduction, CTC and EITC. */
export function IrsIndexing({ card }) {
  const file = useHouseholds();
  const irs = file.rows?.indexing?.irs;
  if (!irs?.rows?.length) return wait(card, file);
  const [a, b] = irs.years;
  const rows = irs.rows.map((r) => ({ ...r, change: r[b] - r[a], pct: r[a] ? ((r[b] - r[a]) / r[a]) * 100 : null }));
  // The data says whether next year's amounts are the IRS's own
  const status = irs.published === true ? { kind: "done", text: "Published by the IRS", href: irs.source_url } : { kind: "projected", text: "PolicyEngine values" };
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
      download={{ filename: card.id, csv }}
      dates={{ text: `Amounts for ${b}`, series: [] }}
      foot={<DataTag text={`Amounts for ${b}`} />}
      info={{
        shows: card.line,
        read: [`Each bar is an amount's change from ${a} to ${b} in percent, from zero on one scale; its two amounts are beside it.`],
        how: [irs.rule],
        caveats: [irs.note],
        sources: [{ label: irs.source ?? "IRS, inflation adjustments (Revenue Procedures)", href: irs.source_url ?? "https://www.irs.gov/newsroom" }, peSource(file.rows)],
      }}
    >
      <div className="chart-plot figure-card-plot">
        <p className="us-status-line">
          <span>
            Change from {a} to {b}, $ a year
          </span>
          <StatusTag kind={status.kind} href={status.href}>
            {status.text}
          </StatusTag>
        </p>
        <ChangeBars
          rows={rows.map((r) => ({
            key: r.label,
            icon: IRS_ICONS.find(([pattern]) => pattern.test(r.label))?.[1] ?? "receipt",
            label: r.label,
            sub: (
              <>
                <span className="us-nowrap">
                  {a} {dollars(r[a])} → {b} <strong>{dollars(r[b])}</strong>
                </span>{" "}
                <span className="us-nowrap">· {signedDollars(r.change)}</span>
              </>
            ),
            pct: r.pct,
            pctText: r.pct == null ? "—" : formatValue(r.pct, "percent", { plus: true }),
          }))}
        />
      </div>
    </ChartCard>
  );
}

const PEOPLE_DEFAULT = 4;
const peopleText = (n) => `${n} ${n === 1 ? "person" : "people"}`;

/**
 * "Pennsylvania Department of Human Services, SNAP maximum ..." ->
 * "Pennsylvania DHS": the publisher before the first comma, a department's
 * name as its initials.
 */
export const agencyShort = (source) =>
  String(source ?? "")
    .split(",")[0]
    .replace(/Department of ((?:[A-Z][a-z]+\s?)+)/, (_, words) => `D${words.trim().split(/\s+/).map((w) => w[0]).join("")}`)
    .trim();

/** SNAP maximum allotments over household sizes, and the HHS poverty guidelines on the same sizes, one size chosen. */
export function SnapAndPoverty({ card }) {
  const file = useHouseholds();
  const [view, setView] = useState("chart");
  const [chosen, setChosen] = useState(PEOPLE_DEFAULT);
  const snap = file.rows?.indexing?.snap;
  const pg = file.rows?.indexing?.poverty_guidelines;
  if (!snap?.rows?.length && !pg?.rows?.length) return wait(card, file);
  const [fyA, fyB] = (snap?.fiscal_years ?? ["2026", "2027"]).map(String);
  const keyA = `fy${fyA}`;
  const keyB = `fy${fyB}`;
  const bySnap = new Map((snap?.rows ?? []).map((r) => [r.household_size, r]));
  const byPg = new Map((pg?.rows ?? []).map((r) => [r.household_size, r.amount]));
  const sizes = [...new Set([...bySnap.keys(), ...byPg.keys()])].sort((x, y) => x - y);
  const rows = sizes.map((size) => {
    const r = bySnap.get(size);
    return { size, a: r?.[keyA]?.value, b: r?.[keyB]?.value, projected: r?.[keyB]?.projected === true, published: r?.[keyB]?.published === true, source: r?.[keyB]?.source, href: r?.[keyB]?.source_url, pg: byPg.get(size) };
  });
  const row = rows.find((r) => r.size === chosen) ?? rows[0];
  const anyProjected = rows.some((r) => r.projected);
  const published = rows.find((r) => r.published && r.source);
  const dateText = [snap?.rows?.length ? `SNAP for fiscal year ${fyB}` : null, pg?.year ? `poverty guideline for ${pg.year}` : null].filter(Boolean).join(", ");
  const snapTag = row.projected ? { kind: "projected", text: "Projected" } : row.published ? { kind: "done", text: row.source ? `Published (${agencyShort(row.source)})` : "Published", href: row.href } : null;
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
      viewToggle={<ViewToggle value={view} onChange={setView} name={card.title} />}
      download={{ filename: card.id, csv }}
      dates={{ text: dateText, series: [] }}
      foot={<DataTag text={dateText} />}
      info={{
        shows: card.line,
        read: [
          `Each group of bars is one household size: SNAP's maximum a month in fiscal year ${fyA} (grey) and ${fyB} (teal), and below it the ${pg?.year ?? ""} poverty guideline a year, each from zero on its own scale. The chosen size is shaded.`,
          "The poverty guideline is a year's income before tax; many programs set their income limits as a share of it.",
        ],
        how: [snap?.rule, pg?.next_year_projection?.rule, pg?.next_year_projection?.note ? `${pg.next_year_projection.year}: ${pg.next_year_projection.note}` : null],
        caveats: [
          anyProjected ? "Projected SNAP amounts are policyengine-us's; USDA's published figure may differ." : null,
          snap?.note,
          `Poverty guidelines for the ${pg?.region ?? "48 contiguous states and DC"}; Alaska and Hawaii have their own.`,
        ],
        sources: [
          ...(published
            ? [
                {
                  label: `${published.source}. These are USDA's national maximums for the 48 states and DC, as a state agency lists them for every household size; the tracker reads them there because USDA's own pages cannot be read automatically.`,
                  href: published.href,
                },
              ]
            : []),
          peSource(file.rows),
          { label: pg?.source ?? "HHS ASPE poverty guidelines", href: "https://aspe.hhs.gov/topics/poverty-economic-mobility/poverty-guidelines" },
        ],
      }}
    >
      {view === "table" ? (
        <Table
          rows={rows}
          caption={card.title}
          columns={[
            { key: "size", label: "People", text: true },
            { key: "a", label: `SNAP FY${fyA}, a month`, format: (v) => dollars(v) },
            { key: "b", label: `SNAP FY${fyB}, a month`, format: (v, r) => `${dollars(v)}${r.projected ? " (projected)" : ""}` },
            { key: "pg", label: `Poverty guideline ${pg?.year ?? ""}, a year`, format: (v) => dollars(v) },
          ]}
        />
      ) : (
        <div className="chart-plot figure-card-plot">
          {snap?.rows?.length > 0 && (
            <section className="size-panel">
              <div className="size-panel-head">
                <h4 className="answer-part-title">
                  <TitleIcon name="cart" size={15} className="answer-part-icon" />
                  SNAP maximum
                  <span className="answer-part-note">$ a month</span>
                </h4>
                {snapTag && (
                  <StatusTag kind={snapTag.kind} href={snapTag.href}>
                    {snapTag.text}
                  </StatusTag>
                )}
              </div>
              <p className="size-readout">
                {peopleText(row.size)}: <strong>{dollars(row.b)}</strong> a month in FY{fyB}
                {row.a != null && row.b != null && `, ${signedDollars(Math.round(row.b) - Math.round(row.a))} on FY${fyA}'s ${dollars(row.a)}`}
              </p>
              <SizeColumns
                sizes={sizes}
                chosen={row.size}
                onChoose={setChosen}
                label={`SNAP maximum a month by household size, fiscal years ${fyA} and ${fyB}`}
                series={[
                  { key: "a", kind: "before", values: new Map(rows.map((r) => [r.size, r.a])) },
                  { key: "b", kind: "after", values: new Map(rows.map((r) => [r.size, r.b])) },
                ]}
              />
              <SwatchKey
                items={[
                  { key: "a", kind: "before", label: `FY${fyA}` },
                  { key: "b", kind: "after", label: `FY${fyB}` },
                ]}
              />
            </section>
          )}
          {pg?.rows?.length > 0 && (
            <section className="size-panel is-short">
              <div className="size-panel-head">
                <h4 className="answer-part-title">
                  <TitleIcon name="scale" size={15} className="answer-part-icon" />
                  {pg.year} poverty guideline
                  <span className="answer-part-note">$ a year of income, before tax</span>
                </h4>
              </div>
              <p className="size-readout">
                {peopleText(row.size)}: <strong>{dollars(row.pg)}</strong> a year
              </p>
              <SizeColumns
                sizes={sizes}
                chosen={row.size}
                onChoose={setChosen}
                label={`Poverty guideline a year by household size, ${pg.year}`}
                series={[{ key: "pg", kind: "guideline", values: new Map(rows.map((r) => [r.size, r.pg])) }]}
              />
            </section>
          )}
          <SizeAxis sizes={sizes} value={row.size} onChange={setChosen} />
        </div>
      )}
    </ChartCard>
  );
}

const PRELIMINARY_MONTHS = 12;

/** Chained CPI-U against CPI-U since 2017 (2017 = 100): how much more slowly the IRS's amounts now rise. */
export function ChainedCpi({ card }) {
  const file = useHouseholds();
  const country = useCountry();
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
  const last = c.path.at(-1);
  // BLS revises chained CPI-U for about a year
  const preliminary = c.path.slice(-PRELIMINARY_MONTHS);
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
            rows: fillPeriods(c.path),
            notes: gapCaveats(withBridges(fillPeriods(c.path), [{ key: "cpi_u" }]).periods, country),
          }),
      }}
      dates={{ text: `Data through ${formatPeriod(c.through)}`, series: ["cpi", "c_cpi_u"] }}
      info={{
        shows: card.line,
        read: [`Both indices are set to 100 for the ${c.base.replace(" = 100", "")}.`, "Federal tax amounts have risen with the slower one, chained CPI-U, since the 2017 tax law."],
        how: [c.note],
        caveats: ["Chained CPI-U is first published as an estimate and revised for about a year; CPI-U is not revised.", ...gapCaveats(withBridges(fillPeriods(c.path), [{ key: "cpi_u" }]).periods, country)],
        sources: [{ label: "BLS, CPI-U (CUUR0000SA0) and chained CPI-U (SUUR0000SA0)", href: "https://www.bls.gov/cpi/" }],
      }}
    >
      <HistoryChart
        data={fillPeriods(c.path)}
        series={series}
        xKey="period"
        xFormat={(p) => formatPeriod(p, { short: true })}
        xTickValues={januaries}
        xTickFormat={(p) => p.slice(0, 4)}
        yFormat={(v) => String(v)}
        tooltipFormat={(v) => v.toFixed(1)}
        yDomain={axis.domain}
        yTicks={axis.ticks}
        legend={false}
        fillBetween={["cpi_u", "chained_cpi_u"]}
        forecastRegion={{ from: preliminary[0].period, to: last.period }}
        marks={[
          { key: "cpi_u", x: last.period, y: last.cpi_u, label: `CPI-U ${last.cpi_u.toFixed(1)}, ${gap.toFixed(1)} points higher`, colour: series[0].colour, text: CHART_COLOURS.ink, place: "topEnd", near: true },
          { key: "chained", x: last.period, y: last.chained_cpi_u, label: `Chained CPI-U ${last.chained_cpi_u.toFixed(1)}`, colour: series[1].colour, text: CHART_COLOURS.brandText, place: "bottomEnd", far: true },
        ]}
      />
      <LegendBox
        items={[
          ...series.map((s) => ({ key: s.key, label: s.name, colour: s.colour, kind: s.dash ? "dash" : "line", dash: s.dash })),
          { key: "preliminary", label: "Chained CPI-U preliminary (about 12 months)", colour: CHART_COLOURS.axis, kind: "band" },
        ]}
        label={`${card.title} legend`}
      />
    </ChartCard>
  );
}

/**
 * The steps from one year's net income to the next: the family's lines
 * (not the credits inside the federal tax, nor the total) whose whole-dollar
 * amount changes, in their order.
 */
export const familySteps = (rows) =>
  rows.filter((r) => !r.of && !r.total && Math.round(r.to) - Math.round(r.from) !== 0).map((r) => ({ key: r.key, icon: r.icon, label: r.label, change: Math.round(r.to) - Math.round(r.from) }));

/** The Columbus family's net income this year and next: the change, the lines that make it, and what next year's adds up from. */
export function UsExampleFamily({ card }) {
  const file = useHouseholds();
  const [view, setView] = useState("chart");
  const fam = file.rows?.example_family;
  const rows = fam?.rows?.length ? usFamilyRows(fam) : [];
  if (!rows.length) return wait(card, file);
  const years = fam.years.map(String);
  const net = rows.at(-1);
  const netChange = Math.round(net.to) - Math.round(net.from);
  const steps = familySteps(rows);
  const parts = rows.filter((r) => !r.of && !r.total && Math.round(r.to) !== 0).map((r) => ({ key: r.key, label: r.label, value: Math.round(r.to) }));
  const dateText = `Rules for ${years[0]} and ${years[1]}`;
  const csv = () =>
    buildChartCsv({
      title: card.title,
      units: "$ a year, whole dollars; amounts the family pays are negative",
      columns: [
        { key: "part", label: "Part of" },
        { key: "label", label: "Amount" },
        { key: "from", label: years[0], decimals: 0 },
        { key: "to", label: years[1], decimals: 0 },
        { key: "change", label: "Change, $", decimals: 0 },
      ],
      rows: rows.map((r) => ({ ...r, part: r.of ? "Federal income tax" : "", change: r.to - r.from })),
      notes: [`Family: ${fam.label}`],
    });
  return (
    <ChartCard
      id={card.id}
      title={card.title}
      icon={card.icon}
      viewToggle={<ViewToggle value={view} onChange={setView} name={card.title} />}
      download={{ filename: card.id, csv }}
      dates={{ text: dateText, series: [] }}
      foot={<DataTag text={dateText} />}
      info={{
        shows: `What one example family pays and gets this year and next: ${fam.label}.`,
        read: [
          `The first bars are the lines whose amount changes from ${years[0]} to ${years[1]}, each starting where the last ended, from zero; the last bar is their total, the change in net income. Both are on one scale from zero, so nothing is cut off.`,
          `The single bar is the family's ${years[1]} net income: what it receives side by side, what it pays faded over the end, and net income marked where the two leave it.`,
          "The table has every line in both years, including those that are $0 or do not change. Amounts the family receives are positive and amounts it pays are negative, so the lines add up to net income. The indented credits are already counted in the line above them.",
        ],
        how: ["PolicyEngine US calculates each amount for the family under each year's rules, with the same earnings both years, so the change is the rules' alone. Amounts are $ a year, rounded to whole dollars."],
        caveats: [fam.note, "The family is an example; other families' changes differ."],
        sources: [peSource(file.rows)],
      }}
    >
      {view === "table" ? (
        <div className="chart-plot">
          <Breakdown rows={rows} years={years} money={(v) => dollars(Math.round(v))} signed={signedDollars} unit="$ a year" />
        </div>
      ) : (
        <div className="chart-plot family-plot">
          <FamilyFacts facts={familyFacts(fam.label)} />
          <Answer value={signedDollars(netChange)}>
            a year in net income: {dollars(net.from)} in {years[0]}, {dollars(net.to)} in {years[1]}
          </Answer>
          {steps.length > 0 && (
            <Part title="What changes" icon="bars" note={`$ a year, ${years[1]} against ${years[0]}`}>
              <Waterfall steps={steps} total={{ label: "Net income", change: netChange }} signed={signedDollars} />
            </Part>
          )}
          <Part title={`How ${years[1]}'s net income adds up`} icon="wallet" note="$ a year">
            <AddsUpBar
              parts={parts}
              total={{ label: "Net income", value: Math.round(net.to) }}
              money={dollars}
              label={`${years[1]}: ${parts.map((p) => `${p.label} ${signedDollars(p.value)}`).join(", ")}; net income ${dollars(net.to)}`}
            />
          </Part>
        </div>
      )}
    </ChartCard>
  );
}

/** "average of 2025-12 to 2026-11" → "Data through November 2026": the prices' last month. */
function pricesThrough(latest) {
  const end = String(latest ?? "").match(/(\d{4}-\d{2})\s*$/);
  return end ? `Data through ${formatPeriod(end[1])}` : null;
}

/** A dollar amount to 3 significant figures, for "about": 12,345.6 → 12,300; 9.876 → 9.88. */
export const threeFigures = (v) => (v == null || !Number.isFinite(v) ? v : Number(v.toPrecision(3)));

const FILINGS = [
  { value: "single", label: "Single" },
  { value: "joint", label: "Joint" },
];

/** Each amount the law fixed in dollars: what it is, what it would be had it risen with CPI-U, and the value lost. */
export function FrozenThresholds({ card }) {
  const file = useFrozen();
  const d = file.rows;
  const [view, setView] = useState("chart");
  const [filing, setFiling] = useState("single");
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
  const { tax, wage } = frozenRows(d.thresholds);
  const lead = tax[0] ?? wage[0];
  const first = lead.amounts[0];
  const money = (v, r) => dollars(v, r.nominal < 100 ? 2 : 0);
  const about = (v, r) => `about ${money(threeFigures(v), r)}`;
  const byFiling = (r) => r.amounts.find((x) => x.filing === filing) ?? r.amounts.find((x) => x.filing === "all") ?? r.amounts[0];
  const hasFilings = d.thresholds.some((t) => t.amounts.some((x) => x.filing === "single" || x.filing === "joint"));
  const barRows = (list) =>
    list.map((r) => {
      const x = byFiling(r);
      return { key: r.id, icon: r.icon, name: r.name, since: r.since, law: money(x.nominal, x), kept: about(x.indexed, x), left: 100 - r.loss, lostText: `${pct(r.loss, 0)} lost` };
    });
  const through = pricesThrough(d.prices?.latest);
  const csv = () =>
    buildChartCsv({
      title: card.title,
      units: "$; percent",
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
      summary="The law sets these amounts in dollars and does not raise them with prices. As prices rise, each is worth less, so a tax threshold reaches people whose incomes have only kept up with prices."
      viewToggle={<ViewToggle value={view} onChange={setView} name={card.title} />}
      controls={
        view === "chart" && hasFilings ? (
          <Segmented group={{ label: "Filing", value: filing, onChange: setFiling, options: FILINGS }} inSummary={false} />
        ) : null
      }
      download={{ filename: card.id, csv }}
      dates={{ text: through, series: ["cpi"] }}
      info={{
        shows: card.line,
        read: [
          "Each bar's full length is what the amount would be had it risen with prices since it was set; the filled part is the amount the law still sets, the value left. A tax threshold that stays fixed applies to more people as incomes rise with prices, without any change in the law.",
          hasFilings ? "Single and Joint switch the amounts for single filers and married couples filing jointly; the share lost is the same for both. An amount with one figure for everyone shows under either." : null,
          "The amounts had they kept up are rounded to 3 significant figures, so they read “about”; the table and the CSV have them exact.",
        ],
        how: [`Prices: ${d.prices?.measure}, ${d.prices?.latest} against the ${d.prices?.set_year_basis}.`, "The minimum wage is not a tax threshold, but it is the other large dollar amount the law leaves fixed, so it is shown for comparison."],
        caveats: ["Most federal tax amounts rise with chained CPI-U each year; these do not.", d.counts?.status !== "ok" ? "How many more people these fixed amounts reach is not estimated yet." : null],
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
        <div className="chart-plot figure-card-plot">
          <Answer value={money(first.nominal, first)}>
            {lead.name[0].toLowerCase() + lead.name.slice(1)}, unchanged since {lead.since}. Had the amount kept up with prices, it would be {about(first.indexed, first)}
          </Answer>
          <FrozenBars
            headings={{ name: hasFilings ? `Limit; amounts for ${filing === "joint" ? "married couples filing jointly" : "single filers"} where they differ` : "Limit", law: "By law", kept: "Had it kept up with prices", lost: "Value left (filled) and lost", lostShort: "Lost" }}
            groups={[
              {
                key: "tax",
                title: (
                  <h4 className="answer-part-title">
                    <TitleIcon name="calculator" size={15} className="answer-part-icon" />
                    Tax amounts fixed in dollars
                  </h4>
                ),
                rows: barRows(tax),
              },
              ...(wage.length
                ? [
                    {
                      key: "wage",
                      title: (
                        <h4 className="answer-part-title">
                          <TitleIcon name="briefcase" size={15} className="answer-part-icon" />
                          Also fixed in dollars
                          <span className="answer-part-note">not a tax amount</span>
                        </h4>
                      ),
                      rows: barRows(wage),
                    },
                  ]
                : []),
            ]}
          />
        </div>
      )}
    </ChartCard>
  );
}

/** Extra tax units caught by the frozen thresholds: nothing until the policyengine-us microsimulation has run. */
export function FrozenCounts({ card }) {
  const file = useFrozen();
  const counts = file.rows?.counts;
  if (file.status !== "ready") return wait(card, file);
  // Until it has, the card above says so in a line
  if (counts?.status !== "ok") return null;
  return (
    <FigureCard
      id={card.id}
      title={card.title}
      icon={card.icon}
      items={(counts.items ?? []).map((i) => ({ key: i.id, label: i.label, value: i.value != null ? `${(i.value / 1e6).toFixed(1)} million` : "—" }))}
      info={{ shows: card.line, how: ["The number with the law as it is, less the number if each threshold had risen with CPI-U from the year it was set."], caveats: ["PolicyEngine estimates from survey data calibrated to official totals; IRS and SSA counts differ."], sources: [peSource(file.rows)] }}
    />
  );
}
