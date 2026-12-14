import { useState } from "react";
import { Bar, BarChart, CartesianGrid, Cell, ComposedChart, Customized, Line, ReferenceLine, ResponsiveContainer, XAxis, YAxis } from "recharts";
import ChartCard from "../ChartCard";
import ViewToggle from "../ViewToggle";
import { ChartRows, HistoryChart, lineLegendItems } from "../charts/HistoryChart";
import { Tooltip } from "../ViewportTooltip";
import { TOOLTIP_PROPS } from "../ChartTooltip";
import CardFoot from "./CardFoot";
import CardState from "./CardState";
import FigureCard from "./FigureCard";
import useDataFile from "../../hooks/useDataFile";
import useElementWidth from "../../hooks/useElementWidth";
import ChartUnitLabel, { UNIT_LABEL_TOP_MARGIN } from "../../utils/ChartUnitLabel";
import { FILES, PARSE } from "../../utils/dataContract";
import { buildChartCsv } from "../../utils/chartCsv";
import { AXIS_LINE, CHART_COLOURS, GRID_PROPS, SERIES_COLOURS, TICK_STYLE, fittedAxis, useNarrowViewport } from "../../utils/chartTheme";
import { formatPeriod, observationLabel } from "../../utils/periods";
import { formatValue } from "../../utils/values";

/** The uprating states (PLAN.md section 7), in words. */
export const STATE_TEXT = {
  inputs_pending: "Inputs pending",
  input_known: "Input known",
  announced: "Announced",
  in_force: "In force",
};

const pct = (v) => formatValue(v, "percent");
const pounds = (v, unit) => {
  if (v == null) return "—";
  const text = `£${Number(v).toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  return unit === "gbp_week" ? `${text} a week` : unit === "gbp_month" ? `${text} a month` : unit === "gbp_year" ? `${text} a year` : text;
};

const PE_SOURCE = (hh) => ({
  label: `PolicyEngine UK${hh?.policyengine?.policyengine_uk ? ` ${hh.policyengine.policyengine_uk}` : ""}, household simulation`,
  href: "https://policyengine.org/uk",
});

/** Read households.json; a card for each part, or its waiting state. */
function useHouseholds() {
  return useDataFile(FILES.households, PARSE.households);
}

/** "2027" as "April 2027"; anything else as a period. */
const aprilText = (april, fallback) => (april == null ? fallback : /^\d{4}$/.test(String(april)) ? `April ${april}` : formatPeriod(april));

const wait = (card, file) => <CardState title={card.title} status={file.status === "ready" ? "missing" : file.status} line={card.line} />;

/** September CPI and the April uprating it sets (PLAN.md section 7a). */
export function UpratingNow({ card }) {
  const file = useHouseholds();
  const u = file.rows?.benefit_uprating;
  if (!u?.september_cpi) return wait(card, file);
  const cpi = u.september_cpi;
  const april = aprilText(u.april, "next April");
  const items = [
    { key: "cpi", label: `CPI, 12 months to ${observationLabel(cpi)}`, value: pct(cpi.value), sub: cpi.published ? `Published ${cpi.published}` : undefined },
    { key: "uprating", label: `Uprating from ${april}`, value: pct(u.uprating ?? cpi.value), sub: "Most working-age and disability benefits" },
  ];
  const others = u.not_cpi ?? [];
  // The next input: the following September's CPI, published each October
  const nextYear = /^\d{4}$/.test(String(u.april ?? "")) ? Number(u.april) : null;
  const nextInput = nextYear
    ? `Next input: September ${nextYear} CPI, published in October ${nextYear}. It sets the rise from April ${nextYear + 1}.`
    : null;
  const checks = u.dwp_comparison?.items ?? [];
  const matched = checks.filter((c) => c.matches).length;
  const differ = checks.filter((c) => !c.matches && c.dwp != null && c.policyengine != null);
  return (
    <FigureCard
      id={card.id}
      title={card.title}
      subtitle="By convention most working-age and disability benefits rise each April by the CPI rate for the September before. Some do not."
      summary={`September's CPI rate of ${pct(cpi.value)} sets the rise in most benefits from ${april}.`}
      badge={STATE_TEXT[u.state] ?? u.state}
      items={items}
      foot={<CardFoot text={`Data through ${observationLabel(cpi)}`} />}
      info={{
        shows: card.line,
        how: ["The Department for Work and Pensions reviews benefit rates each autumn under the Social Security Administration Act 1992."],
        caveats: others.length ? [] : ["Benefits that do not rise with CPI are listed under the figures when the data names them."],
        sources: [{ label: "DWP, benefit and pension rates", href: "https://www.gov.uk/government/publications/benefit-and-pension-rates-2027-to-2028" }, PE_SOURCE(file.rows)],
      }}
    >
      {others.length > 0 && (
        <ul className="figure-notes">
          {others.map((o) => (
            <li key={o.benefit}>
              {o.text ? (
                <>
                  {o.benefit}: {o.text}
                  {o.citation ? (
                    <>
                      {" "}
                      ({o.href ? <a href={o.href}>{o.citation}</a> : o.citation})
                    </>
                  ) : null}
                </>
              ) : (
                <>
                  {o.benefit}: {pounds(o.from, o.unit)} to {pounds(o.to, o.unit)} ({pct(o.change)}), not the CPI rate
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      {nextInput && <p className="figure-next">{nextInput}</p>}
      {checks.length > 0 && (
        <p className="figure-next">
          PolicyEngine UK&apos;s {u.dwp_comparison.year ?? ""} rates match DWP&apos;s published rates for {matched} of {checks.length} amounts checked.
          {differ.map((c) => ` ${c.label}: DWP ${pounds(c.dwp, "gbp")}, PolicyEngine ${pounds(c.policyengine, "gbp")}.`).join("")}
        </p>
      )}
    </FigureCard>
  );
}

/** The rises the history card draws against September CPI, when the file gives them. */
const RISES = [
  { key: "uc_standard_allowance", name: "Universal Credit standard allowance" },
  { key: "basic_state_pension", name: "Basic State Pension" },
];

/** "2027 (proposed)" for a year whose rates DWP has proposed but are not in force yet. */
const aprilLabel = (h) => (h.proposed ? `${h.year} (proposed)` : h.year);

/**
 * In how many years a rise matched September CPI (within 0.05 points), was
 * frozen at 0% while CPI was not, or was above or below it.
 */
export function riseCounts(history, key) {
  const both = history.filter((h) => h[key] != null && h.september_cpi != null);
  const same = both.filter((h) => Math.abs(h[key] - h.september_cpi) < 0.05);
  const frozen = both.filter((h) => h[key] === 0 && Math.abs(h.september_cpi) >= 0.05);
  const above = both.filter((h) => h[key] !== 0 && h[key] - h.september_cpi >= 0.05);
  return { n: both.length, same, frozen, above, first: both[0]?.year ?? null };
}

const yearList = (rows) => {
  const years = rows.map((h) => h.year);
  if (years.length > 2 && years.every((y, i) => i === 0 || Number(y) === Number(years[i - 1]) + 1)) return `${years[0]} to ${years.at(-1)}`;
  return years.length > 1 ? `${years.slice(0, -1).join(", ")} and ${years.at(-1)}` : years[0];
};

/** September CPI against the actual April rises, each year (PLAN.md section 7a). */
export function UpratingHistory({ card }) {
  const file = useHouseholds();
  const [view, setView] = useState("chart");
  const history = file.rows?.benefit_uprating?.history ?? [];
  if (!history.length) return wait(card, file);
  const rises = RISES.filter((r) => history.some((h) => h[r.key] != null));
  // The rises as bars (teal, light blue); September CPI as a dark line
  // with a dot each year, so the comparison reads at a glance
  const RISE_COLOURS = [SERIES_COLOURS[0], SERIES_COLOURS[2]];
  const series = [
    { key: "september_cpi", name: "September CPI", colour: CHART_COLOURS.ink, type: "line" },
    ...rises.map((r, i) => ({ ...r, colour: RISE_COLOURS[i] })),
  ];
  const axis = fittedAxis(history.flatMap((h) => series.map((s) => h[s.key])));
  const withCpi = history.filter((h) => h.september_cpi != null);
  const low = withCpi.reduce((a, h) => (h.september_cpi < a.september_cpi ? h : a), withCpi[0]);
  const high = withCpi.reduce((a, h) => (h.september_cpi > a.september_cpi ? h : a), withCpi[0]);
  const uc = rises.some((r) => r.key === "uc_standard_allowance") ? riseCounts(history, "uc_standard_allowance") : null;
  const summary = uc?.n
    ? [
        `The Universal Credit standard allowance rose by September CPI in ${uc.same.length} of the ${uc.n} years from April ${uc.first}.`,
        uc.frozen.length ? `It was frozen in ${yearList(uc.frozen)}` : null,
        uc.above.length ? `${uc.frozen.length ? "and" : "It"} rose by more than CPI in ${yearList(uc.above)}.` : uc.frozen.length ? "." : null,
      ]
        .filter(Boolean)
        .join(" ")
        .replace(" .", ".")
    : `The September CPI rate behind each April's uprating ranged from ${pct(low.september_cpi)} (April ${low.year}) to ${pct(high.september_cpi)} (April ${high.year}).`;
  // One note per distinct reason, with the years it covers
  const notes = new Map();
  for (const h of history) {
    if (!h.note) continue;
    const entry = notes.get(h.note) ?? { note: h.note, citation: h.citation, years: [] };
    entry.years.push(h);
    notes.set(h.note, entry);
  }
  const proposed = history.filter((h) => h.proposed);
  const latest = history.at(-1);
  const columns = [
    { key: "year", label: "April", format: (_, h) => aprilLabel(h) },
    { key: "september_cpi", label: "September CPI", format: pct },
    { key: "uc_standard_allowance", label: "UC standard allowance", format: pct },
    { key: "uc_child_element", label: "UC child element", format: pct },
    { key: "basic_state_pension", label: "Basic State Pension", format: pct },
    { key: "new_state_pension", label: "New State Pension", format: pct },
    { key: "note", label: "Note", format: (v) => v ?? "" },
  ].filter((c) => c.key === "year" || c.key === "note" ? history.some((h) => c.key === "year" || h.note) : history.some((h) => h[c.key] != null));
  const csv = () =>
    buildChartCsv({
      title: card.title,
      units: "Per cent",
      columns: [
        { key: "april", label: "April" },
        ...columns.filter((c) => c.key !== "year" && c.key !== "note").map((c) => ({ key: c.key, label: c.label, decimals: 2 })),
        { key: "basis", label: "Rates" },
        { key: "note", label: "Note" },
      ],
      rows: history.map((h) => ({ ...h, april: h.year })),
    });
  return (
    <ChartCard
      id={card.id}
      title={card.title}
      subtitle="September CPI against the actual April rise in the Universal Credit standard allowance and the basic State Pension. Most working-age benefits follow CPI; some years they did not."
      summary={summary}
      viewToggle={<ViewToggle value={view} onChange={setView} name={card.title} />}
      download={{ filename: card.id, csv, legendItems: series.map((s) => ({ label: s.name, color: s.colour, ...(s.type ? { type: s.type } : {}) })) }}
      foot={<CardFoot text={latest?.september_cpi_period ? `Data through ${formatPeriod(latest.september_cpi_period)}` : null} />}
      info={{
        shows: card.line,
        how: [
          "Each rise is the change in the April rate on the April before, from PolicyEngine UK's parameters (the rates in force).",
          proposed.length ? `${yearList(proposed)}: DWP's proposed rates, not yet in force.` : null,
        ].filter(Boolean),
        caveats: [...notes.values()].map((n) => `${yearList(n.years)}: ${n.note}`),
        sources: [
          ...[...notes.values()].filter((n) => n.citation?.url).map((n) => ({ label: n.citation.title, href: n.citation.url })),
          { label: "DWP, benefit and pension rates", href: "https://www.gov.uk/government/collections/benefit-and-pension-rates" },
          PE_SOURCE(file.rows),
        ],
      }}
    >
      {view === "table" ? (
        <SimpleTable rows={history} columns={columns} />
      ) : (
        <UpratingBars history={history} series={series} axis={axis} />
      )}
    </ChartCard>
  );
}

/**
 * Each April's actual rises as bars and September CPI as a dark line with
 * a dot each year. The years' notes are in the table view and "About this
 * chart"; the tooltip names a year's note and whether its rates are
 * proposed.
 */
function UpratingBars({ history, series, axis }) {
  const narrow = useNarrowViewport();
  const [ref, width] = useElementWidth();
  const every = width ? Math.max(1, Math.ceil((history.length * 40) / Math.max(1, width - 60))) : narrow ? 2 : 1;
  const bars = series.filter((s) => s.type !== "line");
  const line = series.find((s) => s.type === "line");
  return (
    <ChartRows plotRef={ref} height={narrow ? 260 : 340} legendItems={series.map((s) => ({ label: s.name, color: s.colour, ...(s.type ? { type: s.type } : {}) }))}>
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={history} margin={{ top: UNIT_LABEL_TOP_MARGIN, right: 16, left: 0, bottom: 0 }} barGap={2} barCategoryGap="22%">
          <CartesianGrid {...GRID_PROPS} />
          <XAxis dataKey="year" tick={TICK_STYLE} axisLine={AXIS_LINE} tickLine={false} interval={every - 1} />
          <YAxis domain={axis.domain} ticks={axis.ticks} tickFormatter={(v) => `${v}%`} tick={TICK_STYLE} axisLine={false} tickLine={false} width={48} />
          <ReferenceLine y={0} stroke={CHART_COLOURS.axis} />
          <Tooltip
            {...TOOLTIP_PROPS}
            content={({ active, payload, label }) => {
              if (!active || !payload?.length) return null;
              const h = payload[0].payload;
              return (
                <div className="chart-tooltip">
                  <p className="chart-tooltip-label">
                    April {label}
                    {h.proposed ? " (proposed rates)" : ""}
                  </p>
                  {series.map((s) => (
                    <div key={s.key} className="chart-tooltip-row">
                      <span className="chart-tooltip-swatch" style={{ background: s.colour }} />
                      <span>
                        {s.name}: {pct(h[s.key])}
                      </span>
                    </div>
                  ))}
                  {h.note && <p className="chart-tooltip-note">{h.note}</p>}
                </div>
              );
            }}
          />
          {bars.map((s) => (
            <Bar key={s.key} dataKey={s.key} name={s.name} fill={s.colour} isAnimationActive={false} maxBarSize={22}>
              {history.map((h) => (
                <Cell key={h.year} fillOpacity={h.proposed ? 0.55 : 1} />
              ))}
            </Bar>
          ))}
          {line && (
            <Line
              dataKey={line.key}
              name={line.name}
              stroke={line.colour}
              strokeWidth={2}
              dot={{ r: 3.5, fill: line.colour, stroke: CHART_COLOURS.surface, strokeWidth: 1 }}
              activeDot={{ r: 5 }}
              isAnimationActive={false}
            />
          )}
          <Customized component={<ChartUnitLabel text="Per cent" horizontal />} />
        </ComposedChart>
      </ResponsiveContainer>
    </ChartRows>
  );
}

/** The example family's amounts this year and next (PLAN.md section 7a). */
export function ExampleFamily({ card }) {
  const file = useHouseholds();
  const family = file.rows?.benefit_uprating?.example_family;
  if (!family?.rows?.length) return wait(card, file);
  const years = family.years ?? ["This year", "Next year"];
  const net = family.rows.find((r) => /net income/i.test(r.item));
  const allYear = family.rows.every((r) => r.unit === "gbp_year");
  const lha = family.lha;
  const csv = () =>
    buildChartCsv({
      title: card.title,
      units: "£",
      columns: [{ key: "item", label: "Amount" }, ...years.map((y, i) => ({ key: `y${i}`, label: y, decimals: 2 }))],
      rows: family.rows.map((r) => ({ item: r.item, ...Object.fromEntries(years.map((_, i) => [`y${i}`, r.values?.[i]])) })),
    });
  return (
    <ChartCard
      id={card.id}
      title={card.title}
      subtitle={family.description}
      summary={
        net?.values?.length >= 2
          ? `The family's net income is ${pounds(net.values[1], net.unit)} in ${years[1]}, against ${pounds(net.values[0], net.unit)} in ${years[0]}.`
          : null
      }
      download={{ filename: card.id, csv }}
      foot={<CardFoot text={years.length ? `Data through ${years.at(-1)} rates` : null} />}
      info={{
        shows: card.line,
        how: ["PolicyEngine UK calculates each amount for the family under each year's rules. Amounts are £ a year."],
        caveats: family.note ? [family.note] : [],
        sources: [
          PE_SOURCE(file.rows),
          ...(lha?.source ? [{ label: "DWP, Universal Credit Local Housing Allowance rates", href: lha.source }] : []),
          ...(lha?.caveat?.url ? [{ label: lha.caveat.title ?? "Local Housing Allowance freeze", href: lha.caveat.url }] : []),
        ],
      }}
    >
      <div className="chart-plot family-plot">
      <div className="ls-table-wrapper">
        <table className="ls-table">
          <thead>
            <tr>
              <th scope="col">{allYear ? "Amount, £ a year" : "Amount"}</th>
              {years.map((y) => (
                <th key={y} scope="col">
                  {y}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {family.rows.map((r) => (
              <tr key={r.item}>
                <th scope="row">{r.item}</th>
                {years.map((y, i) => (
                  <td key={y}>{pounds(r.values?.[i], allYear ? undefined : r.unit)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {lha?.cap != null && (
        <div className="family-lha">
          <ul className="figure-notes">
            <li>
              Local Housing Allowance cap{lha.area ? ` (${[lha.area, lha.category].filter(Boolean).join(", ")}${lha.year ? `, ${lha.year}` : ""})` : ""}: {pounds(lha.cap, "gbp_month")}
            </li>
            {lha.rent != null && <li>Rent: {pounds(lha.rent, "gbp_month")}</li>}
            {lha.uncovered != null && <li>Rent above the cap, not covered by Universal Credit: {pounds(lha.uncovered, "gbp_month")}</li>}
          </ul>
          {lha.caveat && (
            <p className="figure-next">
              {lha.caveat.text}
              {lha.caveat.url ? (
                <>
                  {" "}
                  <a href={lha.caveat.url} target="_blank" rel="noreferrer">
                    {lha.caveat.title ?? "Source"}
                  </a>
                </>
              ) : null}
            </p>
          )}
        </div>
      )}
      </div>
    </ChartCard>
  );
}

/** This April's State Pension rise under the triple lock (PLAN.md section 7b). */
export function TripleLockNow({ card }) {
  const file = useHouseholds();
  const t = file.rows?.triple_lock;
  if (!t?.rise && t?.rise !== 0) return wait(card, file);
  const april = aprilText(t.april, "April");
  const setBy = { earnings: "earnings growth", cpi: "September CPI", floor: "the 2.5% floor" }[t.set_by] ?? t.set_by;
  const items = [
    { key: "rise", label: `Rise from ${april}`, value: pct(t.rise), sub: setBy ? `Set by ${setBy}` : undefined },
    { key: "weekly", label: "Full new State Pension", value: t.weekly ? `${pounds(t.weekly.to, "gbp")}` : "—", sub: t.weekly ? `A week, up from ${pounds(t.weekly.from, "gbp")}` : undefined },
  ];
  const inputs = [
    { key: "earnings", label: "Earnings growth", value: t.earnings?.value, when: t.earnings ? t.earnings.label ?? observationLabel(t.earnings) : null },
    { key: "cpi", label: "September CPI", value: t.cpi?.value, when: t.cpi ? observationLabel(t.cpi) : null },
    { key: "floor", label: "Floor", value: t.floor ?? 2.5, when: null },
  ];
  const next = t.next;
  return (
    <FigureCard
      id={card.id}
      title={card.title}
      subtitle="The State Pension rises each April by the highest of earnings growth, September CPI and 2.5%."
      summary={`The new and basic State Pension rise by ${pct(t.rise)} from ${april}, the highest of the three inputs.`}
      badge={STATE_TEXT[t.state] ?? t.state}
      items={items}
      foot={<CardFoot text={t.cpi?.period ? `Data through ${formatPeriod(t.cpi.period)}` : null} />}
      info={{
        shows: card.line,
        how: [
          "Earnings: average weekly earnings growth, total pay, 3-month average on a year earlier, for May to July, as published in ONS's October release. DWP uses these figures.",
          "CPI: the 12-month rate for September, as first published in October.",
        ],
        caveats: ["The rise uses each input as published at the time; later revisions do not change it."],
        sources: [{ label: "DWP, benefit and pension rates", href: "https://www.gov.uk/government/publications/benefit-and-pension-rates-2027-to-2028" }, PE_SOURCE(file.rows)],
      }}
    >
      <ul className="figure-notes">
        {inputs.map((i) => (
          <li key={i.key} className={i.key === t.set_by ? "is-deciding" : undefined}>
            {i.label}
            {i.when ? ` (${i.when})` : ""}: {pct(i.value)}
            {i.key === t.set_by ? " — sets the rise" : ""}
          </li>
        ))}
      </ul>
      {next && (
        <p className="figure-next">
          {aprilText(next.april, "The April after")}: {(STATE_TEXT[next.state] ?? next.state ?? "inputs pending").toLowerCase()}.
          {next.projected != null ? ` On the latest readings, not the inputs (earnings ${pct(next.earnings)}, CPI ${pct(next.cpi)}), the rise would be ${pct(next.projected)}.` : ""}
          {/^\d{4}$/.test(String(next.april ?? ""))
            ? ` The inputs are May to July ${Number(next.april) - 1} earnings growth and September ${Number(next.april) - 1} CPI, both published in October ${Number(next.april) - 1}.`
            : ""}
        </p>
      )}
    </FigureCard>
  );
}

/** One bar group per April: 2.5%, September CPI and earnings, the deciding input outlined. */
function TripleLockBars({ history }) {
  const narrow = useNarrowViewport();
  const [ref, width] = useElementWidth();
  // Label every nth April so the years never touch (about 40px a label)
  const every = width ? Math.max(1, Math.ceil((history.length * 40) / Math.max(1, width - 60))) : narrow ? 2 : 1;
  const keys = [
    { key: "floor", name: "2.5% floor", colour: SERIES_COLOURS[4] },
    { key: "cpi", name: "September CPI", colour: SERIES_COLOURS[1] },
    { key: "earnings", name: "Earnings growth", colour: SERIES_COLOURS[0] },
  ];
  const axis = fittedAxis(history.flatMap((h) => keys.map((k) => h[k.key])));
  return (
    <ChartRows plotRef={ref} height={narrow ? 220 : 300} legendItems={[...keys.map((k) => ({ label: k.name, color: k.colour })), { label: "Outlined: the input that set the rise", color: CHART_COLOURS.ink, type: "line" }]}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={history} margin={{ top: UNIT_LABEL_TOP_MARGIN, right: 16, left: 0, bottom: 0 }} barGap={2}>
          <CartesianGrid {...GRID_PROPS} />
          <XAxis dataKey="year" tick={TICK_STYLE} axisLine={AXIS_LINE} tickLine={false} interval={every - 1} />
          <YAxis domain={axis.domain} ticks={axis.ticks} tickFormatter={(v) => `${v}%`} tick={TICK_STYLE} axisLine={false} tickLine={false} width={44} />
          <Tooltip
            {...TOOLTIP_PROPS}
            content={({ active, payload, label }) =>
              active && payload?.length ? (
                <div className="chart-tooltip">
                  <p className="chart-tooltip-label">April {label}</p>
                  {keys.map((k) => (
                    <div key={k.key} className="chart-tooltip-row">
                      <span className="chart-tooltip-swatch" style={{ background: k.colour }} />
                      <span>
                        {k.name}: {pct(payload[0].payload[k.key])}
                        {payload[0].payload.set_by === k.key ? " (set the rise)" : ""}
                      </span>
                    </div>
                  ))}
                </div>
              ) : null
            }
          />
          {keys.map((k) => (
            <Bar key={k.key} dataKey={k.key} name={k.name} fill={k.colour} isAnimationActive={false} maxBarSize={18}>
              {history.map((h) => (
                <Cell key={h.year} stroke={h.set_by === k.key ? CHART_COLOURS.ink : "none"} strokeWidth={h.set_by === k.key ? 2 : 0} />
              ))}
            </Bar>
          ))}
          <Customized component={<ChartUnitLabel text="Per cent" horizontal />} />
        </BarChart>
      </ResponsiveContainer>
    </ChartRows>
  );
}

/** The three inputs each April (PLAN.md section 7b). */
export function TripleLockHistory({ card }) {
  const file = useHouseholds();
  const [view, setView] = useState("chart");
  const history = file.rows?.triple_lock?.history ?? [];
  if (!history.length) return wait(card, file);
  const counts = history.reduce((acc, h) => ({ ...acc, [h.set_by]: (acc[h.set_by] ?? 0) + 1 }), {});
  const csv = () =>
    buildChartCsv({
      title: card.title,
      units: "Per cent",
      columns: [
        { key: "year", label: "April" },
        { key: "floor", label: "Floor", decimals: 1 },
        { key: "cpi", label: "September CPI", decimals: 1 },
        { key: "earnings", label: "Earnings growth", decimals: 1 },
        { key: "rise", label: "Rise", decimals: 1 },
        { key: "set_by", label: "Set by" },
      ],
      rows: history,
    });
  return (
    <ChartCard
      id={card.id}
      title={card.title}
      subtitle="Each input as used for the rise. In some years the government set the rise outside the triple lock."
      summary={`From ${history[0].year} to ${history.at(-1).year}, earnings set the rise ${counts.earnings ?? 0} times, CPI ${counts.cpi ?? 0} times and the 2.5% floor ${counts.floor ?? 0} times.`}
      viewToggle={<ViewToggle value={view} onChange={setView} name={card.title} />}
      download={{ filename: card.id, csv }}
      foot={<CardFoot text={history.length ? `Data through September ${Number(history.at(-1).year) - 1}` : null} />}
      info={{
        shows: card.line,
        caveats: [
          ...(history.some((h) => h.note) ? history.filter((h) => h.note).map((h) => h.note) : ["In 2022 the earnings input was suspended for one year, and the rise followed CPI."]),
          ...(history.some((h) => /^current estimate/i.test(h.basis ?? ""))
            ? ["ONS keeps earlier versions of its figures only from December 2015, so inputs before then are today's estimates, which may differ from the figures used at the time."]
            : []),
        ],
        sources: [PE_SOURCE(file.rows)],
      }}
    >
      {view === "table" ? (
        <SimpleTable
          rows={history}
          columns={[
            { key: "year", label: "April" },
            { key: "floor", label: "Floor", format: pct },
            { key: "cpi", label: "September CPI", format: pct },
            { key: "earnings", label: "Earnings growth", format: pct },
            { key: "rise", label: "Rise", format: pct },
            { key: "set_by", label: "Set by", format: (v) => ({ earnings: "Earnings", cpi: "CPI", floor: "Floor" })[v] ?? v ?? "—" },
          ]}
        />
      ) : (
        <TripleLockBars history={history} />
      )}
    </ChartCard>
  );
}

/** A plain table of rows (a card's table view). */
function SimpleTable({ rows, columns }) {
  return (
    <div className="chart-plot ls-table-wrapper">
      <table className="ls-table">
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
            <tr key={i}>
              {columns.map((c) => (
                <td key={c.key}>{c.format ? c.format(r[c.key], r) : r[c.key] ?? "—"}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Fiscal drag (PLAN.md section 7c): neutral "coming soon" until the Modal job has written its file. */
function useFiscalDrag() {
  return useDataFile(FILES.fiscalDrag, PARSE.fiscalDrag);
}

/**
 * A fiscal drag card without its figures: loading, failed to load, "coming
 * soon" only when the file itself says it is pending, else not published.
 */
const fiscalWait = (card, file) => {
  const pending = file.status === "ready" && file.rows?.status === "pending";
  return (
    <CardState
      title={card.title}
      status={file.status === "ready" ? "missing" : file.status}
      line={pending ? `${card.line} The PolicyEngine UK estimate is coming soon.` : card.line}
    />
  );
};

/** The thresholds against average earnings, 2021-22 = 100. */
export function FiscalDragThresholds({ card }) {
  const file = useFiscalDrag();
  const d = file.rows;
  if (file.status !== "ready" || !d || d.pending || !d.thresholds?.length) return fiscalWait(card, file);
  const series = [
    { key: "personal_allowance", name: "Personal allowance", colour: SERIES_COLOURS[0] },
    { key: "higher_rate", name: "Higher-rate threshold", colour: SERIES_COLOURS[1], dash: "6 3" },
    { key: "earnings_index", name: "Average earnings", colour: SERIES_COLOURS[4], dash: "2 3" },
  ];
  const axis = fittedAxis(d.thresholds.flatMap((r) => series.map((s) => r[s.key])));
  // The latest year's earnings average only the months published so far
  const partial = d.thresholds.filter((r) => r.earnings_index != null && r.earnings_months != null && r.earnings_months < 12);
  return (
    <ChartCard
      id={card.id}
      title={card.title}
      subtitle="Indexed, 2021-22 = 100. PolicyEngine estimates from survey data reweighted to official totals; HMRC's own taxpayer projections differ."
      summary={d.summary ?? null}
      download={{
        filename: card.id,
        legendItems: lineLegendItems(series),
        csv: () =>
          buildChartCsv({
            title: card.title,
            units: "Index, 2021-22 = 100",
            columns: [{ key: "year", label: "Year" }, ...series.map((s) => ({ key: s.key, label: s.name, decimals: 1 })), { key: "earnings_months", label: "Months of earnings data" }],
            rows: d.thresholds,
          }),
      }}
      foot={<CardFoot text={`Data through ${d.thresholds.at(-1).year}`} />}
      info={{ shows: card.line, sources: [{ label: "PolicyEngine UK", href: "https://policyengine.org/uk" }] }}
    >
      <HistoryChart data={d.thresholds} series={series} xKey="year" xFormat={String} yFormat={(v) => String(v)} yLabel="Index, 2021-22 = 100" yDomain={axis.domain} yTicks={axis.ticks} />
      {partial.length > 0 && (
        <p className="figure-next">
          {partial.map((r) => `Average earnings in ${r.year}: partial year, ${r.earnings_months} ${r.earnings_months === 1 ? "month" : "months"}.`).join(" ")}
        </p>
      )}
    </ChartCard>
  );
}

/** Extra taxpayers under frozen thresholds against CPI-uprated ones. */
export function FiscalDragCounts({ card }) {
  const file = useFiscalDrag();
  const d = file.rows;
  if (file.status !== "ready" || !d || d.pending || !d.extra) return fiscalWait(card, file);
  const n = (v) => (v == null ? "—" : `${(v / 1e6).toLocaleString("en-GB", { maximumFractionDigits: 1, minimumFractionDigits: 1 })} million`);
  return (
    <FigureCard
      id={card.id}
      title={card.title}
      subtitle="PolicyEngine estimates from survey data reweighted to official totals; HMRC's own taxpayer projections differ."
      summary={`In ${d.tax_year ?? "this tax year"}, frozen thresholds mean ${n(d.extra.taxpayers)} more income taxpayers and ${n(d.extra.higher_rate_taxpayers)} more higher-rate taxpayers than if thresholds had risen with CPI since 2021-22.`}
      items={[
        { key: "taxpayers", label: "Extra income taxpayers", value: n(d.extra.taxpayers) },
        { key: "higher", label: "Extra higher-rate taxpayers", value: n(d.extra.higher_rate_taxpayers) },
      ]}
      foot={<CardFoot text={d.tax_year ? `Data through ${d.tax_year}` : null} />}
      info={{ shows: card.line, sources: [{ label: "PolicyEngine UK", href: "https://policyengine.org/uk" }] }}
    />
  );
}
