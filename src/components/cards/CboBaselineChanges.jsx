import { useMemo, useState } from "react";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, XAxis, YAxis } from "recharts";
import ChartCard from "../ChartCard";
import ControlBar from "../ControlBar";
import ViewToggle from "../ViewToggle";
import CardState from "./CardState";
import { Tooltip } from "../ViewportTooltip";
import { TOOLTIP_PROPS } from "../ChartTooltip";
import { lineAxis, tickWidth } from "../charts/HistoryChart";
import useDataFile from "../../hooks/useDataFile";
import { FILES, PARSE } from "../../utils/dataContract";
import { buildChartCsv } from "../../utils/chartCsv";
import { AXIS_LINE, CHART_COLOURS, GRID_PROPS, TICK_STYLE, tickDecimals } from "../../utils/chartTheme";
import { tileTone } from "../../utils/deviation";
import { formatValue } from "../../utils/values";
import TitleIcon from "../TitleIcon";
import InfoTip from "../InfoTip";
import BudgetTotals, { BUDGET_MEASURES, BUDGET_UNITS, measureSeries } from "./cbo/BudgetTotals";
import useUrlParam from "./hci/useUrlParam";
import "./CboBaselineChanges.css";

// What a reader needs about a row, a group or the two baselines: an info
// icon beside the thing it explains; all three are in Caveats too
export const CBO_NOTES = {
  other_income: "Other income is shown in $ billion: its base is small ($4-13 billion a year), so its percentage revisions run to hundreds of percent.",
  revenue: "Customs duties are not shown: the January 2025 file has no separate line.",
  baselines: "CBO's September 2025 update covered the economy only, so it has no budget figures to compare.",
};

const GROUP_ICONS = { budget: "landmark", revenue: "coins", programs: "handHeart", prices: "tag", income: "fileText" };

/** A revision's colour clamps at this share of the old value, in per cent. */
export const REVISION_CLAMP = 10;

/**
 * A revision's tile: the heat maps' neutral pair, faded teal (higher in the
 * new baseline) and grey (lower), deeper up to ±10% of the old value. The
 * colour marks size and direction only, never good or bad (the heat maps'
 * blue and red mean better and worse).
 */
export const revisionTone = (pct) => (pct == null ? null : tileTone((Math.max(-REVISION_CLAMP, Math.min(REVISION_CLAMP, pct)) / REVISION_CLAMP) * 3, "neutral"));

// Rows on a small base (Other income, $4-13bn), shown and coloured by
// their $ billion change: their percentages run to hundreds and would
// swamp the map. The percentage stays in the tooltip and the table
export const DOLLAR_ROWS = new Set(["other_income"]);
// A $ billion revision's colour deepens up to this size
export const REVISION_ABS_CLAMP = 50;
export const dollarTone = (abs) => (abs == null ? null : tileTone((Math.max(-REVISION_ABS_CLAMP, Math.min(REVISION_ABS_CLAMP, abs)) / REVISION_ABS_CLAMP) * 3, "neutral"));

const MINUS = "\u2212";
/** "+8.1%", "−0.6%", "0.0%". */
export function formatPct(pct) {
  if (pct == null || !Number.isFinite(pct)) return "—";
  const text = Math.abs(pct) >= 100 ? Math.abs(pct).toFixed(0) : Math.abs(pct).toFixed(1);
  if (Number(text) === 0) return "0.0%";
  return `${pct < 0 ? MINUS : "+"}${text}%`;
}

/** A value in its unit: "$1,853bn" or an index "331.8". */
export const formatLevel = (value, unit) => formatValue(value, unit === "usd_bn" ? "usd_bn" : "index", { decimals: unit === "usd_bn" ? 0 : 1 });

/** "FY2026" for a fiscal year, "2026" for a calendar year. */
export const yearLabel = (period, periodType) => (periodType === "fiscal_year_us" ? `FY${period}` : String(period));

/**
 * The headline: the deficit in the new baseline's first projected year
 * and how far it moved. "CBO's February 2026 baseline put the FY2026
 * deficit at $1,853bn, $139bn more than its January 2025 baseline did."
 */
export function baselineHeadline(file) {
  const deficit = file?.series?.find((s) => s.id === "deficit_total");
  if (!deficit) return null;
  const year = String(file.new.id).slice(0, 4);
  const change = deficit.change.find((c) => c.period === year);
  const level = deficit.new.find((p) => p.period === year);
  if (!change || !level) return null;
  const size = formatValue(Math.abs(change.abs), "usd_bn", { decimals: 0 });
  const way = change.abs >= 0 ? "more" : "less";
  return `CBO's ${file.new.label} baseline put the FY${year} deficit at ${formatLevel(level.value, "usd_bn")}, ${size} ${way} than its ${file.old.label} baseline did.`;
}

/** Every year any series revises, in order. */
const changeYears = (series) => [...new Set(series.flatMap((s) => s.change.map((c) => c.period)))].sort();

function RevisionHeatMap({ file, years }) {
  const groups = file.groups.map((g) => ({ ...g, series: file.series.filter((s) => s.group === g.id) })).filter((g) => g.series.length);
  return (
    <div className="cbo-heatmap-scroll">
      <table className="cbo-heatmap">
        <caption className="policy-sr-only">
          Revision between CBO&apos;s {file.old.label} and {file.new.label} baselines, by series and year, as a share of the {file.old.label} value
        </caption>
        <thead>
          <tr>
            <th scope="col" className="cbo-heatmap-name">
              Series
            </th>
            {years.map((y) => (
              <th key={y} scope="col">
                {y}
              </th>
            ))}
          </tr>
        </thead>
        {groups.map((g) => (
          <tbody key={g.id}>
            <tr className="cbo-heatmap-group">
              <th scope="colgroup" colSpan={years.length + 1}>
                <TitleIcon name={GROUP_ICONS[g.id]} size={15} className="cbo-heatmap-group-icon" />
                {g.label}
                {CBO_NOTES[g.id] && <InfoTip label={g.label} content={CBO_NOTES[g.id]} />}
                <span className="cbo-heatmap-group-years">{g.series[0].period_type === "fiscal_year_us" ? "fiscal years" : "calendar years"}</span>
              </th>
            </tr>
            {g.series.map((s) => {
              const byYear = Object.fromEntries(s.change.map((c) => [c.period, c]));
              const oldBy = Object.fromEntries(s.old.map((p) => [p.period, p.value]));
              const newBy = Object.fromEntries(s.new.map((p) => [p.period, p.value]));
              return (
                <tr key={s.id}>
                  <th scope="row" className="cbo-heatmap-name">
                    {s.label}
                    {CBO_NOTES[s.id] && <InfoTip label={s.label} content={CBO_NOTES[s.id]} />}
                  </th>
                  {years.map((y) => {
                    const c = byYear[y];
                    if (!c) return <td key={y} className="is-empty" aria-label={`${s.label}, ${yearLabel(y, s.period_type)}: not in both baselines`} />;
                    const byDollars = DOLLAR_ROWS.has(s.id);
                    const tone = byDollars ? dollarTone(c.abs) : revisionTone(c.pct);
                    const shown = byDollars ? formatValue(c.abs, "usd_bn", { decimals: 0, plus: true }) : formatPct(c.pct);
                    const words = `${s.label}, ${yearLabel(y, s.period_type)}: ${formatLevel(oldBy[y], s.unit)} in ${file.old.label}, ${formatLevel(newBy[y], s.unit)} in ${file.new.label} (${byDollars ? `${shown}, ${formatPct(c.pct)} on a small base` : formatPct(c.pct)})`;
                    return (
                      <td key={y} title={words}>
                        <span className="cbo-heatmap-tile" style={tone ? { background: tone.backgroundVar, color: tone.textVar } : undefined}>
                          <span aria-hidden="true">{shown}</span>
                          <span className="policy-sr-only">{words}</span>
                        </span>
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        ))}
      </table>
    </div>
  );
}

function RevisionLegend({ file }) {
  const stops = [-10, -6, -3, -1, 0, 1, 3, 6, 10].map((p) => revisionTone(p).backgroundVar);
  return (
    <div className="cbo-legend">
      <span className="cbo-legend-scale">
        <span>Lower in {file.new.label}</span>
        <span className="cbo-legend-bar" style={{ background: `linear-gradient(to right, ${stops.join(", ")})` }} aria-hidden="true" />
        <span>Higher</span>
      </span>
      <InfoTip label="Which baselines" content={`${file.old.label} and ${file.new.label}: CBO's two latest budget baselines. ${CBO_NOTES.baselines}`} />
      <span className="cbo-legend-note">Revision as a share of the {file.old.label} value; deepest at ±{REVISION_CLAMP}% or more. Not good or bad.</span>
    </div>
  );
}

function MiniTooltip({ active, payload, label, series, file }) {
  if (!active || !payload?.length) return null;
  const row = payload[0].payload;
  return (
    <div className="chart-tooltip">
      <p className="chart-tooltip-label">{yearLabel(label, series.period_type)}</p>
      {row.old != null && (
        <div className="chart-tooltip-row">
          <span className="chart-tooltip-swatch" style={{ background: CHART_COLOURS.before }} />
          <span>
            {file.old.label}: {formatLevel(row.old, series.unit)}
          </span>
        </div>
      )}
      {row.new != null && (
        <div className="chart-tooltip-row">
          <span className="chart-tooltip-swatch" style={{ background: CHART_COLOURS.after }} />
          <span>
            {file.new.label}: {formatLevel(row.new, series.unit)}
          </span>
        </div>
      )}
    </div>
  );
}

/** One series' two baselines as a small line chart. */
function MiniChart({ series, file }) {
  const rows = useMemo(() => {
    const years = [...new Set([...series.old, ...series.new].map((p) => p.period))].sort();
    const o = Object.fromEntries(series.old.map((p) => [p.period, p.value]));
    const n = Object.fromEntries(series.new.map((p) => [p.period, p.value]));
    return years.map((y) => ({ period: y, old: o[y] ?? null, new: n[y] ?? null }));
  }, [series]);
  const axis = lineAxis(rows.flatMap((r) => [r.old, r.new]).filter((v) => v != null));
  const tickFmt = (v) => (series.unit === "usd_bn" ? formatValue(v, "usd_bn", { decimals: tickDecimals(axis.ticks) }) : formatValue(v, "index", { decimals: tickDecimals(axis.ticks) }));
  const first = series.change[0];
  return (
    <figure className="cbo-mini">
      <figcaption>
        <span className="cbo-mini-title">{series.label}</span>
        {first && (
          <span className="cbo-mini-change">
            {yearLabel(first.period, series.period_type)}–{yearLabel(series.change.at(-1).period, series.period_type)}: {formatPct(average(series.change))} on average
          </span>
        )}
      </figcaption>
      <div className="cbo-mini-plot" role="img" aria-label={`${series.label}: ${file.old.label} and ${file.new.label} baselines`}>
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={rows} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
            <CartesianGrid {...GRID_PROPS} />
            <XAxis dataKey="period" tick={TICK_STYLE} axisLine={AXIS_LINE} tickLine={false} interval="preserveStartEnd" minTickGap={16} />
            <YAxis domain={axis.domain} ticks={axis.ticks} tickFormatter={tickFmt} tick={TICK_STYLE} axisLine={false} tickLine={false} width={tickWidth(axis.ticks, tickFmt)} />
            <Tooltip {...TOOLTIP_PROPS} content={(props) => <MiniTooltip {...props} series={series} file={file} />} />
            <Line type="linear" dataKey="old" name={file.old.label} stroke={CHART_COLOURS.before} strokeWidth={1.75} strokeDasharray="4 3" dot={false} isAnimationActive={false} connectNulls={false} />
            <Line type="linear" dataKey="new" name={file.new.label} stroke={CHART_COLOURS.after} strokeWidth={2.25} dot={false} isAnimationActive={false} connectNulls={false} />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </figure>
  );
}

/** The mean revision across the years both baselines cover, in per cent. */
function average(change) {
  const pcts = change.map((c) => c.pct).filter((p) => p != null);
  return pcts.length ? pcts.reduce((a, b) => a + b, 0) / pcts.length : null;
}

function ChangesTable({ file, series }) {
  return (
    <div className="ls-table-wrapper cbo-table-wrapper">
      <table className="ls-table cbo-table">
        <caption className="policy-sr-only">
          Each series in CBO&apos;s {file.old.label} and {file.new.label} baselines, by year, and the change
        </caption>
        <thead>
          <tr>
            <th scope="col">Series</th>
            <th scope="col">Year</th>
            <th scope="col">{file.old.label}</th>
            <th scope="col">{file.new.label}</th>
            <th scope="col">Change</th>
            <th scope="col">Change, %</th>
          </tr>
        </thead>
        <tbody>
          {series.flatMap((s) => {
            const o = Object.fromEntries(s.old.map((p) => [p.period, p.value]));
            return s.new
              .filter((p) => o[p.period] != null)
              .map((p, i) => {
                const c = s.change.find((x) => x.period === p.period);
                return (
                  <tr key={`${s.id}-${p.period}`}>
                    <th scope="row">{i === 0 ? s.label : <span className="policy-sr-only">{s.label}</span>}</th>
                    <td>{yearLabel(p.period, s.period_type)}</td>
                    <td>{formatLevel(o[p.period], s.unit)}</td>
                    <td>{formatLevel(p.value, s.unit)}</td>
                    <td>{s.unit === "usd_bn" ? formatValue(c?.abs, "usd_bn", { decimals: 1, plus: true }) : formatValue(c?.abs, "index", { decimals: 2, plus: true })}</td>
                    <td>{formatPct(c?.pct)}</td>
                  </tr>
                );
              });
          })}
        </tbody>
      </table>
    </div>
  );
}

/**
 * What changed between CBO's last two baselines (PLAN-US.md section 10): a
 * heat map of each series' revision by year, a small chart of both
 * baselines per series for the chosen group, and a table. From
 * cbo_baseline_changes.json, which reads both baselines from US-CBO/cbo-data.
 * Based on the CBO baseline tracker by Max Ghenis and Pavel Makarchuk.
 *
 * @param {Object} props
 * @param {Object} props.card - { id, title, icon, line }
 */
export default function CboBaselineChanges({ card }) {
  const file = useDataFile(FILES.cboBaselineChanges, PARSE.cboBaselineChanges);
  const [view, setView] = useState("chart");
  const data = file.rows;
  const [group, setGroup] = useUrlParam("cbo-group", "budget", (t) => t);
  const [measure, setMeasure] = useUrlParam("cbo-measure", "deficit", (t) => (BUDGET_MEASURES.some((m) => m.value === t) ? t : "deficit"));
  const [unit, setUnit] = useUrlParam("cbo-unit", "level", (t) => (BUDGET_UNITS.some((u) => u.value === t) ? t : "level"));
  if (file.status !== "ready" || !data?.series?.length) {
    return <CardState title={card.title} icon={card.icon ?? "refresh"} status={file.status === "ready" ? "missing" : file.status} line={card.line} />;
  }
  const years = changeYears(data.series);
  const budget = group === "budget";
  // Budget totals: the chosen measure's series; other groups: all of theirs
  const chosen = budget ? measureSeries(data, measure) : data.series.filter((s) => s.group === group);
  const groupLabel = data.groups.find((g) => g.id === group)?.label ?? group;
  const credit = data.credit;
  const ffRow = data.convention_check?.rows?.find((r) => r.baseline === data.new.id && r.period === String(data.new.id).slice(0, 4));

  const csv = () =>
    buildChartCsv({
      title: `${card.title}: ${data.old.label} and ${data.new.label}`,
      units: "$ billion (budget, programs, income); index (prices)",
      source: `Congressional Budget Office, ${data.source.repo} at ${data.source.commit.slice(0, 12)}. ${credit.text}.`,
      licence: data.licence,
      columns: [
        { key: "series", label: "Series" },
        { key: "unit", label: "Unit" },
        { key: "year", label: "Year" },
        { key: "old", label: data.old.label, decimals: 3 },
        { key: "new", label: data.new.label, decimals: 3 },
        { key: "abs", label: "Change", decimals: 3 },
        { key: "pct", label: "Change (%)", decimals: 2 },
      ],
      rows: chosen.flatMap((s) => {
        const o = Object.fromEntries(s.old.map((p) => [p.period, p.value]));
        const n = Object.fromEntries(s.new.map((p) => [p.period, p.value]));
        return s.change.map((c) => ({ series: s.label, unit: s.unit === "usd_bn" ? "$ billion" : "index", year: yearLabel(c.period, s.period_type), old: o[c.period], new: n[c.period], abs: c.abs, pct: c.pct }));
      }),
      notes: [data.convention_check?.note].filter(Boolean),
    });

  return (
    <ChartCard
      id={card.id}
      title={card.title}
      icon={card.icon}
      summary={baselineHeadline(data)}
      viewToggle={<ViewToggle value={view} onChange={setView} name={card.title} />}
      controls={
        <ControlBar
          name={card.title}
          options={[
            {
              label: view === "table" ? "Table for" : "Charts for",
              value: group,
              onChange: setGroup,
              options: data.groups.map((g) => ({ value: g.id, label: g.label })),
            },
            ...(budget
              ? [
                  { label: "Measure", value: measure, onChange: setMeasure, options: BUDGET_MEASURES.map(({ value, label }) => ({ value, label })) },
                  ...(view === "table" ? [] : [{ label: "Unit", value: unit, onChange: setUnit, options: BUDGET_UNITS }]),
                ]
              : []),
          ]}
        />
      }
      download={{ filename: card.id, csv, html: true }}
      // Two projections: their own dates, not the tab's latest data and next release
      dates={{ text: `${data.old.label} and ${data.new.label} baselines`, own: true }}
      info={{
        shows: `${card.line} The heat map gives each series' revision from the ${data.old.label} baseline to the ${data.new.label} one, by year; the small charts show both baselines for the chosen group.`,
        read: [
          `Each tile is the ${data.new.label} value's change on the ${data.old.label} value, as a share of the ${data.old.label} value: teal where it is higher, grey where it is lower, deepest at ±${REVISION_CLAMP}% or more. Neither is good or bad.`,
          `In the small charts, the dashed grey line is the ${data.old.label} baseline and the teal line the ${data.new.label} one.`,
          "Budget rows are federal fiscal years (October to September, named by the year they end); prices and income are calendar years.",
        ],
        how: [
          `Both baselines come from CBO's own files in ${data.source.repo}, read at a pinned commit; the build stops if either baseline lacks a series.`,
          "Budget totals are CBO's totals for the whole budget: revenue, all outlays (mandatory, discretionary and net interest) and the deficit, outlays minus revenue.",
          "The deficit's revision equals CBO's own total change in the deficit since the previous baseline (chg_deficit_net_total in its ten-year budget file).",
          "CPI-U and chained CPI-U are calendar-year averages of the monthly index in each baseline.",
          ffRow
            ? `Convention: cbo-data's ten-year budget counts Fannie Mae and Freddie Mac in mandatory outlays, so its FY${ffRow.period} deficit is ${formatLevel(-ffRow.cbo_data_deficit, "usd_bn")}. CBO's eval-projections repo, used for the forecast history, lists them on their own line (${formatValue(ffRow.eval_projections_fannie_freddie, "usd_bn", { decimals: 1 })} that year) and leaves them out of its totals, so its deficit is ${formatLevel(-ffRow.eval_projections_deficit, "usd_bn")}. With that line added back, the two agree in every year of both baselines.`
            : null,
        ].filter(Boolean),
        caveats: [
          "Income on tax returns is CBO's projection of amounts reported on individual income tax returns (its revenue detail tables), not national accounts income.",
          `Other income starts from a low base ($4-13 billion a year), so its percentage revisions run to hundreds of percent: its heat-map row shows and is coloured by the $ billion change (deepest at ±$${REVISION_ABS_CLAMP} billion); the tooltip and table keep the percentage.`,
          CBO_NOTES.baselines,
          CBO_NOTES.revenue,
          `The first year in each baseline is the one just ended, so the ${data.new.label} baseline's FY${Number(String(data.new.id).slice(0, 4)) - 1} is close to the outturn while the ${data.old.label} one projected it.`,
          "SNAP, SSI, unemployment compensation and Social Security are adjusted for shifts in payment dates, the version CBO published for both baselines.",
        ],
        sources: [
          { label: credit.text, href: credit.url, note: "PolicyEngine's CBO baseline tracker, whose comparison this card extends" },
          { label: `Congressional Budget Office, ${data.source.repo} (public domain)`, href: data.source.url, note: `Commit ${data.source.commit.slice(0, 12)}` },
          ...(data.source_files ?? []).map((f) => ({ label: f.name, note: `sha256 ${String(f.sha256).slice(0, 12)}…` })),
        ],
      }}
    >
      {view === "table" ? (
        <div className="chart-plot">
          <ChangesTable file={data} series={chosen} />
        </div>
      ) : (
        <div className="chart-plot cbo-changes">
          <RevisionLegend file={data} />
          <RevisionHeatMap file={data} years={years} />
          <h4 className="cbo-minis-heading">{groupLabel}: both baselines</h4>
          {budget ? (
            <BudgetTotals file={data} measure={measure} unit={unit} />
          ) : (
            <div className="cbo-minis">
              {chosen.map((s) => (
                <MiniChart key={s.id} series={s} file={data} />
              ))}
            </div>
          )}
        </div>
      )}
    </ChartCard>
  );
}
