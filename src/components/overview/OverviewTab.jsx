import DialStrip from "../dials/DialStrip";
import HeatMap from "../heatmap/HeatMap";
import ReleaseCalendar from "./ReleaseCalendar";
import { useCountry } from "../../utils/country";

/**
 * The first tab: the four headline dials, each data tab's headline rows in
 * one heat map (the country's `overviewRows`), then the release dates.
 * Every part links to the tab it comes from.
 */
export default function OverviewTab() {
  const { dials, overviewRows } = useCountry();
  return (
    <div className="results-container">
      {dials.length > 0 && <DialStrip />}
      <section className="report-section charts-stack" aria-label="Overview: headline measures">
        <HeatMap tab="overview" label="Overview" subject="Headline measures" picked={overviewRows} />
      </section>
      <ReleaseCalendar />
    </div>
  );
}
