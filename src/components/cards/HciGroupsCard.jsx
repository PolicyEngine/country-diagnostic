import { useMemo, useState } from "react";
import ChartCard from "../ChartCard";
import ControlBar from "../ControlBar";
import { markedItem } from "../InfoSections";
import ViewToggle from "../ViewToggle";
import InfoTip from "../InfoTip";
import LegendBox from "../legend/LegendBox";
import { HistoryChart } from "../charts/HistoryChart";
import CardState from "./CardState";
import HciDotPlot, { dotColour } from "./hci/HciDotPlot";
import { ChipSelect, ResetButton } from "./hci/HciOptions";
import useUrlParam from "./hci/useUrlParam";
import {
  HCI_DEFAULTS,
  HCI_PARAMS,
  HCI_SECTIONS,
  formatPts,
  groupRows,
  hciCsv,
  hciHeadline,
  isProvisional,
  niceAxis,
  periodWords,
  readMeasure,
  readSections,
  readView,
  shownRows,
} from "./hci/hciData";
import useDataFile, { useDataFiles } from "../../hooks/useDataFile";
import { useManifest } from "../../hooks/useManifest";
import { FILES, PARSE } from "../../utils/dataContract";
import { CHART_COLOURS, SERIES_COLOURS, fittedAxis } from "../../utils/chartTheme";
import { DEFAULT_BASELINE, baselineLabel } from "../../utils/deviation";
import { staleSource } from "../../utils/headline";
import { formatPeriod } from "../../utils/periods";
import { formatValue } from "../../utils/values";
import "./cards.css";

export { groupName, groupInfo, hciHeadline } from "./hci/hciData";

// The manifest's sources behind the HCI groups file (any one stale marks the card)
const HCI_SOURCES = ["hci_all", "hci_decile_1", "hci_decile_10", "hci_retired", "hci_private_renter"];

// The groups with a monthly history (a series file each), by section, in
// the over-time view's colours; all households is the grey dashed line
const HISTORY = [
  { key: "decile_1", series: "hci_decile_1", section: "income", name: "Lowest-income tenth", colour: SERIES_COLOURS[0] },
  { key: "decile_10", series: "hci_decile_10", section: "income", name: "Highest-income tenth", colour: SERIES_COLOURS[1] },
  { key: "private_renter", series: "hci_private_renter", section: "housing", name: "Private renters", colour: SERIES_COLOURS[2] },
  { key: "retired", series: "hci_retired", section: "retirement", name: "Retired", colour: SERIES_COLOURS[3] },
];
const ALL_LINE = { key: "all", series: "hci_all", name: "All households", colour: SERIES_COLOURS[4], dash: "6 3" };
// The over-time view starts at the 2016-19 baseline
const TIME_FROM = DEFAULT_BASELINE.start;

/** The dataset's page on ONS, from the release's file link (…/file?uri=/economy/…/<dataset>/<edition>/<file>.xlsx). */
export function datasetPage(file) {
  const m = /[?&]uri=(\/[^&]+)/.exec(String(file ?? ""));
  if (!m) return null;
  const parts = m[1].split("/").filter(Boolean);
  return parts.length > 3 ? `https://www.ons.gov.uk/${parts.slice(0, -2).join("/")}` : null;
}

/** The over-time view's rows from the loaded series: one per month since 2016, in the chosen measure. */
export function timeRows(observationsByKey, lines, measure) {
  const all = new Map((observationsByKey.all ?? []).map((o) => [o.period, o.value]));
  const drawn = [ALL_LINE, ...lines].filter((h) => observationsByKey[h.key]?.length);
  const periods = [...new Set(drawn.flatMap((h) => observationsByKey[h.key].map((o) => o.period)))].filter((p) => p >= TIME_FROM).sort();
  const byKey = Object.fromEntries(drawn.map((h) => [h.key, new Map(observationsByKey[h.key].map((o) => [o.period, o.value]))]));
  const rows = periods.map((period) => {
    const row = { period };
    for (const h of drawn) {
      const v = byKey[h.key].get(period);
      const base = all.get(period);
      row[h.key] = v == null ? null : measure === "diff" ? (base == null ? null : Math.round((v - base) * 10) / 10) : v;
    }
    return row;
  });
  return { rows, series: drawn.filter((h) => measure !== "diff" || h.key !== "all") };
}

/**
 * The Household Costs Indices by household group (hci_groups.json): a
 * grouped dot chart of the latest 12-month rate (or the difference from
 * all households) for the sections chosen, with all households and CPI as
 * reference lines; or, over time, the groups that have a monthly history
 * against all households since 2016. The choices sit behind Options and
 * are kept in the address.
 */
export default function HciGroupsCard({ card }) {
  const file = useDataFile(FILES.hciGroups, PARSE.hciGroups);
  const cpiFile = useDataFile(FILES.series("cpi"), PARSE.series);
  const manifest = useManifest();
  const [table, setTable] = useState("chart");
  const [showText, setShowText] = useUrlParam(HCI_PARAMS.show, HCI_DEFAULTS.show, (t) => readSections(t).join(","));
  const [view, setView] = useUrlParam(HCI_PARAMS.view, HCI_DEFAULTS.view, readView);
  const [measure, setMeasure] = useUrlParam(HCI_PARAMS.measure, HCI_DEFAULTS.measure, readMeasure);
  const sections = readSections(showText);
  const lines = HISTORY.filter((h) => sections.includes(h.section));
  const historyNames = view === "time" ? [ALL_LINE, ...lines].map((h) => FILES.series(h.series)) : [];
  const history = useDataFiles(historyNames, PARSE.series);
  // Settled only once every file asked for has a state of its own (the
  // first state after a switch to Over time is the empty list's)
  const historySettled = historyNames.length > 0 && historyNames.every((n) => history.states?.[n] && history.states[n] !== "loading");
  const time = useMemo(() => {
    if (view !== "time" || !historySettled || history.status !== "ready") return null;
    const chosen = HISTORY.filter((h) => readSections(showText).includes(h.section));
    const observations = Object.fromEntries([ALL_LINE, ...chosen].map((h) => [h.key, history.files[FILES.series(h.series)]?.observations ?? []]));
    return timeRows(observations, chosen, measure);
  }, [view, historySettled, history.status, history.files, showText, measure]);
  const data = file.rows;

  if (file.status !== "ready" || !data) {
    return <CardState title={card.title} icon={card.icon} status={file.status === "ready" ? "missing" : file.status} line={card.line} />;
  }

  const rateFmt = (v) => formatValue(v, data.unit, { decimals: 1 });
  const fmt = measure === "diff" ? (v) => formatPts(v) : rateFmt;
  const period = periodWords(data);
  const provisional = isProvisional(data.label);
  const { all, rows: allRows } = groupRows(data.groups);
  const rows = shownRows(allRows, sections);
  const cpiObs = cpiFile.rows?.observations?.find((o) => o.period === data.period) ?? null;
  const cpi = cpiObs?.value ?? null;
  const refs = [
    all != null && { key: "all", label: "All households", short: "All", value: measure === "diff" ? 0 : all, text: rateFmt(all) },
    cpi != null && { key: "cpi", label: "CPI", short: "CPI", value: measure === "diff" ? Math.round((cpi - (all ?? 0)) * 10) / 10 : cpi, text: rateFmt(cpi) },
  ].filter(Boolean);
  const key = measure === "diff" ? "diff" : "value";
  // Little room at the ends: the values are in a column of their own
  const axis = niceAxis([...rows.map((r) => r[key]), ...refs.map((r) => r.value)], { pad: 0.15 });
  const summary = hciHeadline(rows, period, rateFmt);
  const isDefault = showText === HCI_DEFAULTS.show && view === HCI_DEFAULTS.view && measure === HCI_DEFAULTS.measure;
  const reset = () => {
    setShowText(HCI_DEFAULTS.show);
    setView(HCI_DEFAULTS.view);
    setMeasure(HCI_DEFAULTS.measure);
  };
  const noHistory = HCI_SECTIONS.filter((s) => sections.includes(s.key) && !HISTORY.some((h) => h.section === s.key));
  const source = data.source ?? {};
  const licence = source.licence ?? null;
  const stale = HCI_SOURCES.map((id) => ({ series: { id, label: manifest?.sources?.[id]?.label ?? id }, source: staleSource(id, manifest) })).filter((x) => x.source);
  const csv = () =>
    hciCsv({ title: card.title, view, measure, period, rows, all, cpi, timeRows: time?.rows ?? [], timeSeries: time?.series ?? [], licence });
  const timeAxis = time ? fittedAxis(time.rows.flatMap((r) => time.series.map((s) => r[s.key]))) : null;

  const options = [
    {
      label: "Show groups",
      multi: true,
      summary: sections.length === HCI_SECTIONS.length ? "All groups" : `${sections.length} of ${HCI_SECTIONS.length} groups`,
      control: (
        <ChipSelect
          options={HCI_SECTIONS.map((s) => ({ value: s.key, label: s.chip, note: view === "time" && !HISTORY.some((h) => h.section === s.key) ? "No history" : undefined }))}
          value={sections}
          onChange={(list) => setShowText(readSections(list.join(",")).join(","))}
        />
      ),
    },
    {
      label: "View",
      value: view,
      onChange: setView,
      options: [
        { value: "latest", label: "Latest" },
        { value: "time", label: "Over time", description: "Since 2016, for the groups with a monthly history" },
      ],
    },
    {
      label: "Measure",
      value: measure,
      onChange: setMeasure,
      options: [
        { value: "rate", label: "12-month rate" },
        { value: "diff", label: "Difference from all households", summary: "Difference" },
      ],
    },
    { label: "Reset", summary: "", control: <ResetButton onReset={reset} isDefault={isDefault} /> },
  ];

  const legendItems =
    view === "time"
      ? [
          ...(time?.series ?? []).map((s) => ({ key: s.key, label: s.name, colour: s.colour, kind: s.dash ? "dash" : "line", dash: s.dash })),
          ...(measure === "diff" ? [{ key: "zero", label: "All households", colour: CHART_COLOURS.reference, kind: "dash" }] : []),
          { key: "band", label: `${baselineLabel()} average period`, colour: CHART_COLOURS.highlight, kind: "band" },
        ]
      : [
          { key: "above", label: "Above all households", colour: dotColour(0.3), kind: "dot" },
          { key: "level", label: "Level with it", colour: CHART_COLOURS.noChange, kind: "dot" },
          { key: "below", label: "Below it", colour: dotColour(-0.3), kind: "dot" },
          { key: "lines", label: "All households and CPI", colour: CHART_COLOURS.reference, kind: "tick" },
        ];

  return (
    <ChartCard
      id={card.id}
      title={card.title}
      icon={card.icon}
      summary={summary}
      controls={<ControlBar name={card.title} options={options} />}
      viewToggle={<ViewToggle value={table} onChange={setTable} name={card.title} />}
      download={{
        filename: card.id,
        csv,
        legendItems: legendItems.map((i) => ({ label: i.label, color: i.colour, ...(i.kind === "line" || i.kind === "dash" ? { type: "line", dash: i.dash } : {}) })),
      }}
      dates={{ text: `Data through ${period}${provisional ? " (provisional)" : ""}`, stale, series: HCI_SOURCES }}
      info={{
        shows:
          view === "time"
            ? "The 12-month rate of the Household Costs Indices since 2016 for the groups with a monthly history, against all households."
            : "Each household group's 12-month rate in the Household Costs Indices, ONS's measure of how costs change for different households.",
        read: [
          view === "time" ? `The shaded years are the ${baselineLabel()} average period the heat maps compare against.` : "Each dot is a group's rate, on the same scale in every panel. The scale does not start at zero, so compare positions, not lengths.",
          view === "time" ? null : "The income tenths are joined from the lowest income to the highest. In the other panels a stem runs from the all-households line, and the last row is the gap between the highest and lowest group.",
          view === "time" ? null : "A dot is light red where a group's costs rose faster than all households' and light blue where they rose more slowly: as on the heat maps, red is worse and blue better.",
          view === "time" ? null : "The two vertical lines mark all households and CPI for the same month. The highest and lowest groups shown are marked.",
          provisional ? markedItem(<span className="row-badge">P</span>, "“P” marks provisional figures, which ONS may revise.") : null,
        ],
        how: [
          "Difference from all households: the group's rate minus all households' rate, in percentage points.",
          "Over time shows the groups with a monthly history here: the lowest- and highest-income tenths, private renters and retired households.",
        ],
        definitions: [
          { term: "Income tenth", meaning: "One tenth of households ranked by income. The lowest-income tenth is the 10% with the lowest incomes." },
          { term: "Mortgagors", meaning: "Owner-occupiers with a mortgage, and other owner-occupiers (ONS's “mortgagor and other owner occupier”)." },
          { term: "Social renters", meaning: "Households renting from a council or housing association, and other renters (ONS's “social and other renter”)." },
        ],
        caveats: [
          "The HCIs include mortgage interest payments, which CPI leaves out, so the two can differ.",
          provisional ? "The latest figures are provisional." : null,
          "Only the latest period is published here for all 19 groups, so the latest view has no period choice.",
          view === "time" && noHistory.length > 0 ? `No monthly history yet for ${noHistory.map((s) => s.chip.toLowerCase()).join(" or ")}.` : null,
        ],
        sources: [
          {
            label: [source.publisher, source.dataset].filter(Boolean).join(", ") || "ONS, Household Costs Indices",
            href: datasetPage(source.file) ?? source.file ?? undefined,
            note: licence ? `Licence: ${licence}` : undefined,
          },
          ...(cpiObs ? [{ label: "ONS, CPI 12-month rate (MM23 D7G7)", href: "https://www.ons.gov.uk/economy/inflationandpriceindices/timeseries/d7g7/mm23" }] : []),
        ],
      }}
    >
      {table === "table" ? (
        view === "time" ? (
          <TimeTable rows={time?.rows ?? []} series={time?.series ?? []} fmt={fmt} />
        ) : (
          <LatestTable rows={rows} all={all} cpi={cpi} period={period} provisional={provisional} rateFmt={rateFmt} measure={measure} />
        )
      ) : view === "time" ? (
        time ? (
          <HistoryChart
            data={time.rows}
            series={time.series}
            xKey="period"
            xFormat={(p) => formatPeriod(p, { short: true })}
            xTickValues={time.rows.filter((r) => r.period.endsWith("-01")).map((r) => r.period)}
            xTickFormat={(p) => String(p).slice(0, 4)}
            yFormat={measure === "diff" ? (v) => (v === 0 ? "0" : formatPts(v).replace(" pts", "")) : (v) => `${v}%`}
            tooltipFormat={fmt}
            yDomain={timeAxis.domain}
            yTicks={timeAxis.ticks}
            highlight={[DEFAULT_BASELINE.start, DEFAULT_BASELINE.end]}
            highlightLabel={baselineLabel()}
            referenceLines={measure === "diff" ? [{ y: 0, label: "All households" }] : []}
            legend={false}
          />
        ) : (
          <p className="chart-plot hci-note">{historySettled ? "The history could not be loaded." : "Loading the history…"}</p>
        )
      ) : (
        <HciDotPlot
          rows={rows}
          measure={measure}
          axis={axis}
          refs={refs}
          fmt={fmt}
          // The difference's ticks carry "pts" only on the last, so they fit a phone
          tickFmt={measure === "diff" ? (v, last) => (last ? formatPts(v) : formatPts(v).replace(" pts", "")) : rateFmt}
          period={period}
          provisional={provisional}
        />
      )}
      {table === "chart" && <LegendBox items={legendItems} label={`${card.title} legend`} />}
    </ChartCard>
  );
}

/** The latest view as a table: sections as group rows, each rate and its difference (the chosen measure first). */
function LatestTable({ rows, all, cpi, period, provisional, rateFmt, measure }) {
  const sections = HCI_SECTIONS.map((s) => ({ ...s, rows: rows.filter((r) => r.section === s.key) })).filter((s) => s.rows.length);
  const cols = measure === "diff" ? ["diff", "value"] : ["value", "diff"];
  const head = { value: `${period}${provisional ? " (P)" : ""}`, diff: "Against all households" };
  const cell = (k, value, diff) => (k === "value" ? rateFmt(value) : diff == null ? "—" : formatPts(diff));
  return (
    <div className="chart-plot ls-table-wrapper">
      <table className="data-table">
        <thead>
          <tr>
            <th scope="col">Household group</th>
            {cols.map((k) => (
              <th key={k} scope="col">
                {head[k]}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {sections.flatMap((s) => [
            <tr key={s.key} className="data-table-group">
              <th scope="colgroup" colSpan={3}>
                {s.label}
              </th>
            </tr>,
            ...s.rows.map((r) => (
              <tr key={r.key}>
                <th scope="row">
                  <span className="row-name">
                    <span className="row-name-text">{r.label}</span>
                    <InfoTip label={r.label} content={[["ONS name", r.group], ["Measure", "Household Costs Indices, all items, 12-month rate"]]} />
                  </span>
                </th>
                {cols.map((k) => (
                  <td key={k}>{cell(k, r.value, r.diff)}</td>
                ))}
              </tr>
            )),
          ])}
          <tr className="data-table-group">
            <th scope="colgroup" colSpan={3}>
              For reference
            </th>
          </tr>
          {all != null && (
            <tr>
              <th scope="row">All households</th>
              {cols.map((k) => (
                <td key={k}>{cell(k, all, 0)}</td>
              ))}
            </tr>
          )}
          {cpi != null && (
            <tr>
              <th scope="row">CPI</th>
              {cols.map((k) => (
                <td key={k}>{cell(k, cpi, all == null ? null : Math.round((cpi - all) * 10) / 10)}</td>
              ))}
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

/** The over-time view as a table: one row per month, one column per line. */
function TimeTable({ rows, series, fmt }) {
  return (
    <div className="chart-plot ls-table-wrapper">
      <table className="data-table">
        <thead>
          <tr>
            <th scope="col">Month</th>
            {series.map((s) => (
              <th key={s.key} scope="col">
                {s.name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.period}>
              <th scope="row">{formatPeriod(r.period)}</th>
              {series.map((s) => (
                <td key={s.key}>{r[s.key] == null ? "—" : fmt(r[s.key])}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
