import Disclosure from "./Disclosure";
import "./ChartMoreInfo.css";
import InfoSections, { hasInfo, infoPreview } from "./InfoSections";

/** The one name of every chart card's disclosure. */
export const ABOUT_THIS_CHART = "About this chart";

/**
 * A chart card's "About this chart", at the foot of the card: the page's
 * one disclosure (Disclosure), closed by default, with a one-line preview
 * of what is inside. Its content is `info`, in the fixed sections of
 * InfoSections (What it shows, How it's calculated, Definitions, Caveats,
 * Sources). Nothing when it would be empty.
 *
 * @param {{info?: import("./InfoSections").ChartInfo}} props
 */
function ChartMoreInfo({ info = {}, children }) {
  // Notes passed as children, shown as "What it shows"
  const legacy = (Array.isArray(children) ? children : [children]).filter(Boolean);
  const full = {
    ...info,
    shows: info.shows ?? (legacy.length ? <span className="chart-more-info-legacy">{legacy}</span> : null),
  };
  if (!hasInfo(full)) return null;
  return (
    <Disclosure inCard title={ABOUT_THIS_CHART} className="chart-more-info" preview={infoPreview(full)}>
      <InfoSections info={full} />
    </Disclosure>
  );
}

export default ChartMoreInfo;
