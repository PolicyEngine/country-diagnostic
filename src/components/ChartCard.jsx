import { createContext, useContext, useRef } from "react";
import ChartDownloadMenu from "./ChartDownloadMenu";
import Disclosure from "./Disclosure";
import { Info } from "lucide-react";
import InfoSections, { hasInfo, InfoPreviewChips } from "./InfoSections";
import CardFoot, { useCardDates, tagWords } from "./cards/CardFoot";
import { ABOUT_THIS_CHART } from "./ChartMoreInfo";
import { CHART_LOGO } from "../utils/chartLogo";
import { fyDash } from "../utils/format";
import TitleIcon from "./TitleIcon";
import "./ChartCard.css";

/**
 * The card's title and headline, for its chart: ChartRows gives the plot
 * role="img" and this as its text equivalent (WCAG 1.1.1). The table view
 * holds every value.
 */
const ChartTextContext = createContext(null);
export const useChartText = () => useContext(ChartTextContext);

/**
 * The topic icon of the card being drawn (TopicContent sets it from
 * views.js), for a card component that does not pass its own: every card
 * header carries an icon.
 */
export const CardIconContext = createContext(null);

/**
 * A chart card in the dashboard's card layout: the title
 * with its period ("…, 2020 to 2026") and the Download menu, the
 * summary sentence as the description, the in-card controls on one row,
 * the plot (with its legend and logo), and a closed "About this chart".
 * Nothing else sits under the plot: the definition (about), the notes and
 * the source line (last) are all inside "About this chart". Each part is a
 * direct child of the card, so two cards side by side share rows and line
 * up.
 *
 * children fill the plot, legend and logo rows: HistoryChart or HistoryBarChart,
 * or a <div className="chart-plot"> for anything else.
 *
 * source is the line shown in the card; sourceText the same in plain
 * words, which the PNG and SVG carry after the definition (the CSV carries
 * its own source line).
 *
 * download: { filename, csv: () => string, legendItems?, image?: false, title? }
 * (title: the downloads' and menu's name when the card's own is too
 * general, e.g. "Prices heat map").
 */
export default function ChartCard({
  // The card's element id, for a link to it (a twin card's)
  id,
  title,
  // One line under the title, always visible: the card's main caveat
  subtitle,
  icon,
  period,
  summary,
  about,
  controls,
  download,
  children,
  notes,
  source,
  sourceText,
  // A chart/table switch (ViewToggle), in the header left of Download
  viewToggle,
  // The card's "About this chart" in fixed sections (InfoSections); about,
  // notes and source then feed only the downloads
  info,
  // A footer of the card's own in place of "About this chart"
  footer,
  // A line above "About this chart": the card's own (rare); most cards
  // pass `dates` instead
  foot,
  // The card's dates: { text: "Data through October 2026", stale, series }.
  // The foot shows one short line ("Oct 2026 · next 20 Jan"); the full
  // dates go into About this chart
  dates,
  className = "",
}) {
  const plotRef = useRef(null);
  const contextIcon = useContext(CardIconContext);
  const titleIcon = icon ?? contextIcon;
  const fullTitle = period ? `${title}, ${period}` : title;
  const aboutText = typeof about === "string" ? fyDash(about) : "";
  const cardDates = useCardDates(dates);
  const downloadSpec = download && {
    chartRef: plotRef,
    name: download.filename,
    exportOptions: {
      title: fullTitle,
      description: [aboutText, sourceText && `Source: ${sourceText}`].filter(Boolean).join(" "),
      legendItems: download.legendItems || [],
      logo: CHART_LOGO,
      // The legend is drawn outside the chart's SVG
      reservedLegendHeight: 0,
      // The card's date tags, at the image's foot
      tags: () => tagWords(cardDates),
    },
    csv: download.csv,
    image: download.image !== false,
    html: download.html === true,
  };
  const text = (n) => (typeof n === "string" ? fyDash(n) : n);
  const aboutNotes = (notes || []).filter(Boolean);
  // A card without `info`: its definition, notes and source in the same
  // shared sections as every other card
  const legacyInfo = {
    shows: about ? text(about) : null,
    caveats: aboutNotes.map(text),
    sources: source ? [{ label: source }] : [],
  };

  return (
    <div id={id} className={`ls-card ${className}`.trim()}>
      <div className="chart-header">
        <div>
          <h3>
            {titleIcon && <TitleIcon name={titleIcon} />}
            {/* The years are on the axes, the From/to pill and the headline
                sentence; the downloads keep them in their titles */}
            <span className="title-text">{title}</span>
          </h3>
          {/* The subtitle shares the description's row, so paired cards
              (one grid row each) still line up */}
          {subtitle ? (
            <div className="chart-description">
              {summary && <p className="chart-takeaway">{summary}</p>}
              <p className="ls-card-subtitle">{subtitle}</p>
            </div>
          ) : (
            summary && <p className="chart-description">{summary}</p>
          )}
        </div>
        {viewToggle ? (
          <div className="chart-header-actions">
            {viewToggle}
            {downloadSpec && <ChartDownloadMenu download={downloadSpec} chartTitle={download?.title ?? fullTitle} dataThrough={ownThrough(cardDates)} />}
          </div>
        ) : (
          downloadSpec && <ChartDownloadMenu download={downloadSpec} chartTitle={download?.title ?? fullTitle} dataThrough={ownThrough(cardDates)} />
        )}
      </div>
      <div className="chart-controls ls-controls">{controls}</div>
      {/* display: contents, so the plot, legend and logo are rows of the card */}
      <div className="ls-chart-rows" ref={plotRef}>
        <ChartTextContext.Provider value={[title, typeof summary === "string" ? summary : null].filter(Boolean).join(". ") || null}>
          {children}
        </ChartTextContext.Provider>
      </div>
      <div className="ls-card-footer">
        {foot && <div className="ls-card-through">{foot}</div>}
        {!foot && dates && (
          <div className="ls-card-through">
            <CardFoot dates={cardDates} />
          </div>
        )}
        {footer}
        {!footer && <AboutThisChart info={withDates(info ?? legacyInfo, cardDates)} />}
      </div>
    </div>
  );
}

/**
 * The period the card's own data runs to, for its files ("October 2026"):
 * null where its dates say something else ("Amounts for 2027").
 */
export const ownThrough = (dates) => /^Data through\s+(.+)$/i.exec(dates?.through ?? "")?.[1] ?? null;

/** The card's dates into its info, as the Dates section. */
export function withDates(info, dates) {
  if (!dates) return info;
  return { ...info, dates: { through: dates.through, updated: dates.updated, next: dates.nextLong, stale: dates.staleLines } };
}

/** "About this chart": an info icon, the title and its sections as chips; nothing when empty. */
export function AboutThisChart({ info }) {
  if (!info || !hasInfo(info)) return null;
  return (
    <Disclosure
      inCard
      className="chart-more-info"
      title={ABOUT_THIS_CHART}
      icon={<Info size={16} />}
      preview={<InfoPreviewChips info={info} />}
    >
      <InfoSections info={info} />
    </Disclosure>
  );
}
