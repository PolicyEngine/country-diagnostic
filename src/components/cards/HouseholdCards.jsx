import { useState } from "react";
import { CartesianGrid, Line, LineChart, ReferenceArea, ReferenceDot, ReferenceLine, ResponsiveContainer, XAxis, YAxis } from "recharts";
import ChartCard from "../ChartCard";
import ViewToggle from "../ViewToggle";
import { Segmented } from "../ControlBar";
import LegendBox from "../legend/LegendBox";
import { ChartRows, HistoryChart, lineAxis } from "../charts/HistoryChart";
import { Tooltip } from "../ViewportTooltip";
import { TOOLTIP_PROPS } from "../ChartTooltip";
import CardState from "./CardState";
import FigureCard from "./FigureCard";
import { Answer, Breakdown, MoneyRows, Part, QuietNote, StatusTag } from "./households/Answer";
import TitleIcon from "../TitleIcon";
import { CountedLists, FamilyFacts, RentCap } from "./households/HouseholdVisuals";
import { BreakdownDisclosure, MoneyTiles, NetWaterfall, NextChip, PensionTicket, TripleRace, UcStaircase } from "./households/UkVisuals";
import { Banknote, Calculator, ChartBarBig, ShoppingCart, TrendingUp, Wallet } from "lucide-react";
import { change, exampleHouseholds, familyFacts, familySteps, frozenRuns, publishedCheckText, ratePounds, signedPounds, suspendedInputs, ucUplift, ukFamilyRows, upratingSentence, wholeLines, wholePounds, yearsText } from "./households/householdData";
import useDataFile from "../../hooks/useDataFile";
import useElementWidth from "../../hooks/useElementWidth";
import { FILES, PARSE } from "../../utils/dataContract";
import { buildChartCsv } from "../../utils/chartCsv";
import { AXIS_LINE, CHART_COLOURS, GRID_PROPS, LINE_STYLE, SERIES_COLOURS, PHONE_QUERY, TICK_STYLE, axisWidth, fittedAxis, tickTextWidth, useNarrowViewport, useViewportMatch } from "../../utils/chartTheme";
import { formatPeriod, observationLabel } from "../../utils/periods";
import { formatValue } from "../../utils/values";
import "./cards.css";

export { riseCounts } from "./households/householdData";

/** The uprating states (PLAN.md section 7) as status tags. */
const STATUS = {
  inputs_pending: { kind: "waiting", text: "Not known yet" },
  input_known: { kind: "computed", text: "Set by published figures" },
  announced: { kind: "done", text: "Announced" },
  in_force: { kind: "done", text: "In force" },
};
const statusOf = (state, href) => (STATUS[state] ? { ...STATUS[state], href: state === "announced" ? href : undefined } : null);

const pct = (v) => formatValue(v, "percent");
// A y axis as wide as its widest tick (the unit is in the ticks)
const yWidth = (ticks, format) => axisWidth(ticks?.length ? ticks : [0], format, { title: false }) + 12;
// "+£18.31": a change between two rates
const ratePence = (v) => `${v < 0 ? "−" : "+"}${ratePounds(Math.abs(Math.round(v * 100) / 100))}`;
// "−£1,578": an amount paid
const wholeSigned = (v) => (v < 0 ? `−${wholePounds(-v)}` : wholePounds(v));
const pctTick = (v) => `${v}%`;

const PE_SOURCE = (hh) => ({
  label: `PolicyEngine UK${hh?.policyengine?.policyengine_uk ? ` ${hh.policyengine.policyengine_uk}` : ""}, household simulation`,
  href: "https://policyengine.org/uk",
});
const DWP_RATES = { label: "DWP, benefit and pension rates", href: "https://www.gov.uk/government/publications/benefit-and-pension-rates-2027-to-2028" };

/** Read households.json; a card for each part, or its waiting state. */
function useHouseholds() {
  return useDataFile(FILES.households, PARSE.households);
}

/** "2027" as "April 2027"; anything else as a period. */
const aprilText = (april, fallback) => (april == null ? fallback : /^\d{4}$/.test(String(april)) ? `April ${april}` : formatPeriod(april));

const wait = (card, file) => <CardState title={card.title} icon={card.icon} status={file.status === "ready" ? "missing" : file.status} line={card.line} />;

/** A link in About this chart. */
const Link = ({ href, children }) => (
  <a href={href} target="_blank" rel="noreferrer">
    {children}
  </a>
);

// What a published rate is, from its DWP label: its icon and the period it is for
const RATE_TILES = [
  { id: "uc_sa_single_old", path: "SINGLE_OLD", icon: "user", label: "UC standard allowance, single 25 or over" },
  { id: "uc_sa_couple_old", path: "COUPLE_OLD", icon: "users", label: "UC standard allowance, couple, one or both 25 or over" },
  { id: "uc_child", icon: "baby", label: "UC child element", rise: "uc_child_element" },
  { id: "child_benefit_eldest", icon: "handHeart", label: "Child Benefit, eldest or only child" },
  { id: "pc_smg_single", icon: "armchair", label: "Pension Credit, single" },
];

/**
 * The benefit rates to show as tiles: those in DWP's published list in
 * households.json, each with last year's amount where the file has it
 * (the Universal Credit Act paths), else the new rate alone. The single
 * 25-or-over standard allowance carries the Act's staircase.
 */
export function upratingTiles(u, { year, fiscal, cpi }) {
  const items = new Map((u.dwp_comparison?.items ?? []).map((i) => [i.id, i]));
  const prevFiscal = year ? `${year - 1}-${String(year).slice(2)}` : null;
  const e = u.uc_explanation;
  const histRow = (u.history ?? []).find((h) => Number(h.year) === year);
  return RATE_TILES.map((t) => {
    const item = items.get(t.id);
    if (!item?.dwp && item?.dwp !== 0) return null;
    const unit = /monthly/i.test(item.label) ? "a month" : /weekly/i.test(item.label) ? "a week" : "";
    const path = t.path ? u.uc_paths?.[t.path] ?? [] : [];
    const prev = path.find((p) => p.year === prevFiscal)?.amount ?? null;
    const risePct = prev ? Math.round((item.dwp / prev - 1) * 1000) / 10 : t.rise ? histRow?.[t.rise] ?? null : null;
    const staircase = t.id === "uc_sa_single_old" && e?.start != null && e.after != null && e.year === fiscal;
    const way = risePct == null || cpi == null ? null : Math.abs(risePct - cpi) < 0.05 ? "with CPI" : risePct > cpi ? "above CPI" : "below CPI";
    return {
      key: t.id,
      icon: t.icon,
      label: t.label,
      csvLabel: item.label,
      value: item.dwp,
      unit,
      to: ratePounds(item.dwp),
      from: prev != null ? ratePounds(prev) : null,
      change: prev != null ? ratePence(item.dwp - prev) : risePct != null ? formatValue(risePct, "percent", { plus: true }) : null,
      tag: [prev != null && risePct != null ? formatValue(risePct, "percent", { plus: true }) : null, prev != null ? way : null, /provisional/i.test(item.label) ? "provisional" : null].filter(Boolean).join(", ") || null,
      children: staircase ? (
        <UcStaircase
          start={e.start}
          afterCpi={e.after_cpi}
          after={e.after}
          before={e.before}
          cpi={e.cpi}
          uplift={e.uplift}
          money={ratePounds}
          years={[e.prev_year ?? prevFiscal, e.year]}
          why={
            e.prev_uplift != null
              ? `Under the Universal Credit Act 2025 each year starts from last year's amount before its uplift: ${ratePounds(e.before)} in ${e.prev_year} included a ${pct(e.prev_uplift)} uplift, so the start is ${ratePounds(e.start)}.`
              : null
          }
        />
      ) : null,
    };
  }).filter(Boolean);
}

/**
 * September CPI and the April uprating it sets (PLAN.md section 7a): the
 * CPI rate, an arrow, the rise from April, and a chip for the Universal
 * Credit standard allowance's own rise. How the rules work and how
 * PolicyEngine's rates are checked against DWP's are in About this chart.
 */
export function UpratingNow({ card }) {
  const file = useHouseholds();
  const u = file.rows?.benefit_uprating;
  if (!u?.september_cpi) return wait(card, file);
  const cpi = u.september_cpi;
  const cpiWhen = observationLabel(cpi);
  const april = aprilText(u.april, "next April");
  const rise = u.uprating ?? cpi.value;
  const uc = ucUplift(u);
  const year = /^\d{4}$/.test(String(u.april ?? "")) ? Number(u.april) : null;
  const fiscal = year ? `${year}-${String(year + 1).slice(2)}` : null;
  const checks = u.dwp_comparison?.items ?? [];
  const matched = checks.filter((c) => c.matches).length;
  const differ = checks.filter((c) => !c.matches && c.dwp != null && c.policyengine != null);
  // The Universal Credit Act 2025 rise in the pipeline's own words: for About and the CSV, not the card face
  const ucText = u.uc_explanation?.text ?? null;
  // The allowance's monthly rate this year and next, from the uprating history
  const rates = [year - 1, year].map((y) => (u.history ?? []).find((h) => Number(h.year) === y)?.uc_standard_allowance_monthly ?? null);
  const monthly = rates.every((v) => v != null) ? { from: rates[0], to: rates[1] } : null;
  const status = statusOf(u.state, u.source);
  const tiles = upratingTiles(u, { year, fiscal, cpi: cpi.value });
  const csvUnit = (tile) => `£ ${tile.unit}`.trim();
  const csv = () =>
    buildChartCsv({
      title: card.title,
      units: [...new Set(["Per cent", ...tiles.map(csvUnit), ...(monthly ? ["£ a month"] : [])])].filter(Boolean).join("; "),
      columns: [
        { key: "label", label: "Figure" },
        { key: "unit", label: "Unit" },
        { key: "value", label: "Value", decimals: 2 },
      ],
      rows: [
        { label: `CPI, 12 months to ${cpiWhen}`, unit: "Per cent", value: cpi.value },
        { label: `Rise in most benefits from ${april}`, unit: "Per cent", value: rise },
        ...tiles.map((t) => ({ label: `${t.csvLabel}, ${year}`, unit: csvUnit(t), value: t.value })),
        ...(uc?.uplift != null ? [{ label: `Universal Credit Act 2025 uplift, ${fiscal}`, unit: "Per cent", value: uc.uplift }] : []),
        ...(uc?.rise != null ? [{ label: `Universal Credit standard allowance, rise from ${april}`, unit: "Per cent", value: uc.rise }] : []),
        ...(monthly
          ? [
              { label: `Universal Credit standard allowance, single 25 or over, £ a month, ${year - 1}`, unit: "£ a month", value: monthly.from },
              { label: `Universal Credit standard allowance, single 25 or over, £ a month, ${year}`, unit: "£ a month", value: monthly.to },
            ]
          : []),
      ],
    });
  return (
    <FigureCard
      id={card.id}
      title={card.title}
      icon={card.icon}
      csv={csv}
      dates={{ text: `Data through ${cpiWhen}`, series: [] }}
      info={{
        shows: "The September CPI rate and the rise it sets in most benefits the next April.",
        read: monthly ? [`The bars are the Universal Credit standard allowance for a single person aged 25 or over, a month, in ${year - 1} (grey) and ${year} (teal), from zero.`] : [],
        how: [
          "By convention most working-age and disability benefits rise each April by the CPI rate for the September before, under DWP's annual review (Social Security Administration Act 1992, s.150).",
          ucText,
          uc?.uplift != null ? (
            <>
              Universal Credit standard allowance: under the{" "}
              {uc.href ? <Link href={uc.href}>{uc.citation ?? "Universal Credit Act 2025"}</Link> : uc.citation ?? "Universal Credit Act 2025"}, its CPI-only amount rises by September CPI, then by the
              year&apos;s uplift ({pct(uc.uplift)} in {fiscal}). Each year starts from the CPI-only amount, so the rise on last April&apos;s rate is
              {uc.rise != null ? ` ${pct(uc.rise)}` : " smaller than the two compounded"}
              {uc.rise != null && uc.cpi != null ? `, not ${pct(((1 + uc.cpi / 100) * (1 + uc.uplift / 100) - 1) * 100)}` : ""}.
            </>
          ) : null,
          checks.length
            ? `How it's checked: PolicyEngine UK's ${u.dwp_comparison.year ?? ""} rates match DWP's published rates for ${matched} of ${checks.length} amounts.${differ
                .map((c) => ` ${c.label}: DWP ${ratePounds(c.dwp)}, PolicyEngine ${ratePounds(c.policyengine)}.`)
                .join("")}`
            : null,
        ],
        sources: [
          { label: "DWP, benefit and pension rates", href: u.source ?? DWP_RATES.href },
          ...(uc?.href ? [{ label: uc.citation ?? "Universal Credit Act 2025", href: uc.href }] : []),
          PE_SOURCE(file.rows),
        ],
      }}
    >
      <div className="uk-split is-stacked">
        <div className="uk-hero is-row">
          <span className="answer-value">{pct(rise)}</span>
          <div className="uk-hero-text">
            <p className="uk-hero-line">
              <ShoppingCart size={15} aria-hidden="true" />
              <span>
                Most working-age and disability benefits rise from {april}, set by CPI inflation for {cpiWhen}.
              </span>
            </p>
            <div className="uk-hero-chips">
              {status && (
                <StatusTag kind={status.kind} href={status.href}>
                  {status.text}
                </StatusTag>
              )}
              {year && <NextChip title={`April ${year + 1}: not known yet`} detail={`It depends on the CPI rate for September ${year}, out in October ${year}.`} />}
            </div>
          </div>
        </div>
        {tiles.length > 0 && (
          <section className="uk-side" aria-label="What it means in pounds">
            <h4 className="uk-side-title">
              <Banknote size={15} aria-hidden="true" />
              What it means in pounds
              <span className="answer-part-note">{fiscal ? `${fiscal} rates` : null}</span>
            </h4>
            <MoneyTiles tiles={tiles} years={[String(year - 1), String(year)]} />
          </section>
        )}
      </div>
    </FigureCard>
  );
}

// The rises drawn against September CPI, in three colours that stay apart
const UPRATING_SERIES = [
  { key: "september_cpi", name: "September CPI", colour: SERIES_COLOURS[1] },
  { key: "uc_standard_allowance", name: "UC standard allowance", colour: SERIES_COLOURS[0] },
  { key: "basic_state_pension", name: "Basic State Pension", colour: SERIES_COLOURS[2] },
];

// The years a phone shows before "Show all years"
const PHONE_YEARS = 8;

/** "2027 (proposed)" for a year whose rates DWP has proposed but are not in force yet. */
const aprilLabel = (h) => (h.proposed ? `${h.year} (proposed)` : h.year);

/** September CPI against the actual April rises, each year (PLAN.md section 7a). */
export function UpratingHistory({ card }) {
  const file = useHouseholds();
  const [view, setView] = useState("chart");
  const history = file.rows?.benefit_uprating?.history ?? [];
  if (!history.length) return wait(card, file);
  const series = UPRATING_SERIES.filter((s) => history.some((h) => h[s.key] != null));
  const axis = fittedAxis(history.flatMap((h) => series.map((s) => h[s.key])));
  const runs = frozenRuns(history);
  const summary =
    upratingSentence(history) ??
    `The September CPI rate behind each April's rise ranged from ${pct(Math.min(...history.map((h) => h.september_cpi ?? Infinity)))} to ${pct(Math.max(...history.map((h) => h.september_cpi ?? -Infinity)))}.`;
  // One note per distinct reason, with the years it covers
  const notes = new Map();
  for (const h of history) {
    if (!h.note) continue;
    const entry = notes.get(h.note) ?? { note: h.note, citation: h.citation, years: [] };
    entry.years.push(h.year);
    notes.set(h.note, entry);
  }
  const proposed = history.filter((h) => h.proposed);
  const latest = history.at(-1);
  const columns = [
    { key: "year", label: "April", text: true, format: (_, h) => aprilLabel(h) },
    { key: "september_cpi", label: "September CPI", format: pct },
    { key: "uc_standard_allowance", label: "UC standard allowance", format: pct },
    { key: "uc_child_element", label: "UC child element", format: pct },
    { key: "basic_state_pension", label: "Basic State Pension", format: pct },
    { key: "new_state_pension", label: "New State Pension", format: pct },
    { key: "note", label: "Note", text: true, format: (v) => v ?? "" },
  ].filter((c) => (c.key === "year" ? true : c.key === "note" ? history.some((h) => h.note) : history.some((h) => h[c.key] != null)));
  const shown = view === "table" ? columns.filter((c) => c.key !== "year" && c.key !== "note") : series.map((s) => ({ key: s.key, label: s.name }));
  const csv = () =>
    buildChartCsv({
      title: card.title,
      units: "Per cent",
      columns: [
        { key: "april", label: "April" },
        ...shown.map((c) => ({ key: c.key, label: c.label, decimals: 2 })),
        { key: "basis", label: "Rates" },
        ...(view === "table" ? [{ key: "note", label: "Note" }] : []),
      ],
      rows: history.map((h) => ({ ...h, april: h.year })),
    });
  // The freeze is named once, on its band, not in the key
  const legendItems = series.map((s) => ({ key: s.key, label: s.name, colour: s.colour, kind: { september_cpi: "line", basic_state_pension: "diamond" }[s.key] ?? "dot" }));
  return (
    <ChartCard
      id={card.id}
      title={card.title}
      icon={card.icon}
      summary={summary}
      viewToggle={<ViewToggle value={view} onChange={setView} name={card.title} />}
      download={{ filename: card.id, csv, legendItems: legendItems.map((i) => ({ label: i.label, color: i.colour, type: i.key === "basic_state_pension" ? "diamond" : i.kind })) }}
      dates={{ text: latest?.september_cpi_period ? `Data through ${formatPeriod(latest.september_cpi_period)}` : null, series: [] }}
      info={{
        shows: "September CPI against the actual April rise in the Universal Credit standard allowance and the basic State Pension, each year.",
        read: [
          runs.length ? `The shaded years, ${yearsText(runs.flatMap(([a, b]) => Array.from({ length: Number(b) - Number(a) + 1 }, (_, i) => Number(a) + i)))}, are when the UC standard allowance was frozen.` : null,
          proposed.length ? `${yearsText(proposed.map((h) => h.year))}: DWP's proposed rates, not yet in force, drawn lighter.` : null,
        ],
        how: ["Each rise is the change in the April rate on the April before, from PolicyEngine UK's parameters (the rates in force).", "Most working-age benefits follow September CPI; in some years they did not."],
        caveats: [...notes.values()].map((n) => `${yearsText(n.years)}: ${n.note}`),
        sources: [
          ...[...notes.values()].filter((n) => n.citation?.url).map((n) => ({ label: n.citation.title, href: n.citation.url })),
          DWP_RATES,
          PE_SOURCE(file.rows),
        ],
      }}
    >
      {view === "table" ? (
        <SimpleTable rows={history} columns={columns} />
      ) : (
        <>
          <UpratingMarks history={history} series={series} axis={axis} runs={runs} />
          <LegendBox items={legendItems} label={`${card.title} legend`} />
        </>
      )}
    </ChartCard>
  );
}

/** A run of frozen years as its band's one label: "UC frozen, 2016-19"; one year alone, "UC frozen, 2016". */
export const frozenLabel = ([a, b]) => `UC frozen, ${yearsText(Array.from({ length: Number(b) - Number(a) + 1 }, (_, i) => Number(a) + i))}`;

/** The tick interval that keeps year labels apart (about 40px a label). */
function useYearEvery(count) {
  const narrow = useNarrowViewport();
  const [ref, width] = useElementWidth();
  const every = width ? Math.max(1, Math.ceil((count * 40) / Math.max(1, width - 60))) : narrow ? 2 : 1;
  return { ref, every, narrow, width };
}

/** A rise as a bold marker: a circle, or a diamond for the second benefit. */
function RiseMark({ cx, cy, payload, value, colour, diamond }) {
  if (cx == null || cy == null || value == null) return null;
  const faint = payload?.proposed ? 0.55 : 1;
  return diamond ? (
    <path d={`M${cx},${cy - 6} L${cx + 6},${cy} L${cx},${cy + 6} L${cx - 6},${cy} Z`} fill={colour} fillOpacity={faint} stroke={CHART_COLOURS.surface} strokeWidth={1.5} />
  ) : (
    <circle cx={cx} cy={cy} r={5.5} fill={colour} fillOpacity={faint} stroke={CHART_COLOURS.surface} strokeWidth={1.5} />
  );
}

/**
 * Each April's September CPI as a faint line, and the actual rises in the
 * UC standard allowance and the basic State Pension as bold markers; each
 * run of years the allowance was frozen one shaded band labelled once
 * inside its top; a tooltip per year with all three.
 */
function UpratingMarks({ history, series, axis, runs }) {
  const { ref, every, narrow } = useYearEvery(history.length);
  const cpiKey = "september_cpi";
  return (
    <ChartRows plotRef={ref} height={narrow ? 260 : 320} legend={false}>
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={history} margin={{ top: 14, right: 16, left: 0, bottom: 0 }}>
          <CartesianGrid {...GRID_PROPS} />
          {runs.map(([a, b]) => (
            <ReferenceArea
              key={a}
              x1={a}
              x2={b}
              fill={CHART_COLOURS.mutedFill}
              fillOpacity={0.9}
              stroke="none"
              ifOverflow="extendDomain"
              label={{ value: narrow ? "UC frozen" : frozenLabel([a, b]), position: "insideTop", offset: 8, fill: CHART_COLOURS.obrText, fontSize: 12, fontWeight: 600 }}
            />
          ))}
          <XAxis dataKey="year" tick={TICK_STYLE} axisLine={AXIS_LINE} tickLine={false} interval={every - 1} padding={{ left: 12, right: 12 }} />
          <YAxis domain={axis.domain} ticks={axis.ticks} tickFormatter={pctTick} tick={TICK_STYLE} axisLine={false} tickLine={false} width={yWidth(axis.ticks, pctTick)} />
          <ReferenceLine y={0} stroke={CHART_COLOURS.zeroLine} />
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
                        {s.name}: {h[s.key] == null ? "–" : pct(h[s.key])}
                      </span>
                    </div>
                  ))}
                  {h.note && <p className="chart-tooltip-note">{h.note}</p>}
                </div>
              );
            }}
          />
          {series
            .filter((s) => s.key === cpiKey)
            .map((s) => (
              <Line key={s.key} {...LINE_STYLE} dataKey={s.key} name={s.name} stroke={s.colour} strokeOpacity={0.45} activeDot={false} connectNulls={false} />
            ))}
          {series
            .filter((s) => s.key !== cpiKey)
            .map((s, i) => (
              <Line
                key={s.key}
                type="linear"
                dataKey={s.key}
                name={s.name}
                stroke="none"
                isAnimationActive={false}
                dot={({ key, ...props }) => <RiseMark key={key ?? `${s.key}-${props.index}`} {...props} colour={s.colour} diamond={i === 1} />}
                activeDot={({ key, ...props }) => <RiseMark key={key} {...props} colour={s.colour} diamond={i === 1} />}
              />
            ))}
        </LineChart>
      </ResponsiveContainer>
    </ChartRows>
  );
}

/**
 * An example household's net income this year and next (PLAN.md section
 * 7a), as the US family's card: the change first, the lines that make it
 * as a waterfall, what next year's net income adds up from, and their rent
 * against the housing cap; every line, £0 ones too, in the table. The
 * selector switches between the family and the file's other households;
 * the chart, table, download and About this chart follow it.
 */
export function ExampleFamily({ card }) {
  const file = useHouseholds();
  const [view, setView] = useState("chart");
  const [chosen, setChosen] = useState("family");
  const households = exampleHouseholds(file.rows?.benefit_uprating);
  const family = households.find((h) => h.id === chosen) ?? households[0];
  const rows = family ? wholeLines(ukFamilyRows(family)) : [];
  if (!rows.length) return wait(card, file);
  const years = family.years ?? ["This year", "Next year"];
  const net = rows.at(-1);
  const netChange = Math.round(net.to) - Math.round(net.from);
  const steps = familySteps(rows);
  const parts = rows.filter((r) => !r.of && !r.total && Math.round(r.to) !== 0).map((r) => ({ key: r.key, label: r.label, value: Math.round(r.to) }));
  const lha = family.lha;
  const isFamily = family.id === "family";
  const noun = isFamily ? "family" : "household";
  const facts = family.facts ?? familyFacts(family.description, { area: lha?.area });
  const csv = () =>
    buildChartCsv({
      title: card.title,
      units: "£ a year, whole pounds; change in £ and per cent",
      columns: [
        { key: "section", label: "Section" },
        { key: "label", label: "Amount" },
        { key: "from", label: years[0], decimals: 0 },
        { key: "to", label: years[1], decimals: 0 },
        { key: "change", label: "Change, £", decimals: 0 },
        { key: "pct", label: "Change, %", decimals: 1 },
      ],
      rows: rows.map((r) => ({ ...r, ...change(r.from, r.to), section: r.of ? "Universal Credit" : "" })),
      notes: [
        family.description ? `${isFamily ? "Family" : "Household"}: ${family.description}` : null,
        family.basis ?? null,
        `Amounts are in cash terms, not adjusted for inflation.${isFamily ? " The family's pay is the same in both years." : ""}`,
        "An illustration, not a typical household.",
        ...(family.counted ?? []).map((t) => `Counted: ${t}`),
        ...(family.not_counted ?? []).map((t) => `Not counted: ${t}`),
        lha?.cap != null ? `Rent ${ratePounds(lha.rent)} a month; Local Housing Allowance cap ${ratePounds(lha.cap)} a month; not covered ${ratePounds(lha.uncovered)} a month` : null,
      ].filter(Boolean),
    });
  return (
    <ChartCard
      id={card.id}
      title={card.title}
      icon={card.icon}
      viewToggle={<ViewToggle value={view} onChange={setView} name={card.title} />}
      controls={
        households.length > 1 ? (
          <div className="family-choice">
            <Segmented
              group={{
                label: "Household",
                value: family.id,
                onChange: setChosen,
                options: households.map((h) => ({
                  value: h.id,
                  ariaLabel: h.label,
                  label: (
                    <>
                      <TitleIcon name={h.icon} bare size={14} />
                      {h.label}
                    </>
                  ),
                })),
              }}
            />
            <p className="family-choice-note">Illustrations, not typical households{isFamily ? ". The family's pay is the same in both years." : "."}</p>
          </div>
        ) : null
      }
      download={{ filename: isFamily ? card.id : `${card.id}-${family.id.replaceAll("_", "-")}`, title: isFamily ? undefined : `${card.title}: ${family.label.toLowerCase()}`, csv }}
      dates={{ text: years.length ? `Data through ${years.at(-1)} rates` : null, series: [] }}
      info={{
        shows: `What one example ${noun} gets and pays, and its net income, this year and next.${households.length > 1 ? " Choose the household above the chart; the download is for the one shown." : ""}`,
        read: [
          steps.length
            ? `The waterfall starts at the ${noun}'s ${years[0]} net income, adds each amount that changes (teal up, grey down), each starting where the last ended, and ends at ${years[1]}'s. Its scale starts near the totals, not at zero, as the break in the total bars marks, so the changes show.`
            : null,
          `Show the full breakdown lists every amount in the ${noun}'s net income next year; the table has every amount in both years, including those that are £0 or do not change. Amounts received are positive and amounts paid negative.${rows.some((r) => r.of) ? " The indented lines make up the Universal Credit above them." : ""}`,
        ],
        how: [
          family.rows_note,
          family.basis ?? null,
          `PolicyEngine UK calculates each amount for the ${noun} under each year's rules${isFamily ? ", with the same earnings both years" : ""}. Amounts are £ a year, rounded to whole pounds.`,
          publishedCheckText(family.published_check),
          "Change: next year's amount minus this year's, in pounds and per cent, in cash terms (not adjusted for inflation).",
          lha?.cap != null ? "Universal Credit's housing element pays rent up to the Local Housing Allowance cap for the area and household size; rent above it is not covered." : null,
        ],
        caveats: [lha?.caveat?.text ?? family.note, isFamily ? "The family is an example; other families' changes differ." : "The household is an example; other households' changes differ."],
        sources: [
          PE_SOURCE(file.rows),
          ...(family.sources ?? []),
          ...(lha?.source ? [{ label: "DWP, Universal Credit Local Housing Allowance rates", href: lha.source }] : []),
          ...(lha?.caveat?.url ? [{ label: lha.caveat.title ?? "Local Housing Allowance freeze", href: lha.caveat.url }] : []),
        ],
      }}
    >
      {view === "table" ? (
        <div className="chart-plot family-plot">
          <Breakdown rows={rows} years={years} money={wholeSigned} signed={signedPounds} unit="£ a year" />
        </div>
      ) : (
        <div className="chart-plot family-plot uk-stack">
          <FamilyFacts facts={facts} label={isFamily ? "The family" : "The household"} />
          <div className="uk-hero is-inline">
            <span className="answer-value">{signedPounds(netChange)}</span>
            <p className="uk-hero-line">
              <Wallet size={15} aria-hidden="true" />
              <span>
                a year in net income: {wholePounds(net.from)} in {years[0]}, {wholePounds(net.to)} in {years[1]}, in cash terms, not adjusted for inflation
              </span>
            </p>
          </div>
          {steps.length > 0 && (
            <section aria-label="What changes">
              <h4 className="uk-side-title">
                <ChartBarBig size={15} aria-hidden="true" />
                From {years[0]} to {years[1]}
                <span className="answer-part-note">£ a year</span>
              </h4>
              <NetWaterfall
                start={{ label: `Net income, ${years[0]}`, value: Math.round(net.from) }}
                end={{ label: `Net income, ${years[1]}`, value: Math.round(net.to) }}
                steps={steps}
                money={wholePounds}
                signed={signedPounds}
              />
              <p className="uk-fall-note">The scale starts near the totals, not at zero, so the changes show; the break in the total bars marks it.</p>
            </section>
          )}
          <BreakdownDisclosure
            title={`${years[1]}, £ a year`}
            items={rows.map((r) => ({ key: r.key, icon: r.icon, label: r.label, value: wholeSigned(Math.round(r.to)), of: r.of, total: r.total }))}
          />
          {lha?.cap != null && lha?.rent != null && (
            <RentCap
              rent={lha.rent}
              cap={lha.cap}
              uncovered={lha.uncovered}
              area={lha.area}
              category={lha.category}
              tip={lha.caveat?.text ?? null}
            />
          )}
          <CountedLists counted={family.counted ?? []} notCounted={family.not_counted ?? []} />
        </div>
      )}
    </ChartCard>
  );
}

// A year of State Pension: the weekly rate times 52, as the card says
const WEEKS = 52;

/**
 * This April's State Pension rise under the triple lock (PLAN.md section
 * 7b): the rise and its status beside the full weekly rates before and
 * after (a year's worth under each), then the three inputs on one scale,
 * and when the April after it will be known.
 */
export function TripleLockNow({ card }) {
  const file = useHouseholds();
  const t = file.rows?.triple_lock;
  if (!t?.rise && t?.rise !== 0) return wait(card, file);
  const april = aprilText(t.april, "April");
  const year = /^\d{4}$/.test(String(t.april ?? "")) ? Number(t.april) : null;
  const floorText = t.floor != null ? `the ${pct(t.floor)} floor` : "the floor";
  const setBy = { earnings: "earnings growth", cpi: "September CPI", floor: floorText }[t.set_by] ?? t.set_by;
  const inputs = [
    { key: "earnings", icon: "briefcase", label: "Earnings growth", value: t.earnings?.value, when: t.earnings ? t.earnings.label ?? observationLabel(t.earnings) : null },
    { key: "cpi", icon: "cart", label: "September CPI", value: t.cpi?.value, when: t.cpi ? observationLabel(t.cpi) : null },
    { key: "floor", icon: "layers", label: "Floor", value: t.floor, when: null },
  ];
  const next = t.next;
  const nextYear = /^\d{4}$/.test(String(next?.april ?? "")) ? Number(next.april) : null;
  const status = statusOf(t.state, t.source);
  const nextStatus = statusOf(next?.state) ?? STATUS.inputs_pending;
  // The basic State Pension's full rate, only where the file has it for both years
  const rowOf = (y) => (t.history ?? []).find((h) => Number(h.year) === y);
  const basic = year && rowOf(year - 1)?.basic_weekly != null && rowOf(year)?.basic_weekly != null ? { from: rowOf(year - 1).basic_weekly, to: rowOf(year).basic_weekly } : null;
  const rates = [
    t.weekly ? { key: "new", icon: "armchair", label: "Full new State Pension", ...t.weekly } : null,
    basic ? { key: "basic", icon: "landmark", label: "Full basic State Pension", ...basic } : null,
  ].filter((r) => r && r.from != null && r.to != null);
  const years = year ? [String(year - 1), String(year)] : ["Before", "After"];
  const csv = () =>
    buildChartCsv({
      title: card.title,
      units: "Per cent; £ a week; £ a year (52 × the weekly rate)",
      columns: [
        { key: "label", label: "Figure" },
        { key: "when", label: "Period" },
        { key: "value", label: "Value", decimals: 2 },
      ],
      rows: [
        { label: `Rise from ${april}`, value: t.rise },
        ...inputs.map((i) => ({ label: i.key === t.set_by ? `${i.label} (sets the rise)` : i.label, when: i.when ?? "", value: i.value })),
        ...rates.flatMap((r) => [
          { label: `${r.label}, £ a week, ${years[0]}`, value: r.from },
          { label: `${r.label}, £ a week, ${years[1]}`, value: r.to },
          { label: `${r.label}, £ a year (52 × the weekly rate), ${years[0]}`, value: r.from * WEEKS },
          { label: `${r.label}, £ a year (52 × the weekly rate), ${years[1]}`, value: r.to * WEEKS },
        ]),
      ],
    });
  return (
    <FigureCard
      id={card.id}
      title={card.title}
      icon={card.icon}
      csv={csv}
      dates={{ text: t.cpi?.period ? `Data through ${formatPeriod(t.cpi.period)}` : null, series: [] }}
      info={{
        shows: "This April's rise in the new and basic State Pension, and the three inputs of the triple lock.",
        read: [
          rates.length ? `Each pair of bars is a full weekly rate in ${years[0]} (grey) and ${years[1]} (teal), from zero on one scale. A year is 52 × the weekly rate.` : null,
          `The three inputs are bars on one scale from zero; the dashed line marks the floor. The input in teal set the rise: the highest of the three.`,
        ],
        how: [
          `The State Pension rises each April by the highest of earnings growth, September CPI and ${t.floor != null ? pct(t.floor) : "the floor"}.`,
          "Earnings: average weekly earnings growth, total pay, 3-month average on a year earlier, for May to July, as published in ONS's October release. DWP uses these figures.",
          "CPI: the 12-month rate for September, as first published in October.",
          nextYear && next.projected != null
            ? `${aprilText(next.april)}: on the latest readings, not the inputs (earnings ${pct(next.earnings)}, CPI ${pct(next.cpi)}), the rise would be ${pct(next.projected)}.`
            : null,
        ],
        caveats: ["The rise uses each input as published at the time; later revisions do not change it."],
        sources: [{ label: "DWP, benefit and pension rates", href: t.source ?? DWP_RATES.href }, PE_SOURCE(file.rows)],
      }}
    >
      <div className="uk-split">
        <div className="uk-hero">
          <span className="answer-value">{pct(t.rise)}</span>
          <p className="uk-hero-line">
            <TrendingUp size={15} aria-hidden="true" />
            <span>
              The State Pension rises from {april}, set by {setBy}.
            </span>
          </p>
          <div className="uk-hero-chips">
            {status && (
              <StatusTag kind={status.kind} href={status.href}>
                {status.text}
              </StatusTag>
            )}
            {next && (
              <NextChip
                title={`${aprilText(next.april, "The April after")}: ${nextStatus.text.toLowerCase()}`}
                detail={
                  nextYear
                    ? `It depends on earnings growth for May to July ${nextYear - 1} and the CPI rate for September ${nextYear - 1}, both out in October ${nextYear - 1}.`
                    : "Its inputs are not out yet."
                }
              />
            )}
          </div>
        </div>
        <section className="uk-side" aria-label="How it is worked out">
          <h4 className="uk-side-title">
            <Calculator size={15} aria-hidden="true" />
            The highest of three sets the rise
          </h4>
          <TripleRace inputs={inputs} setBy={t.set_by} floor={t.floor} fmt={pct} />
          {t.floor != null && <p className="uk-race-key">The {pct(t.floor)} floor</p>}
        </section>
        {rates.length > 0 && (
          <section className="uk-tickets-row" aria-label="What it means in pounds" style={{ gridColumn: "1 / -1" }}>
            <h4 className="uk-side-title">
              <Banknote size={15} aria-hidden="true" />
              What it means in pounds
              <span className="answer-part-note">a week</span>
            </h4>
            <div className="uk-tickets">
              {rates.map((r) => (
                <PensionTicket
                  key={r.key}
                  icon={r.icon}
                  label={r.label}
                  years={years}
                  from={ratePounds(r.from)}
                  to={ratePounds(r.to)}
                  change={`${ratePence(r.to - r.from)} a week`}
                  yearFrom={ratePounds(r.from * WEEKS)}
                  yearTo={ratePounds(r.to * WEEKS)}
                  yearNote={`A year's worth is ${WEEKS} × the weekly rate.`}
                />
              ))}
            </div>
          </section>
        )}
      </div>
    </FigureCard>
  );
}

const TRIPLE_KEYS = [
  { key: "earnings", name: "Earnings growth", short: "Earnings", colour: SERIES_COLOURS[0] },
  { key: "cpi", name: "September CPI", short: "CPI", colour: SERIES_COLOURS[1] },
  { key: "floor", name: "Floor", short: "Floor", colour: SERIES_COLOURS[4], dash: "6 3" },
];
const TRIPLE_BY_KEY = Object.fromEntries(TRIPLE_KEYS.map((k) => [k.key, k]));
// The inputs faint behind the rise
const INPUT_OPACITY = 0.45;
const SUSPENDED_TEXT = { earnings: "Earnings link suspended", cpi: "CPI link suspended", floor: "Floor suspended" };

/** Each April's actual rise: a bold dot in the colour of the input that set it. */
function RiseDot({ cx, cy, payload }) {
  if (cx == null || cy == null || payload?.rise == null) return null;
  const colour = TRIPLE_BY_KEY[payload.set_by]?.colour ?? CHART_COLOURS.ink;
  return <circle cx={cx} cy={cy} r={5.5} fill={colour} stroke={CHART_COLOURS.surface} strokeWidth={1.5} />;
}

const LINES_TOP = 22;

/**
 * A suspended input's note: a dotted leader from its hollow ring up to the
 * plot's top, where the words run away from the nearer edge, clear of the
 * dots below.
 */
function SuspendedLabel({ viewBox, text, plotRight }) {
  if (!viewBox) return null;
  const x = viewBox.x + viewBox.width / 2;
  const y = viewBox.y + viewBox.height / 2;
  const top = LINES_TOP - 8;
  const leftward = plotRight != null && x + 6 + tickTextWidth(text, 12) > plotRight;
  return (
    <g>
      <line x1={x} x2={x} y1={top + 4} y2={y - 7} stroke={CHART_COLOURS.tick} strokeWidth={1} strokeDasharray="2 2" />
      <text x={leftward ? x - 6 : x + 6} y={top + 4} textAnchor={leftward ? "end" : "start"} fontSize={12} fill={CHART_COLOURS.obrText} stroke={CHART_COLOURS.surface} strokeWidth={4} paintOrder="stroke">
        {text}
      </text>
    </g>
  );
}

/**
 * The three inputs each April as faint lines (the floor dashed), the
 * actual rise as a bold dot in the colour of the input that set it, and a
 * suspended input as a hollow ring with a note, not as having set it.
 */
function TripleLockLines({ history }) {
  const { ref, every, narrow, width } = useYearEvery(history.length);
  const axis = fittedAxis(history.flatMap((h) => [h.rise, ...TRIPLE_KEYS.map((k) => h[k.key])]));
  const suspended = history.flatMap((h) => suspendedInputs(h).filter((key) => h[key] != null).map((key) => ({ year: h.year, key, value: h[key] })));
  return (
    <ChartRows plotRef={ref} height={narrow ? 240 : 300} legend={false}>
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={history} margin={{ top: LINES_TOP, right: 16, left: 0, bottom: 0 }}>
          <CartesianGrid {...GRID_PROPS} />
          <XAxis dataKey="year" tick={TICK_STYLE} axisLine={AXIS_LINE} tickLine={false} interval={every - 1} padding={{ left: 10, right: 10 }} />
          <YAxis domain={axis.domain} ticks={axis.ticks} tickFormatter={pctTick} tick={TICK_STYLE} axisLine={false} tickLine={false} width={yWidth(axis.ticks, pctTick)} />
          <ReferenceLine y={0} stroke={CHART_COLOURS.zeroLine} />
          <Tooltip
            {...TOOLTIP_PROPS}
            content={({ active, payload, label }) => {
              if (!active || !payload?.length) return null;
              const h = payload[0].payload;
              const off = suspendedInputs(h);
              return (
                <div className="chart-tooltip">
                  <p className="chart-tooltip-label">April {label}</p>
                  <div className="chart-tooltip-row">
                    <span className="chart-tooltip-swatch" style={{ background: TRIPLE_BY_KEY[h.set_by]?.colour ?? CHART_COLOURS.ink }} />
                    <span>
                      <strong>Rise: {pct(h.rise)}</strong>, set by {TRIPLE_BY_KEY[h.set_by]?.short ?? h.set_by}
                    </span>
                  </div>
                  {TRIPLE_KEYS.map((k) => (
                    <div key={k.key} className="chart-tooltip-row">
                      <span className="chart-tooltip-swatch" style={{ background: k.colour }} />
                      <span>
                        {k.name}: {pct(h[k.key])}
                        {off.includes(k.key) ? " (suspended)" : ""}
                      </span>
                    </div>
                  ))}
                </div>
              );
            }}
          />
          {TRIPLE_KEYS.map((k) => (
            <Line key={k.key} {...LINE_STYLE} dataKey={k.key} name={k.name} stroke={k.colour} strokeOpacity={INPUT_OPACITY} strokeDasharray={k.dash} activeDot={false} />
          ))}
          <Line dataKey="rise" name="Rise" stroke="none" dot={<RiseDot />} activeDot={false} isAnimationActive={false} legendType="none" />
          {suspended.map((x) => (
            <ReferenceDot
              key={`${x.year}-${x.key}`}
              x={x.year}
              y={x.value}
              r={5}
              fill={CHART_COLOURS.surface}
              stroke={TRIPLE_BY_KEY[x.key].colour}
              strokeWidth={2}
              ifOverflow="extendDomain"
              label={<SuspendedLabel text={SUSPENDED_TEXT[x.key] ?? `${TRIPLE_BY_KEY[x.key].name} suspended`} plotRight={width ? width - 16 : null} />}
            />
          ))}
        </LineChart>
      </ResponsiveContainer>
    </ChartRows>
  );
}

/** "7 times", "once", "twice". */
const times = (n) => (n === 1 ? "once" : n === 2 ? "twice" : `${n} times`);

/** The triple lock history's headline: how often each input set the rise. */
export function tripleLockHeadline(history) {
  if (!history.length) return null;
  const counts = history.reduce((acc, h) => ({ ...acc, [h.set_by]: (acc[h.set_by] ?? 0) + 1 }), {});
  return `From ${history[0].year} to ${history.at(-1).year}, earnings set the rise ${times(counts.earnings ?? 0)}, CPI ${times(counts.cpi ?? 0)} and the floor ${times(counts.floor ?? 0)}.`;
}

/** The three inputs each April and the rise they set (PLAN.md section 7b). */
export function TripleLockHistory({ card }) {
  const file = useHouseholds();
  const [view, setView] = useState("chart");
  const [allYears, setAllYears] = useState(false);
  const phone = useViewportMatch(PHONE_QUERY);
  const history = file.rows?.triple_lock?.history ?? [];
  if (!history.length) return wait(card, file);
  const setByText = (v) => TRIPLE_BY_KEY[v]?.short ?? v ?? "—";
  const floors = [...new Set(history.map((h) => h.floor).filter((v) => v != null))];
  const floorName = floors.length === 1 ? `${pct(floors[0])} floor` : "Floor";
  const firstSuspended = history.flatMap((h) => suspendedInputs(h))[0];
  const notes = history.filter((h) => h.note);
  const csv = () =>
    buildChartCsv({
      title: card.title,
      units: "Per cent",
      columns: [
        { key: "year", label: "April" },
        { key: "floor", label: "Floor", decimals: 1 },
        { key: "cpi", label: "September CPI", decimals: 1 },
        { key: "earnings", label: "Earnings growth", decimals: 1 },
        { key: "rise", label: "Rise", decimals: 2 },
        { key: "set_by", label: "Set by" },
        { key: "suspended", label: "Suspended" },
      ],
      rows: history.map((h) => ({ ...h, set_by: setByText(h.set_by), suspended: suspendedInputs(h).map((k) => TRIPLE_BY_KEY[k].name).join(", ") })),
    });
  const legendItems = [
    ...TRIPLE_KEYS.map((k) => ({ key: k.key, label: k.key === "floor" ? floorName : k.name, colour: k.colour, kind: k.dash ? "dash" : "line", dash: k.dash })),
    { key: "rise", label: "Rise, in the colour of the input that set it", colour: CHART_COLOURS.ink, kind: "dot" },
    ...(firstSuspended ? [{ key: "suspended", label: "Input suspended that year", colour: TRIPLE_BY_KEY[firstSuspended].colour, kind: "hollow" }] : []),
  ];
  return (
    <ChartCard
      id={card.id}
      title={card.title}
      icon={card.icon}
      summary={tripleLockHeadline(history)}
      viewToggle={<ViewToggle value={view} onChange={setView} name={card.title} />}
      download={{ filename: card.id, csv, legendItems: legendItems.map((i) => ({ label: i.label, color: i.colour, type: i.kind === "dot" ? "dot" : i.kind === "hollow" ? "hollow" : "line", dash: i.dash })) }}
      dates={{ text: `Data through September ${Number(history.at(-1).year) - 1}`, series: [] }}
      info={{
        shows: "The triple lock's three inputs each April, the State Pension's actual rise, and which input set it.",
        read: [
          "The faint lines are the three inputs; the floor is dashed. Each dot is that April's actual rise in the basic State Pension, in the colour of the input that set it.",
          firstSuspended ? "A hollow ring marks an input the law left out that year: it could not set the rise." : null,
        ],
        how: ["Each input as used for the rise. The rise is the change in the full basic State Pension on the April before, from PolicyEngine UK's parameters. In some years the government set the rise outside the triple lock."],
        caveats: [
          ...notes.map((h) => `${h.year}: ${h.note}`),
          ...(history.some((h) => /^current estimate/i.test(h.basis ?? ""))
            ? ["ONS keeps earlier versions of its figures only from December 2015, so inputs before then are today's estimates, which may differ from the figures used at the time."]
            : []),
        ],
        sources: [...notes.filter((h) => h.citation?.url).map((h) => ({ label: h.citation.title, href: h.citation.url })), DWP_RATES, PE_SOURCE(file.rows)],
      }}
    >
      {view === "table" ? (
        <SimpleTable
          rows={history}
          columns={[
            { key: "year", label: "April", text: true },
            { key: "floor", label: "Floor", format: pct },
            { key: "cpi", label: "September CPI", format: pct },
            { key: "earnings", label: "Earnings growth", format: (v, h) => `${pct(v)}${suspendedInputs(h).includes("earnings") ? " (suspended)" : ""}` },
            { key: "rise", label: "Rise", format: pct },
            { key: "set_by", label: "Set by", text: true, format: setByText },
          ]}
        />
      ) : (
        <>
          {phone && history.length > PHONE_YEARS && (
            <button type="button" className="vintages-full-toggle uprating-years-toggle" aria-pressed={allYears} onClick={() => setAllYears((was) => !was)}>
              {allYears ? `Show the last ${PHONE_YEARS} years` : `Show all ${history.length} years`}
            </button>
          )}
          <TripleLockLines history={phone && !allYears ? history.slice(-PHONE_YEARS) : history} />
          <LegendBox items={legendItems} label={`${card.title} legend`} />
        </>
      )}
    </ChartCard>
  );
}

/** A card's table view in the shared table style: the first column names the row. */
function SimpleTable({ rows, columns }) {
  return (
    <div className="chart-plot ls-table-wrapper">
      <table className="data-table">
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

/** Fiscal drag (PLAN.md section 7c): neutral "coming soon" until the Modal job has written its file. */
function useFiscalDrag() {
  return useDataFile(FILES.fiscalDrag, PARSE.fiscalDrag);
}

const fiscalPending = (file) => file.status === "ready" && file.rows?.status === "pending";
const fiscalWait = (card, file) => <CardState title={card.title} icon={card.icon} status={file.status === "ready" ? "missing" : file.status} line={card.line} />;

const FISCAL_CAVEAT = "PolicyEngine estimates from survey data reweighted to official totals; HMRC's own taxpayer projections differ.";

// The indexation rules, and the Act that sets the thresholds in their place
const INDEXATION_LAW = [
  { label: "Income Tax Act 2007, s.57 (indexation of allowances)", href: "https://www.legislation.gov.uk/ukpga/2007/3/section/57" },
  { label: "Income Tax Act 2007, s.21 (indexation of the basic rate limit)", href: "https://www.legislation.gov.uk/ukpga/2007/3/section/21" },
  { label: "Finance Act 2021, s.5 (basic rate limit and personal allowance to 2030-31)", href: "https://www.legislation.gov.uk/ukpga/2021/26/section/5" },
];

/**
 * The thresholds' rows for the chart: the frozen thresholds as an index
 * (2021-22 = 100) split into years in force and years only legislated
 * (joined at the last year in force), average earnings where published,
 * and the thresholds raised with prices (CPI) where the file has them.
 */
export function fiscalRows(d) {
  const cf = new Map((d.counterfactual_thresholds?.by_year ?? []).map((r) => [r.year, r]));
  const base = d.thresholds[0];
  const lastInForce = d.thresholds.findLast((r) => r.in_force !== false)?.year;
  return d.thresholds.map((r) => {
    const planned = r.in_force === false;
    const prices = cf.get(r.year);
    return {
      ...r,
      frozen: planned ? null : r.personal_allowance,
      frozen_plan: planned || r.year === lastInForce ? r.personal_allowance : null,
      prices: prices?.personal_allowance_gbp != null && base?.personal_allowance_gbp ? Math.round((prices.personal_allowance_gbp / base.personal_allowance_gbp) * 1000) / 10 : null,
      prices_pa_gbp: prices?.personal_allowance_gbp ?? null,
      prices_hr_gbp: prices?.higher_rate_gbp ?? null,
      planned,
    };
  });
}

/** The share of a frozen amount's value lost against prices, in whole %. */
export const valueLost = (frozen, withPrices) => (frozen && withPrices ? Math.round((1 - frozen / withPrices) * 100) : null);

/**
 * The income tax thresholds frozen in pounds, against prices and average
 * earnings: the answer first (the share of their value lost to prices),
 * the pounds frozen and raised with prices, then the chart, indexed to
 * 2021-22 = 100 with pounds in the tooltip. Years after the latest in
 * force are plans in law, shaded and dashed, not outturn.
 */
export function FiscalDragThresholds({ card }) {
  const file = useFiscalDrag();
  const d = file.rows;
  // Until the thresholds have been run, one quiet line for the whole sub-tab
  if (fiscalPending(file)) {
    return (
      <QuietNote id={card.id} title="Fiscal drag">
        PolicyEngine UK&apos;s estimates of how many people the frozen income tax thresholds bring into tax, and of the thresholds against average earnings, will be here once they have been run.
      </QuietNote>
    );
  }
  if (file.status !== "ready" || !d || d.pending) return fiscalWait(card, file);
  const rows = fiscalRows(d);
  const cf = d.counterfactual_thresholds;
  const year = cf?.tax_year ?? d.tax_year;
  const now = rows.find((r) => r.year === year) ?? rows.findLast((r) => !r.planned);
  const lost = valueLost(now?.personal_allowance_gbp, cf?.personal_allowance_gbp);
  const firstPlan = rows.find((r) => r.planned);
  const lastRow = rows.at(-1);
  const hasPrices = rows.some((r) => r.prices != null);
  const series = [
    { key: "frozen", name: "Personal allowance and higher-rate threshold", colour: SERIES_COLOURS[0] },
    { key: "frozen_plan", name: "Frozen in law (plan)", colour: SERIES_COLOURS[0], dash: "6 3" },
    ...(hasPrices ? [{ key: "prices", name: "Raised with prices (CPI)", colour: SERIES_COLOURS[4], dash: "2 3" }] : []),
    { key: "earnings_index", name: "Average earnings", colour: SERIES_COLOURS[1] },
  ];
  // An index: the axis need not start at zero, but leaves room under the frozen line at 100
  const axis = lineAxis([95, ...rows.flatMap((r) => series.map((s) => r[s.key])).filter((v) => v != null)]);
  const partial = d.thresholds.filter((r) => r.earnings_index != null && r.earnings_months != null && r.earnings_months > 0 && r.earnings_months < 12);
  const lastEarn = rows.findLast((r) => r.earnings_index != null);
  const marks = [
    lost != null && now ? { key: "lost", x: now.year, y: now.personal_allowance, label: `${lost}% less in real terms`, colour: SERIES_COLOURS[0], place: "top" } : null,
    lastEarn ? { key: "earn", x: lastEarn.year, y: lastEarn.earnings_index, label: `Earnings ${Math.round(lastEarn.earnings_index - 100)}% higher`, colour: SERIES_COLOURS[1], place: "top" } : null,
  ];
  const note = (r) =>
    r
      ? [
          r.personal_allowance_gbp != null ? `Personal allowance ${wholePounds(r.personal_allowance_gbp)}, higher-rate threshold ${wholePounds(r.higher_rate_gbp)}${r.planned ? " (in law, not yet in force)" : ""}` : null,
          r.prices_pa_gbp != null ? `Raised with prices: ${wholePounds(r.prices_pa_gbp)} and ${wholePounds(r.prices_hr_gbp)}` : null,
          r.earnings_gbp_week != null ? `Average earnings ${ratePounds(r.earnings_gbp_week)} a week${r.earnings_months < 12 ? ` (${r.earnings_months} months)` : ""}` : null,
        ]
      : null;
  const legend = series.map((s) => ({ key: s.key, label: s.name, colour: s.colour, kind: s.dash ? "dash" : "line", dash: s.dash }));
  return (
    <ChartCard
      id={card.id}
      title={card.title}
      icon={card.icon}
      download={{
        filename: card.id,
        legendItems: legend.map((s) => ({ label: s.label, color: s.colour, type: "line", dash: s.dash })),
        csv: () =>
          buildChartCsv({
            title: card.title,
            units: "£ a year; earnings £ a week; indexes 2021-22 = 100",
            columns: [
              { key: "year", label: "Tax year" },
              { key: "personal_allowance_gbp", label: "Personal allowance (£)", decimals: 0 },
              { key: "higher_rate_gbp", label: "Higher-rate threshold (£)", decimals: 0 },
              { key: "prices_pa_gbp", label: "Personal allowance raised with CPI (£)", decimals: 0 },
              { key: "prices_hr_gbp", label: "Higher-rate threshold raised with CPI (£)", decimals: 0 },
              { key: "earnings_gbp_week", label: "Average weekly earnings (£)", decimals: 2 },
              { key: "personal_allowance", label: "Thresholds, index", decimals: 1 },
              { key: "prices", label: "Raised with CPI, index", decimals: 1 },
              { key: "earnings_index", label: "Average earnings, index", decimals: 1 },
              { key: "earnings_months", label: "Months of earnings data" },
              { key: "in_force", label: "In force" },
            ],
            rows: rows.map((r) => ({ ...r, in_force: r.planned ? "no (in law)" : "yes" })),
          }),
      }}
      dates={{ text: `Thresholds to ${lastRow.year}${lastEarn ? `, earnings to ${lastEarn.year}` : ""}`, series: [] }}
      info={{
        shows: card.line,
        read: [
          "Each line is indexed to 100 in 2021-22: a line at 120 is 20% above its 2021-22 level. The tooltip gives the pounds.",
          "The personal allowance and the higher-rate threshold have both been frozen since 2021-22, so they share one line. The line raised with prices is the personal allowance's; the higher-rate threshold's is close to it.",
          firstPlan ? `From ${firstPlan.year} the thresholds are as frozen in law, not yet in force: shaded and dashed.` : null,
        ].filter(Boolean),
        how: [d.counterfactual ? `Raised with prices: ${d.counterfactual}.` : null, lost != null ? `Value lost: one less the frozen amount over the amount raised with prices, in ${year}.` : null].filter(Boolean),
        caveats: [d.caveat, ...partial.map((r) => `Average earnings in ${r.year}: partial year, ${r.earnings_months} ${r.earnings_months === 1 ? "month" : "months"}.`)].filter(Boolean),
        sources: [{ label: "PolicyEngine UK", href: "https://policyengine.org/uk" }, { label: "ONS, average weekly earnings (KAB9)", href: "https://www.ons.gov.uk/employmentandlabourmarket/peopleinwork/earningsandworkinghours/timeseries/kab9/lms" }, ...INDEXATION_LAW],
      }}
    >
      <div className="answer-scope">
        {lost != null && (
          <Answer value={`${lost}%`} status={{ kind: "computed", text: "Worked out from the thresholds and CPI" }}>
            of the income tax thresholds&apos; value lost to prices by {year}: they have been frozen since {rows[0].year}
          </Answer>
        )}
        {now && cf && (
          <Part title="What it means in pounds" icon="banknote" note="a year">
            <MoneyRows
              years={["Frozen", "Raised with prices"]}
              rows={[
                { key: "pa", icon: "wallet", label: "Personal allowance", from: wholePounds(now.personal_allowance_gbp), to: wholePounds(cf.personal_allowance_gbp), change: signedPounds(cf.personal_allowance_gbp - now.personal_allowance_gbp) },
                { key: "hr", icon: "landmark", label: "Higher-rate threshold", from: wholePounds(now.higher_rate_gbp), to: wholePounds(cf.higher_rate_gbp), change: signedPounds(cf.higher_rate_gbp - now.higher_rate_gbp) },
              ]}
            />
          </Part>
        )}
        <Part title="Against prices and average earnings" icon="trend" note="2021-22 = 100">
          <HistoryChart
            data={rows}
            series={series}
            xKey="year"
            xFormat={String}
            yFormat={(v) => String(v)}
            yDomain={axis.domain}
            yTicks={axis.ticks}
            legend={false}
            marks={marks}
            forecastRegion={firstPlan ? { from: firstPlan.year, to: lastRow.year, label: "Frozen in law" } : null}
            tooltipNote={note}
          />
          <LegendBox items={legend} label={`${card.title} legend`} />
        </Part>
      </div>
    </ChartCard>
  );
}

/** Extra taxpayers under frozen thresholds against CPI-uprated ones: one quiet line until estimated. */
export function FiscalDragCounts({ card }) {
  const file = useFiscalDrag();
  const d = file.rows;
  if (fiscalPending(file)) return null;
  if (file.status === "ready" && d && !d.pending && !d.extra) {
    return (
      <QuietNote id={card.id} title={card.title}>
        How many more people the frozen thresholds bring into income tax, and into the higher rate, will come later from PolicyEngine UK.
      </QuietNote>
    );
  }
  if (file.status !== "ready" || !d || d.pending || !d.extra) return fiscalWait(card, file);
  const n = (v) => (v == null ? "—" : `${(v / 1e6).toLocaleString("en-GB", { maximumFractionDigits: 1, minimumFractionDigits: 1 })} million`);
  return (
    <FigureCard
      id={card.id}
      title={card.title}
      icon={card.icon}
      summary={`Frozen thresholds mean ${n(d.extra.taxpayers)} more income taxpayers in ${d.tax_year ?? "this tax year"}.`}
      items={[
        { key: "taxpayers", label: "Extra income taxpayers", value: n(d.extra.taxpayers) },
        { key: "higher", label: "Extra higher-rate taxpayers", value: n(d.extra.higher_rate_taxpayers) },
      ]}
      dates={{ text: d.tax_year ? `Estimate for ${d.tax_year}` : null, series: [] }}
      info={{
        shows: card.line,
        how: ["Against thresholds raised each April by the previous September's CPI since 2021-22."],
        caveats: [FISCAL_CAVEAT],
        sources: [{ label: "PolicyEngine UK", href: "https://policyengine.org/uk" }],
      }}
    />
  );
}
