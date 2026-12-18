import {
  BookOpen,
  CalendarClock,
  CalendarDays,
  ChartLine,
  Clock,
  FileText,
  Flag,
  Hash,
  Landmark,
  Layers,
  LayoutGrid,
  MoveRight,
  Ruler,
  StickyNote,
  Tag,
  Target,
  Telescope,
} from "lucide-react";
import { InfoTip as TipTrigger } from "./Tip";
import { useCountry } from "../utils/country";
import { usSpelling } from "../utils/values";
import "./InfoTip.css";

/**
 * Each field's icon in a [term, value] tip, by its term: one outline set,
 * drawn small and muted before the term. A row may name its own icon as a
 * third element (a unit's Percent, a trend's TrendingUp); a term not here
 * keeps an empty icon column, so the terms still line up.
 */
export const TERM_ICONS = {
  Measure: Ruler,
  Definition: BookOpen,
  Group: Layers,
  Unit: Hash,
  Source: Landmark,
  Publisher: Landmark,
  Release: FileText,
  Licence: FileText,
  "ONS name": Tag,
  "Shown as": ChartLine,
  Baseline: Target,
  Status: Flag,
  Note: StickyNote,
  "Typical lag": Clock,
  "Next release": CalendarClock,
  Period: CalendarDays,
  Dates: CalendarDays,
  Forecast: Telescope,
  Tabs: LayoutGrid,
};

/** A term's icon: its own, the term's, or a level arrow for "Last 12 months". */
const iconFor = (term, own) => own ?? TERM_ICONS[term] ?? (/^Last \d+ /.test(term) ? MoveRight : null);

/**
 * The dashboard's info icon after a short name: hover, focus or tap shows
 * the full detail (definition, unit, source, baseline, provisional, lag,
 * next release) in a tooltip. Rows and card subtitles stay one line.
 * [term, value] rows draw as a grid, each term after its small icon. On
 * the US page the words are in American spelling.
 *
 * @param {Object} props
 * @param {string} props.label - What it is about, for its accessible name ("CPI, 12-month rate")
 * @param {Array<Array<any>>|import("react").ReactNode} props.content
 *   - [term, value, icon?] rows, or any node
 */
export default function InfoTip({ label, content }) {
  const { code } = useCountry();
  const rows = Array.isArray(content)
    ? content.filter(([, value]) => value).map(([term, value, icon]) => [term, usSpelling(value, code), icon ?? iconFor(term)])
    : null;
  const body = rows ? (
    <dl className="info-tip-rows">
      {rows.map(([term, value, own]) => {
        const Icon = iconFor(term, own);
        return (
          <div key={term}>
            <dt>
              <span className="info-tip-term-icon" aria-hidden="true">
                {Icon && <Icon size={14} aria-hidden="true" focusable="false" />}
              </span>
              <span>{usSpelling(term, code)}</span>
            </dt>
            <dd>{value}</dd>
          </div>
        );
      })}
    </dl>
  ) : (
    usSpelling(content, code)
  );
  const text = rows ? rows.map(([term, value]) => `${usSpelling(term, code)}: ${value}`).join(". ") : null;
  return <TipTrigger content={body} wide label={text ? `About ${label}. ${text}` : `About ${label}`} />;
}
