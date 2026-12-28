import HeatMap from "../heatmap/HeatMap";
import SeriesCard from "../cards/SeriesCard";
import GroupsCard from "../cards/GroupsCard";
import HciGroupsCard from "../cards/HciGroupsCard";
import ForecastVintagesChart from "../charts/ForecastVintagesChart";
import { BorrowingAgainstForecast, BorrowingYearToDate, ForecastComparisonTable } from "../cards/PublicFinanceCards";
import {
  ExampleFamily,
  FiscalDragCounts,
  FiscalDragThresholds,
  TripleLockHistory,
  TripleLockNow,
  UpratingHistory,
  UpratingNow,
} from "../cards/HouseholdCards";
import MethodsContent from "../methods/MethodsContent";
import CboBaselineChanges from "../cards/CboBaselineChanges";
import YieldGapCard from "../cards/YieldGapCard";
import { DeficitAgainstCbo, DeficitYearToDate, UsForecastComparisonTable } from "../cards/UsPublicFinanceCards";
import { ChainedCpi, ColaHistory, ColaNow, FrozenCounts, FrozenThresholds, IrsIndexing, SnapAndPoverty, UsExampleFamily } from "../cards/UsHouseholdCards";
import Placeholder from "./Placeholder";
import { CardIconContext } from "../ChartCard";
import { useCountry } from "../../utils/country";
import { TabDatesContext } from "../cards/CardFoot";

// Card kinds that take the full width: many lines or years need the room
// (vintages, uprating history), and a card of a few figures or a table
// paired with a chart left a large empty area in the shorter one (paired
// cards share row heights)
export const FULL_WIDTH_KINDS = new Set([
  "vintages",
  "uprating_now",
  "uprating_history",
  "example_family",
  "triple_lock_now",
  "fytd_forecast",
  "forecast_table",
  "fiscal_drag_counts",
  "cbo_baseline_changes",
  // The US page's
  "us_fytd_forecast",
  "us_forecast_table",
  "cola_now",
  "us_example_family",
  "frozen_thresholds",
]);

/**
 * The cards in their order as runs: consecutive full-width cards in one
 * stack, consecutive paired cards in one grid.
 */
export function cardRuns(cards) {
  const runs = [];
  for (const card of cards) {
    const wide = FULL_WIDTH_KINDS.has(card.kind);
    const last = runs.at(-1);
    if (last && last.wide === wide) last.cards.push(card);
    else runs.push({ wide, cards: [card] });
  }
  return runs;
}

/** Each card kind's component (utils/views.js `kind`). */
export const CARD_KINDS = {
  series: SeriesCard,
  groups: GroupsCard,
  hci_groups: HciGroupsCard,
  vintages: ForecastVintagesChart,
  fytd: BorrowingYearToDate,
  fytd_forecast: BorrowingAgainstForecast,
  forecast_table: ForecastComparisonTable,
  uprating_now: UpratingNow,
  uprating_history: UpratingHistory,
  example_family: ExampleFamily,
  triple_lock_now: TripleLockNow,
  triple_lock_history: TripleLockHistory,
  fiscal_drag_thresholds: FiscalDragThresholds,
  fiscal_drag_counts: FiscalDragCounts,
  cbo_baseline_changes: CboBaselineChanges,
  yield_gap: YieldGapCard,
  us_fytd: DeficitYearToDate,
  us_fytd_forecast: DeficitAgainstCbo,
  us_forecast_table: UsForecastComparisonTable,
  cola_now: ColaNow,
  cola_history: ColaHistory,
  irs_indexing: IrsIndexing,
  snap_poverty: SnapAndPoverty,
  chained_cpi: ChainedCpi,
  us_example_family: UsExampleFamily,
  frozen_thresholds: FrozenThresholds,
  frozen_counts: FrozenCounts,
};

// Tabs whose figures are model calculations, with no release of their own
const NO_RELEASES = new Set(["households", "methods"]);

/** A card's element id from its tab and title ("prices-cpi-cpih-and-rpi"). */
export const cardId = (section, card) =>
  card.id ??
  `${section.value}-${card.title}`
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

/**
 * A topic tab's (or sub-tab's) content, in the takeaway, evidence, detail
 * order (PLAN.md section 4): the heat map across the page, then the chart
 * cards two to a row, each drawn by its kind's component (CARD_KINDS).
 * Each card is a direct child of the grid, so paired cards line up.
 *
 * @param {Object} props
 * @param {import("../../utils/views").Section} props.section
 * @param {string|null} [props.tab] - The parent tab's key, for a sub-tab
 * @param {{excel?: string|null, csv?: string|null}|null} [props.files] - The all-data files (Sources and methods)
 * @param {Object|null} [props.latest] - manifest.latest_release (Sources and methods)
 */
export default function TopicContent({ section, tab = null, files = null, latest = null }) {
  const { views } = useCountry();
  if (section.value === "methods") return <MethodsContent files={files} latest={latest} />;
  const cards = section.cards ?? [];
  // A sub-tab's heat map is its tab's ("Public finances", not "Overview")
  const heatMapLabel = views.find((v) => v.value === tab)?.label ?? section.label;
  // The tab's first card carries the tab's dates
  const datesTab = NO_RELEASES.has(tab ?? section.value) ? null : tab ?? section.value;
  const render = (card) => {
    const Card = CARD_KINDS[card.kind];
    const spec = { ...card, id: cardId(section, card), icon: card.icon ?? section.icon };
    return Card ? (
      <CardIconContext.Provider key={spec.id} value={spec.icon}>
        <TabDatesContext.Provider value={card === cards[0] && !section.heatMap?.length ? datesTab : null}>
          <Card card={spec} />
        </TabDatesContext.Provider>
      </CardIconContext.Provider>
    ) : (
      <Placeholder key={spec.id} title={card.title} icon={spec.icon} line={card.line} />
    );
  };
  // Each run of cards is a landmark, so two on a tab are told apart by number
  const runs = cardRuns(cards);
  const runName = (i) => `${section.label}: charts${runs.length > 1 ? `, part ${i + 1} of ${runs.length}` : ""}`;
  return (
    <div className="results-container">
      {section.heatMap?.length > 0 && (
        <section className="report-section charts-stack" aria-label={`${heatMapLabel}: heat map`}>
          <TabDatesContext.Provider value={datesTab}>
            <HeatMap tab={section.heatMapTab ?? section.value} label={heatMapLabel} />
          </TabDatesContext.Provider>
        </section>
      )}
      {runs.map((run, i) =>
        run.wide ? (
          <section key={i} className="report-section charts-stack" aria-label={runName(i)}>
            {run.cards.map(render)}
          </section>
        ) : (
          <section key={i} className="report-section charts-grid" aria-label={runName(i)}>
            {run.cards.map(render)}
          </section>
        ),
      )}
    </div>
  );
}
