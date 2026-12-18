import { UK } from "../../countries/uk";
import { CalendarDays, ChartLine, History, House, Landmark, LayoutGrid, PanelsTopLeft, Percent, Diff as PlusMinus, Scale, TrendingUp } from "lucide-react";
import useDataFile from "../../hooks/useDataFile";
import { Points } from "./MethodsParts";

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
    <Points
      label="How CBO's figures are read"
      items={[
        {
          key: "vintages",
          icon: History,
          lead: "Deficit and debt forecasts",
          text: (
            <>
              Every CBO baseline since 1984, from <CommitLink repo={sources.eval_projections?.repo ?? "US-CBO/eval-projections"} commit={sources.eval_projections?.commit} /> (<code>input_data/baselines.csv</code> and{" "}
              <code>actuals.csv</code>).
            </>
          ),
        },
        {
          key: "economy",
          icon: ChartLine,
          lead: "Baseline changes and the economy",
          text: (
            <>
              What changed between the last two baselines, and the projections of GDP, CPI-U, PCE and unemployment, from{" "}
              <CommitLink repo={sources.cbo_data?.repo ?? "US-CBO/cbo-data"} commit={sources.cbo_data?.commit} />. Its economic files start in February 2024; the Survey of Professional Forecasters (Philadelphia Fed) carries the
              longer history behind the &quot;Professional forecasters&quot; option.
            </>
          ),
        },
        { key: "years", icon: CalendarDays, lead: "Fiscal years", text: "Federal fiscal years run from October to September and are named by the year they end in: FY2026 is October 2025 to September 2026." },
        {
          key: "sign",
          icon: PlusMinus,
          lead: "Deficits are positive",
          text: "The deficit is outlays minus revenue, shown as a positive number; CBO's files record it as a negative balance. A surplus shows as a negative deficit.",
        },
        {
          key: "gse",
          icon: House,
          lead: "Fannie Mae and Freddie Mac",
          text: "cbo-data's ten-year budget counts them in mandatory outlays; eval-projections leaves them out of its totals. Added back, the two repos agree in every year of both baselines, so the two FY2026 deficit figures on the page differ by that line alone.",
        },
        {
          key: "inflation",
          icon: Percent,
          lead: "Inflation outturns",
          text: "CPI-U inflation is the change in BLS's calendar-year average (the definition CBO's calendar-year projection uses); the professional forecasters' CPI and PCE forecasts are fourth quarter on fourth quarter, so their outturns are too.",
        },
        { key: "gdp", icon: TrendingUp, lead: "Real GDP", text: "Level paths are rescaled to today's 2019 level, so the gaps show growth errors, not data revisions." },
        { key: "licence", icon: Landmark, lead: "Public domain", text: "Both CBO repos are US Government works, in the public domain within the United States (17 U.S.C. 105)." },
      ]}
    />
  );
}

/** The dashboards the tracker builds on. */
export function UsCredits() {
  return (
    <Points
      label="Credits"
      items={[
        {
          key: "econheatmap",
          icon: LayoutGrid,
          lead: "Heat maps and dials",
          text: (
            <>
              They follow Adam Hale Shapiro&apos;s EconHeatmap (
              <a href="https://econheatmap.org" target="_blank" rel="noopener noreferrer">
                econheatmap.org
              </a>
              ): each indicator&apos;s distance from its 2016-19 average, and the option to change that baseline.
            </>
          ),
        },
        {
          key: "cbo",
          icon: Scale,
          lead: "CBO baseline changes",
          text: (
            <>
              Based on the CBO baseline tracker by Max Ghenis and Pavel Makarchuk (
              <a href={CREDIT_URL} target="_blank" rel="noopener noreferrer">
                cbo-baseline-tracker.vercel.app
              </a>
              ): its full-budget totals, calendar-year CPI-U, programs and income projections, here read from CBO&apos;s own files for every series.
            </>
          ),
        },
        { key: "hedgehog", icon: ChartLine, lead: "Forecast charts", text: "Each past projection is a dashed line against the outturn (a \"hedgehog\" chart), as the UK page does for the OBR." },
        {
          key: "layout",
          icon: PanelsTopLeft,
          lead: "Layout",
          text: (
            <>
              The tabs, chart cards and downloads follow PolicyEngine&apos;s UK Autumn Budget 2026 dashboard and the UK economy tracker (<a href={UK.base}>policyengine.org/economy-tracker/uk</a>).
            </>
          ),
        },
      ]}
    />
  );
}
