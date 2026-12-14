import { HeatMapLegend, rowHasBaseline, withWindow } from "../heatmap/HeatMap";
import useDataFile from "../../hooks/useDataFile";
import { useManifest } from "../../hooks/useManifest";
import { useRegistry } from "../../utils/registryContext";
import { FILES, PARSE } from "../../utils/dataContract";
import { DEFAULT_BASELINE, baselineLabel } from "../../utils/deviation";
import { formatDate, formatPeriod, periodOrdinal } from "../../utils/periods";
import { zStep } from "../../utils/deviation";
import { unitWords } from "../../utils/values";
import { GLOSSARY } from "../methodology/glossary";
import "./MethodsContent.css";

const FREQUENCY = { M: "Monthly", Q: "Quarterly", A: "Annual", Y: "Annual", W: "Weekly", D: "Daily" };

const TRANSFORM = {
  level: "As published",
  pct_change_12m: "Change on a year earlier",
  pct_change_4q: "Change on a year earlier",
  pct_change_3m_on_3m: "3 months on the previous 3",
  ratio: "Ratio",
};

const LICENCE = { "OGL-UK-3.0": "Open Government Licence v3.0" };

/**
 * A series' lag: the file's own typical_lag when it gives one, else the
 * time from the end of its latest period to the release that published it
 * ("about 3 weeks"). A 3-month window keyed by its middle month ends a
 * month later.
 */
export function releaseLag(entry) {
  if (entry?.typical_lag) return entry.typical_lag;
  const released = entry?.release?.last_release;
  const ordinal = periodOrdinal(entry?.data_through);
  if (!released || !Number.isFinite(ordinal)) return null;
  const end = ordinal + (entry.period_convention === "middle_month_of_rolling_quarter" ? 1 : 0);
  const lastDay = Date.UTC(Math.floor(end / 12), (end % 12) + 1, 0);
  const days = Math.round((Date.parse(`${String(released).slice(0, 10)}T00:00:00Z`) - lastDay) / 86400000);
  if (!Number.isFinite(days) || days < 0) return null;
  if (days < 14) return `${days} ${days === 1 ? "day" : "days"}`;
  if (days < 70) return `About ${Math.round(days / 7)} weeks`;
  return `About ${Math.round(days / 30.44)} months`;
}

// The tabs with a heat map, for the baseline comparison
const HEATMAP_TABS = ["prices", "jobs", "pay", "growth", "money_housing", "public_finances"];

/**
 * How the latest readings' shading changes under another baseline window:
 * of the shaded rows, how many move to a paler step, a darker step or the
 * other side of the average.
 */
export function windowShift(files, win) {
  let shaded = 0;
  let paler = 0;
  let darker = 0;
  let flipped = 0;
  for (const data of files) {
    if (!data?.baselineWindows?.[win]) continue;
    const other = withWindow(data, win);
    data.groups.forEach((g, gi) =>
      g.rows.forEach((row, ri) => {
        const alt = other.groups[gi].rows[ri];
        if (!rowHasBaseline(row) || !rowHasBaseline(alt)) return;
        const a = zStep(row.latest?.z);
        const b = zStep(alt.latest?.z);
        if (a == null || b == null) return;
        shaded += 1;
        if (Math.abs(b) < Math.abs(a)) paler += 1;
        if (Math.abs(b) > Math.abs(a)) darker += 1;
        if (a !== 0 && b !== 0 && Math.sign(a) !== Math.sign(b)) flipped += 1;
      }),
    );
  }
  return { shaded, paler, darker, flipped };
}

/** The other baseline windows in words, from the heat-map files. */
function BaselineWindows() {
  const files = [
    useDataFile(FILES.heatmap(HEATMAP_TABS[0]), PARSE.heatmap),
    useDataFile(FILES.heatmap(HEATMAP_TABS[1]), PARSE.heatmap),
    useDataFile(FILES.heatmap(HEATMAP_TABS[2]), PARSE.heatmap),
    useDataFile(FILES.heatmap(HEATMAP_TABS[3]), PARSE.heatmap),
    useDataFile(FILES.heatmap(HEATMAP_TABS[4]), PARSE.heatmap),
    useDataFile(FILES.heatmap(HEATMAP_TABS[5]), PARSE.heatmap),
  ];
  const ready = files.filter((f) => f.status === "ready" && f.rows).map((f) => f.rows);
  const base = baselineLabel(DEFAULT_BASELINE);
  const lines = ["2015-19", "2010-19"].map((win) => ({ win, ...windowShift(ready, win) })).filter((l) => l.shaded > 0);
  return (
    <>
      <p>
        Advanced options on each heat map compare every value with its 2015-19 or 2010-19 average in place of {base}. A longer window takes in
        more years, so its standard deviation is usually larger and the same value sits fewer standard deviations from the average: shades
        mostly get paler. The 2010-19 window also takes in 2010 to 2014, when unemployment, inflation, gilt yields and mortgage rates were mostly
        higher than in 2016-19, so its averages differ too, and a few values move to the other side of the average.
      </p>
      {lines.length > 0 && (
        <ul>
          {lines.map((l) => (
            <li key={l.win}>
              {l.win}: of the {l.shaded} shaded latest readings, {l.paler} move to a paler step, {l.darker} to a darker step and {l.flipped} to the
              other side of the average.
            </li>
          ))}
        </ul>
      )}
      <p>&ldquo;Reset to baseline&rdquo; returns to {base} with shading on.</p>
    </>
  );
}

/** One text card on the methods tab: a title and its body. */
function MethodCard({ id, title, children }) {
  return (
    <div id={id} className="ls-card method-card">
      <div className="chart-header">
        <h3>
          <span className="title-text">{title}</span>
        </h3>
      </div>
      <div className="method-body">{children}</div>
    </div>
  );
}

/** The registry table: one row per series file, from the files themselves. */
export function SeriesRegistryTable({ registry, sources = {} }) {
  if (!registry.length) {
    return <p>The list of series appears here once the data job has written its files.</p>;
  }
  return (
    <div className="ls-table-wrapper method-registry">
      <table className="ls-table">
        <caption className="policy-sr-only">Every series on the dashboard, with its source</caption>
        <thead>
          <tr>
            <th scope="col">Series</th>
            <th scope="col">Publisher</th>
            <th scope="col">Dataset and ID</th>
            <th scope="col">Frequency</th>
            <th scope="col">Typical lag</th>
            <th scope="col">Shown as</th>
            <th scope="col">Data through</th>
            <th scope="col">Next release</th>
            <th scope="col">Licence</th>
            <th scope="col">Endpoint</th>
          </tr>
        </thead>
        <tbody>
          {registry.map((s) => {
            const src = s.source ?? {};
            const status = sources[s.id]?.status;
            return (
              <tr key={s.id}>
                <th scope="row">
                  {s.label ?? s.id}
                  {status === "stale" && <span className="card-stale"> Not updated since {formatDate(sources[s.id]?.last_release)}</span>}
                </th>
                <td>{src.publisher ?? "—"}</td>
                <td>{[src.dataset, src.series_id].filter(Boolean).join(" ") || "—"}</td>
                <td>{FREQUENCY[s.frequency] ?? s.frequency ?? "—"}</td>
                <td>{releaseLag(s) ?? "—"}</td>
                <td>
                  {s.transform_label ?? TRANSFORM[s.transform] ?? s.transform ?? "—"}
                  {(s.transform ?? "level") === "level" && s.unit && unitWords(s.unit) ? `, ${unitWords(s.unit)}` : ""}
                </td>
                <td>{s.data_through ? formatPeriod(s.data_through, { short: true }) : "—"}</td>
                <td>{s.release?.next_release ? formatDate(String(s.release.next_release)) : "—"}</td>
                <td>
                  {LICENCE[src.licence] ? (
                    // Short in the table, so the endpoint has room; in full on hover and for screen readers
                    <abbr title={LICENCE[src.licence]}>OGL v3.0</abbr>
                  ) : (
                    src.licence ?? "—"
                  )}
                </td>
                <td className="method-endpoint">
                  {src.url ? (
                    <a href={String(src.url)} target="_blank" rel="noreferrer">
                      <code>{String(src.url)}</code>
                    </a>
                  ) : (
                    "—"
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/**
 * The Sources and methods tab (PLAN.md section 4): what the dashboard
 * shows, the baseline and colour rule (with the heat map's legend), every
 * series from the registry (the series files' own metadata, read at
 * build), how Updated and Data through are set, the model versions and
 * revisions, the release calendar and the glossary.
 */
export default function MethodsContent() {
  const { registry, updated, checked } = useRegistry();
  const manifest = useManifest();
  const calendar = useDataFile(FILES.calendar, PARSE.calendar);
  const pe = manifest?.policyengine;
  const base = baselineLabel(DEFAULT_BASELINE);
  const terms = Object.entries(GLOSSARY);
  return (
    <div className="results-container">
      <section className="report-section methods-grid" aria-label="Sources and methods">
        <MethodCard id="method-shows" title="What the dashboard shows">
          <p>
            The dashboard tracks UK prices, jobs, pay and incomes, output and spending, money and housing, and the public finances, from official
            statistics. Each tab opens with a heat map of its measures, then a chart for each group of them.
          </p>
          <p>
            It reports the figures as published. It does not forecast, and it does not rate a figure as good or bad. The Households tab adds
            PolicyEngine UK calculations of benefit uprating, the triple lock and fiscal drag.
          </p>
        </MethodCard>
        <MethodCard id="method-not-shown" title="What the dashboard does not show">
          <ul>
            <li>
              The Ofgem energy price cap and the National Living Wage&apos;s bite (its share of median pay): neither has a machine-readable source
              yet. Both are planned for version 1.1.
            </li>
            <li>The OBR&apos;s monthly borrowing profile: no published source was found. Version 1.1.</li>
            <li>
              Company incorporations: each quarterly Companies House file holds only the latest 6 months, so there is no history for a change on a
              year earlier or a 2016-19 average.
            </li>
            <li>GfK consumer confidence and the S&amp;P Global PMIs: both need a paid licence.</li>
            <li>
              Nowcasts: version 1 has no estimate of figures not yet published, such as real household income or poverty by income decile this
              year. These are planned for version 2.
            </li>
          </ul>
        </MethodCard>
        <MethodCard id="method-baseline" title="The baseline and colour rule">
          <p>
            Each value is compared with its own average over {base} ({formatPeriod(DEFAULT_BASELINE.start)} to {formatPeriod(DEFAULT_BASELINE.end)}),
            the last four years before the pandemic. The distance is measured in standard deviations of the {base} values: z = (value − average) ÷
            standard deviation.
          </p>
          <p>
            Series that start after 2016 use the years they have and carry a &ldquo;Short baseline&rdquo; flag. Series with fewer than 24 monthly or 8
            quarterly values before 2020 are not shaded.
          </p>
          <HeatMapLegend baseline={DEFAULT_BASELINE} />
        </MethodCard>
        <MethodCard id="method-windows" title="Other baseline windows">
          <BaselineWindows />
        </MethodCard>
        <MethodCard id="method-series" title="Every series">
          <SeriesRegistryTable registry={registry} sources={manifest?.sources ?? {}} />
        </MethodCard>
        <MethodCard id="method-dates" title="Updated and Data through">
          <p>
            &ldquo;Updated&rdquo; is when the data job last changed a data file{updated ? ` (${updated})` : ""}. The job checks every source each
            weekday{checked ? `; it last ran without error on ${checked}` : ""}.
          </p>
          <p>
            &ldquo;Data through&rdquo; is the latest period with a published value. A card that plots series ending in different periods names the
            latest and the earliest. A source is marked &ldquo;Not updated since&rdquo; when its expected release has passed by two working days
            with no new value.
          </p>
        </MethodCard>
        <MethodCard id="method-versions" title="Model versions and revisions">
          <p>
            {pe?.version || pe?.policyengine_uk
              ? `The household figures use PolicyEngine ${pe.version ?? ""}${pe.policyengine_uk ? ` with PolicyEngine UK ${pe.policyengine_uk}` : ""}.`
              : "The household figures name the PolicyEngine UK version they use once they are published."}
          </p>
          <p>
            Publishers revise figures after first release. The dashboard shows the latest published values, except where a rule uses the figure
            published at the time. Benefit uprating and the triple lock use September CPI as first published in October. The triple lock&apos;s
            earnings input is May to July average weekly earnings growth as published in ONS&apos;s October release, the figure DWP uses.
          </p>
        </MethodCard>
        <MethodCard id="method-calendar" title="Release calendar">
          {calendar.rows?.releases?.length ? (
            <ul className="method-calendar">
              {calendar.rows.releases.map((r) => (
                <li key={r.id}>
                  <span className="method-calendar-date">{formatDate(r.date)}</span> {r.label}
                  {r.publisher ? ` (${r.publisher})` : ""}
                </li>
              ))}
            </ul>
          ) : (
            <p>
              {calendar.status === "loading"
                ? "Loading release dates…"
                : calendar.status === "error"
                  ? "Release dates could not be loaded. Try reloading the page."
                  : calendar.status === "ready"
                    ? "No releases are scheduled in the next few weeks."
                    : "Release dates appear here once the calendar file is published."}
            </p>
          )}
          {(calendar.rows?.notes ?? []).map((n) => (
            <p key={`${n.publisher}-${n.label}`}>{n.note}</p>
          ))}
        </MethodCard>
        <MethodCard id="method-glossary" title="Glossary">
          {terms.length ? (
            <dl className="method-glossary">
              {terms.map(([key, { term, meaning }]) => (
                <div key={key} id={`term-${key}`}>
                  <dt>{term}</dt>
                  <dd>{meaning}</dd>
                </div>
              ))}
            </dl>
          ) : null}
        </MethodCard>
      </section>
    </div>
  );
}
