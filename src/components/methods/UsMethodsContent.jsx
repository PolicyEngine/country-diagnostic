import useDataFile from "../../hooks/useDataFile";
import "./UsMethodsContent.css";

/**
 * The US page's own parts of Sources and methods (MethodsContent renders
 * them for the US): how CBO's files are read, and the credits.
 */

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

/** CBO's projections: which repo each chart reads, and how its figures are read. */
export function UsCboSection() {
  // The Public finances build's block of the shared US manifest
  const manifest = useDataFile("manifest.json", parseJson).rows?.public_finances;
  const sources = Object.fromEntries((manifest?.sources ?? []).map((s) => [s.id, s]));
  return (
    <div className="us-methods-body">
      <ul className="methods-bullets">
        <li>
          Deficit and debt forecast vintages: <CommitLink repo={sources.eval_projections?.repo ?? "US-CBO/eval-projections"} commit={sources.eval_projections?.commit} />,{" "}
          <code>input_data/baselines.csv</code> and <code>actuals.csv</code>: every CBO baseline since 1984.
        </li>
        <li>
          What changed between the last two baselines, and the economic projections (GDP, CPI-U, PCE, unemployment):{" "}
          <CommitLink repo={sources.cbo_data?.repo ?? "US-CBO/cbo-data"} commit={sources.cbo_data?.commit} />. Its economic files start in February 2024; the
          Survey of Professional Forecasters (Philadelphia Fed) carries the longer history behind the &quot;Professional forecasters&quot; option.
        </li>
        <li>Federal fiscal years run from October to September and are named by the year they end in: FY2026 is October 2025 to September 2026.</li>
        <li>The deficit is shown as a positive number (outlays minus revenue); CBO&apos;s files record it as a negative balance. A surplus shows as a negative deficit.</li>
        <li>
          Fannie Mae and Freddie Mac: cbo-data&apos;s ten-year budget counts them in mandatory outlays; eval-projections leaves them out of its totals. Added back,
          the two repos agree in every year of both baselines, so the two FY2026 deficit figures on the page differ by that line alone.
        </li>
        <li>
          Outturns: CPI-U inflation is the change in BLS&apos;s calendar-year average (the definition CBO&apos;s calendar-year projection uses); the professional
          forecasters&apos; CPI and PCE forecasts are fourth quarter on fourth quarter, so their outturns are too. Real GDP level paths are rescaled to today&apos;s 2019
          level, so the gaps show growth errors, not data revisions.
        </li>
        <li>Both CBO repos are US Government works, in the public domain within the United States (17 U.S.C. 105).</li>
      </ul>
    </div>
  );
}

/** The dashboards the tracker builds on. */
export function UsCredits() {
  return (
    <div className="us-methods-body">
      <ul className="methods-bullets">
        <li>
          The heat maps and dials follow Adam Hale Shapiro&apos;s EconHeatmap (
          <a href="https://econheatmap.org" target="_blank" rel="noopener noreferrer">
            econheatmap.org
          </a>
          ): each indicator&apos;s distance from its 2016-19 average, and the option to change that baseline.
        </li>
        <li>
          The CBO baseline changes card is based on the CBO baseline tracker by Max Ghenis and Pavel Makarchuk (
          <a href={CREDIT_URL} target="_blank" rel="noopener noreferrer">
            cbo-baseline-tracker.vercel.app
          </a>
          ): its full-budget totals, calendar-year CPI-U, programs and income projections, here read from CBO&apos;s own files for every series.
        </li>
        <li>The forecast vintage charts draw each past projection as a dashed line against the outturn (&quot;hedgehog&quot; charts), as the UK page does for the OBR.</li>
        <li>
          The layout, tabs, chart cards and downloads follow PolicyEngine&apos;s UK Autumn Budget 2026 dashboard and the UK economy tracker (
          <a href="/uk/economy">policyengine.org/uk/economy</a>).
        </li>
      </ul>
    </div>
  );
}
