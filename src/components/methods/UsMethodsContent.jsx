import useDataFile from "../../hooks/useDataFile";
import "./UsMethodsContent.css";

const parseJson = (text) => JSON.parse(text);

const CREDIT_URL = "https://cbo-baseline-tracker.vercel.app";

/** A repo and commit as a link to that commit's tree. */
function CommitLink({ repo, commit }) {
  if (!repo) return null;
  return (
    <a href={`https://github.com/${repo}/tree/${commit}`} target="_blank" rel="noopener noreferrer">
      {repo}
      {commit ? ` at ${String(commit).slice(0, 12)}` : ""}
    </a>
  );
}

/**
 * The US page's Sources and methods (this first slice: the public
 * finances against CBO). The UK's tab is generated from its series
 * registry; the US one follows once the US series land (PLAN-US.md
 * section 12, step 3.3).
 */
export default function UsMethodsContent() {
  const manifest = useDataFile("manifest.json", parseJson).rows;
  const sources = Object.fromEntries((manifest?.sources ?? []).map((s) => [s.id, s]));
  return (
    <div className="results-container us-methods">
      <section className="ls-card us-methods-card" aria-labelledby="us-methods-what">
        <h3 id="us-methods-what">What it shows</h3>
        <p>
          This first version of the US economy tracker covers the public finances against the Congressional Budget Office (CBO), the US counterpart of the UK&apos;s
          Office for Budget Responsibility. Prices, jobs, pay, growth, money and housing, and households follow.
        </p>
        <ul>
          <li>
            <strong>Forecast vintages</strong>: every CBO baseline projection of the federal deficit (since 1984) and of debt held by the public, each as a dashed
            line against the outturn, as the UK page shows the OBR&apos;s forecasts.
          </li>
          <li>
            <strong>What changed between the last two CBO baselines</strong>: budget totals, revenue by source, programs, CPI-U and the income CBO projects on tax
            returns, in CBO&apos;s two latest baselines, with each year&apos;s revision.
          </li>
        </ul>
      </section>

      <section className="ls-card us-methods-card" aria-labelledby="us-methods-sources">
        <h3 id="us-methods-sources">Sources</h3>
        <p>Each chart reads one CBO source, from CBO&apos;s own GitHub repos at a pinned commit; the build stops if a baseline or series is missing.</p>
        <ul>
          <li>
            Forecast vintages: <CommitLink repo={sources.eval_projections?.repo ?? "US-CBO/eval-projections"} commit={sources.eval_projections?.commit} />,{" "}
            <code>input_data/baselines.csv</code> and <code>actuals.csv</code>.
          </li>
          <li>
            What changed between the last two baselines: <CommitLink repo={sources.cbo_data?.repo ?? "US-CBO/cbo-data"} commit={sources.cbo_data?.commit} />, the
            ten-year budget, revenue detail and economic projections files of both baselines.
          </li>
        </ul>
        <p>Both repos are US Government works, in the public domain within the United States (17 U.S.C. 105).</p>
      </section>

      <section className="ls-card us-methods-card" aria-labelledby="us-methods-how">
        <h3 id="us-methods-how">How the figures are read</h3>
        <ul>
          <li>
            Federal fiscal years run from October to September and are named by the year they end in: FY2026 is October 2025 to September 2026.
          </li>
          <li>The deficit is shown as a positive number (outlays minus revenue); CBO&apos;s files record it as a negative balance. A surplus shows as a negative deficit.</li>
          <li>
            A forecast&apos;s &quot;next year&quot; is the fiscal year after the one under way when the baseline came out (CBO&apos;s second projected year). The
            headline leaves out FY2020 and FY2021, the pandemic years.
          </li>
          <li>
            Fannie Mae and Freddie Mac: cbo-data&apos;s ten-year budget counts them in mandatory outlays; eval-projections lists them on their own line and leaves
            them out of its totals. Added back, the two repos&apos; revenue, outlays and deficit agree in every year of both baselines; the pipeline checks this on
            every build.
          </li>
        </ul>
      </section>

      <section className="ls-card us-methods-card" aria-labelledby="us-methods-credits">
        <h3 id="us-methods-credits">Credits</h3>
        <ul>
          <li>
            The baseline changes card is based on the CBO baseline tracker by Max Ghenis and Pavel Makarchuk (
            <a href={CREDIT_URL} target="_blank" rel="noopener noreferrer">
              cbo-baseline-tracker.vercel.app
            </a>
            ): its full-budget totals, calendar-year CPI-U, programs and income projections. This page reads CBO&apos;s own files for every series, where that
            tracker reads some from policyengine-us parameters.
          </li>
          <li>
            The heat maps and the 2016-19 baseline follow Adam Hale Shapiro&apos;s EconHeatmap (
            <a href="https://econheatmap.org" target="_blank" rel="noopener noreferrer">
              econheatmap.org
            </a>
            ).
          </li>
        </ul>
      </section>

      <section className="ls-card us-methods-card" aria-labelledby="us-methods-updates">
        <h3 id="us-methods-updates">Updates</h3>
        <p>
          The CBO files change when CBO publishes a baseline, usually in January or February with an update in the summer. A new baseline arrives by moving the
          pinned commits and rerunning the build{manifest?.updated ? `; this data was last built on ${manifest.updated.slice(0, 10)}` : ""}.
        </p>
      </section>
    </div>
  );
}
