import { ArrowDown, ArrowUp, ArrowUpDown, CircleSlash, DollarSign, Hash, MoveRight, Percent, PoundSterling, Timer, TrendingDown, TrendingUp } from "lucide-react";
import InfoTip from "../InfoTip";
import { releaseDay } from "../cards/CardFoot";
import { useNextRelease } from "../../utils/releases";
import { useRegistry } from "../../utils/registryContext";
import { displayLabel } from "../../utils/displayLabels";
import { formatPeriod } from "../../utils/periods";
import { isRate, unitOf } from "../../utils/values";
import { goodText, readGood } from "../../utils/deviation";
import { baselineNote, rowCaveats, rowTag, sourceText, unitLabel } from "./heatmapRows";

// The tooltip's trend icon: which way the row went over the months shown
const TREND_ICON = { up: TrendingUp, down: TrendingDown, flat: MoveRight };

// Which way is better: up, down, or neither (the neutral scale)
const GOOD_ICON = { higher: ArrowUp, lower: ArrowDown, neutral: ArrowUpDown };

// The unit's icon: % for rates, the currency for money, time for hours and
// weeks, a plain number sign otherwise
function unitIcon(unit) {
  const u = unitOf(unit);
  if (isRate(unit)) return Percent;
  if (u.startsWith("gbp")) return PoundSterling;
  if (u.startsWith("usd")) return DollarSign;
  if (u === "hours" || u === "weeks") return Timer;
  return Hash;
}

// Stops a click or key on the info icon reaching the row (which opens its history)
const stop = (event) => event.stopPropagation();

/** The not-coloured mark: a small crossed circle, the same in the row and the legend. */
export function NoBaselineMark({ size = 13 }) {
  return <CircleSlash className="heatmap-nobase" size={size} strokeWidth={1.75} aria-hidden="true" />;
}

/**
 * A row's name in the heat map: the short name, under it a quiet
 * "12-month change" where its value could pass for a level (rowTag),
 * a "P" badge when its latest value is provisional, the not-coloured mark
 * when it has no pre-2020 baseline, and an info icon whose tooltip holds
 * the rest: the full label, unit, source, baseline, which way is better
 * (the row's `good`), status, typical lag,
 * next release, the last 12 months in words and the dates.
 *
 * @param {Object} props
 * @param {Object} props.row - The heat map row
 * @param {Object} props.group - Its group ({id, label})
 * @param {{start: string, end: string}} props.baseline
 * @param {boolean} props.coloured - Whether the row has a baseline to colour by
 * @param {boolean} props.provisional
 * @param {string|null} props.spark - "from 3.4% in December 2025 to 3.6% in October 2026"
 * @param {"up"|"down"|"flat"|null} [props.trend] - Which way, first month shown to last
 * @param {number} props.months - How many months the grid shows
 * @param {Object|null} props.manifest
 */
export default function HeatMapRowName({ row, group, baseline, coloured, provisional, spark, trend = null, months, manifest }) {
  const { registry = [], updated } = useRegistry();
  const next = useNextRelease([row.series]);
  const entry = registry.find((e) => e.id === row.series) ?? null;
  const tag = rowTag(row, registry);
  const caveats = rowCaveats(row, baseline, manifest);
  const through = row.data_through_label ?? (row.data_through || row.latest?.period ? formatPeriod(row.data_through ?? row.latest?.period) : null);
  const dates = [through && `Data through ${through}`, updated && `Updated ${updated}`].filter(Boolean).join(" · ");
  const content = [
    ["Measure", row.label],
    ["Group", group?.label],
    ["Shown as", tag],
    ["Unit", unitLabel(row.unit), unitIcon(row.unit)],
    ["Source", sourceText(row.source ?? entry?.source)],
    ["Baseline", baselineNote(row, baseline)],
    ["Better when", goodText(row.good), GOOD_ICON[readGood(row.good)]],
    ["Status", caveats.status],
    ["Note", caveats.notes],
    ["Typical lag", entry?.typical_lag ?? null],
    ["Next release", next ? `${next.label}, ${releaseDay(next, { long: true })}` : null],
    [`Last ${months} months`, spark ? spark.charAt(0).toUpperCase() + spark.slice(1) : null, TREND_ICON[trend]],
    ["Dates", dates || null],
  ];
  return (
    <span className="row-name heatmap-row-name">
      {tag ? (
        <span className="heatmap-row-label">
          <span className="row-name-text">{displayLabel(row)}</span>
          <span className="heatmap-row-tag">{tag}</span>
        </span>
      ) : (
        <span className="row-name-text">{displayLabel(row)}</span>
      )}
      {provisional && (
        <span className="row-badge" aria-hidden="true">
          P
        </span>
      )}
      {!coloured && <NoBaselineMark />}
      <span className="heatmap-row-info" onClick={stop} onKeyDown={stop}>
        <InfoTip label={row.label} content={content} />
      </span>
    </span>
  );
}
