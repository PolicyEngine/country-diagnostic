import { useState } from "react";
import Disclosure from "../Disclosure";
import TitleIcon from "../TitleIcon";
import { TileTrend } from "../KpiTile";
import SeriesHistoryDialog from "../cards/SeriesHistoryDialog";
import { useManifest } from "../../hooks/useManifest";
import { changeClause, staleSource, staleText } from "../../utils/headline";
import { formatPeriod, observationLabel } from "../../utils/periods";
import { formatValue } from "../../utils/values";
import "./Dial.css";

// The gauge's geometry, in SVG units: a half circle on a 200 × 116 box
const CX = 100;
const CY = 100;
const R = 78;
const TRACK = 14;


const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const SHORT = MONTHS.map((m) => m.slice(0, 3));

/**
 * A dial whose period is a 3-month window ("July to September 2026") keys
 * its points by one month of it: the middle month for the LFS, the last for
 * most others. How many months the window ends after the keyed month (0 or
 * 1), or null when the period is a single month.
 */
export function windowOffset(dial) {
  const m = /^([A-Z][a-z]+)(?: \d{4})? to ([A-Z][a-z]+) \d{4}$/.exec(dial?.period_name ?? "");
  const keyed = /^\d{4}-(\d{2})$/.exec(dial?.period ?? "");
  if (!m || !keyed) return null;
  const end = MONTHS.indexOf(m[2]);
  if (end < 0) return null;
  const offset = (end - (Number(keyed[1]) - 1) + 12) % 12;
  return offset <= 2 ? offset : null;
}

/** "2026-08" with offset 1 as "Jul-Sep 2026". */
export function windowLabel(period, offset) {
  const m = /^(\d{4})-(\d{2})$/.exec(period ?? "");
  if (!m) return null;
  const endIndex = Number(m[1]) * 12 + Number(m[2]) - 1 + offset;
  const end = endIndex % 12;
  const start = (endIndex - 2) % 12;
  return `${SHORT[start]}-${SHORT[end]} ${Math.floor(endIndex / 12)}`;
}

/**
 * Where a value sits on the scale, 0 (min) to 1 (max), and whether it is
 * off either end (`pinned`: "below" or "above"). A value off the scale is
 * drawn at the end it passed; its text is never clipped.
 */
export function dialPosition(value, { min, max }) {
  if (value == null || !Number.isFinite(value) || !(max > min)) return { t: null, pinned: null };
  const raw = (value - min) / (max - min);
  if (raw < 0) return { t: 0, pinned: "below" };
  if (raw > 1) return { t: 1, pinned: "above" };
  return { t: raw, pinned: null };
}

/** A point on the arc at fraction t (0 left, 1 right), at radius r. */
const point = (t, r = R) => {
  const angle = Math.PI * (1 - t);
  return [CX + r * Math.cos(angle), CY - r * Math.sin(angle)];
};

/** An arc path from t0 to t1 along the gauge. */
const arc = (t0, t1, r = R) => {
  const [x0, y0] = point(t0, r);
  const [x1, y1] = point(t1, r);
  return `M${x0.toFixed(2)},${y0.toFixed(2)} A${r},${r} 0 0 1 ${x1.toFixed(2)},${y1.toFixed(2)}`;
};

const clamp01 = (t) => Math.max(0, Math.min(1, t));

/**
 * A dial's subtitle from views.js DIALS, with "{month}" filled in as the
 * last month of the dial's 3-month window ("September 2026", from the
 * window's name "July to September 2026"). Without a dial the month is
 * left out.
 */
export function dialSubtitle(template, dial) {
  if (!template) return null;
  if (!template.includes("{month}")) return template;
  const name = dial?.period_name ?? dial?.data_through_label ?? null;
  const month = name ? String(name).split(" to ").at(-1) : null;
  return month ? template.replace("{month}", month) : template.replace(", 3 months to {month}", ", 3-month averages");
}

/** The references in words, one per mark, for the text under the gauge and the SVG's label. */
export function referenceTexts(dial, fmt) {
  return (dial.references ?? [])
    .map((ref) => {
      switch (ref.kind) {
        case "target":
          return ref.label ?? `Target ${fmt(ref.value)}`;
        case "baseline_band":
          return `${ref.label ?? "2016-19 average"}: ${ref.value != null ? fmt(ref.value) : ""}${ref.low != null && ref.high != null ? `${ref.value != null ? ", " : ""}${fmt(ref.low)} to ${fmt(ref.high)}` : ""}`;
        case "obr_forecast":
          return `${ref.label ?? "OBR forecast"}: ${fmt(ref.value)}`;
        case "zero_line":
          return null;
        default:
          return ref.label && ref.value != null ? `${ref.label}: ${fmt(ref.value)}` : ref.label ?? null;
      }
    })
    .filter(Boolean);
}

/**
 * One headline dial (PLAN.md section 6): a half-circle gauge on a neutral
 * grey track, with a light band for the 2016-19 average ± 1 SD, ticks for
 * the target (CPI only), the OBR forecast and zero, and a dark needle at
 * the latest value. Nothing changes colour with the value. Below it: the
 * value in large type and its period, the change on the previous release
 * in words, "Data through", a 24-month sparkline, the History button (the
 * series' history in a dialog) and How it works. A value off the scale
 * pins to the end with an arrow and still prints in full. The gauge is
 * role="img" with the same facts as text.
 *
 * @param {Object} props
 * @param {{key: string, title: string, icon: string, subtitle: string}} props.spec - From views.js DIALS
 * @param {Object|null} props.dial - The dial's entry in dials.json (dataContract.readDials)
 * @param {"loading"|"ready"|"missing"|"error"} [props.status]
 */
export default function Dial({ spec, dial, status = "ready" }) {
  const [history, setHistory] = useState(false);
  const manifest = useManifest();
  const titleId = `dial-${spec.key}-title`;

  if (!dial || dial.value == null) {
    return (
      <article className="dial-card" aria-labelledby={titleId} data-state={status}>
        <h3 id={titleId} className="dial-title">
          <TitleIcon name={spec.icon} />
          <span className="title-text">{spec.title}</span>
        </h3>
        <p className="dial-subtitle">{dialSubtitle(spec.subtitle, null)}</p>
        <p className="dial-empty">{status === "loading" ? "Loading the latest figure…" : status === "error" ? "The latest figure could not be loaded." : "The latest figure appears here once the data is published."}</p>
      </article>
    );
  }

  const unit = dial.unit ?? "percent";
  const fmt = (v) => formatValue(v, unit, { decimals: dial.decimals ?? 1 });
  const scale = dial.scale ?? { min: 0, max: 10 };
  // The scale's ends as written on it: "0%" and "10%", "−1.5%"
  const fmtEnd = (v) => formatValue(v, unit, { decimals: Number.isInteger(v) ? 0 : 1 });
  const { t, pinned } = dialPosition(dial.value, scale);
  // The plan's subtitle (views.js DIALS), not the file's label
  const label = dialSubtitle(spec.subtitle, dial) ?? dial.label;
  const stale = staleText(staleSource(spec.series, manifest, dial));
  // The publisher's own label when the file gives one ("2026 JUL-SEP")
  const period = dial.period_name ?? observationLabel({ period: dial.period, label: dial.period_label });
  const change = changeClause({ value: dial.value, period: dial.period }, dial.previous && { ...dial.previous, label: dial.previous.period_name ?? dial.previous.period_label ?? dial.previous.label }, { unit, decimals: dial.decimals, flatThreshold: dial.flat_threshold ?? dial.change?.flat_threshold ?? null });
  const refs = referenceTexts(dial, fmt);
  const band = (dial.references ?? []).find((r) => r.kind === "baseline_band" && r.low != null && r.high != null);
  const ticks = (dial.references ?? []).filter((r) => ["target", "obr_forecast", "zero_line"].includes(r.kind) && (r.value != null || r.kind === "zero_line"));
  const off = pinned ? `, beyond the ${pinned === "above" ? "top" : "bottom"} of the ${fmtEnd(scale.min)} to ${fmtEnd(scale.max)} scale` : "";
  const aria = `${spec.title}: ${label}, ${fmt(dial.value)} in ${period}${off}. Scale ${fmtEnd(scale.min)} to ${fmtEnd(scale.max)}.${refs.length ? ` ${refs.join(". ")}.` : ""}`;
  const [nx, ny] = point(t, R - TRACK / 2 - 6);
  const offset = windowOffset(dial);
  const sparkLabel = (period) => (offset == null ? formatPeriod(period, { short: true }) : windowLabel(period, offset) ?? formatPeriod(period, { short: true }));
  const sparkRows = (dial.sparkline ?? []).filter((p) => p.value != null).map((p) => ({ label: sparkLabel(p.period), value: p.value }));

  const extra = (
    <>
      {refs.length > 0 && (
        <ul className="dial-refs">
          {refs.map((text) => (
            <li key={text}>{text}</li>
          ))}
        </ul>
      )}
      {sparkRows.length > 1 && (
        <TileTrend
          rows={sparkRows}
          name={spec.title}
          format={fmt}
          seriesLabel={`Last ${sparkRows.length} ${sparkRows.length === 1 ? "period" : "periods"}`}
          highlight={sparkRows.at(-1).label}
          minSpan={dial.sparkline_min_span ?? 1}
        />
      )}
      {(dial.data_through_label || dial.data_through) && (
        <p className="dial-through">Data through {dial.data_through_label ?? formatPeriod(dial.data_through)}</p>
      )}
    </>
  );

  return (
    <article className="dial-card" aria-labelledby={titleId}>
      <h3 id={titleId} className="dial-title">
        <TitleIcon name={spec.icon} />
        <span className="title-text">{spec.title}</span>
      </h3>
      <p className="dial-subtitle">{label}</p>
      <svg className="dial-gauge" viewBox="0 0 200 116" role="img" aria-label={aria}>
        <path className="dial-track" d={arc(0, 1)} strokeWidth={TRACK} />
        {band && <path className="dial-band" d={arc(clamp01((band.low - scale.min) / (scale.max - scale.min)), clamp01((band.high - scale.min) / (scale.max - scale.min)))} strokeWidth={TRACK} />}
        {ticks.map((ref) => {
          const v = ref.kind === "zero_line" ? 0 : ref.value;
          const at = (v - scale.min) / (scale.max - scale.min);
          if (at < 0 || at > 1) return null;
          const [x0, y0] = point(at, R - TRACK / 2 - 2);
          const [x1, y1] = point(at, R + TRACK / 2 + 4);
          return <line key={`${ref.kind}-${v}`} className={`dial-tick is-${ref.kind}`} x1={x0} y1={y0} x2={x1} y2={y1} />;
        })}
        <line className="dial-needle" x1={CX} y1={CY} x2={nx} y2={ny} />
        <circle className="dial-hub" cx={CX} cy={CY} r={5} />
        {pinned && (
          <path
            className="dial-pin"
            d={pinned === "above" ? "M182,104 l8,0 l-4,8 z" : "M10,104 l8,0 l-4,8 z"}
            transform={pinned === "above" ? "rotate(-90 186 108)" : "rotate(90 14 108)"}
          />
        )}
        <text className="dial-scale" x={CX - R} y={114} textAnchor="middle">
          {fmtEnd(scale.min)}
        </text>
        <text className="dial-scale" x={CX + R} y={114} textAnchor="middle">
          {fmtEnd(scale.max)}
        </text>
      </svg>
      <p className="dial-value">
        {fmt(dial.value)}
        {pinned && <span className="dial-off-scale"> (off the scale)</span>}
      </p>
      <p className="dial-period">{period}</p>
      {change && <p className="dial-change">{change.charAt(0).toUpperCase() + change.slice(1)}.</p>}
      {/* The bands, forecast and target in words, the sparkline and "Data
          through": under the gauge on a wide screen; on a phone, where
          the dials sit two by two, inside How it works instead (Dial.css
          shows one copy or the other, never both, so a screen reader
          hears them once; the gauge's own label carries them too) */}
      <div className="dial-extra">{extra}</div>
      {stale && <p className="card-stale">{stale}</p>}
      <div className="dial-links">
        <button type="button" className="dial-history" onClick={() => setHistory(true)} aria-label={`History: ${dial.label ?? spec.title}`}>
          History
        </button>
      </div>
      <Disclosure compact title="How it works">
        <div className="dial-extra-phone">{extra}</div>
        <div className="dial-how">
          {dial.how_it_works?.definition && <p>{dial.how_it_works.definition}</p>}
          <p>
            The needle shows the latest value. The shaded band is the 2016-19 average plus or minus one standard deviation.
            {ticks.some((r) => r.kind === "target") ? " The dark tick marks the official target." : " This measure has no official target."}
            {ticks.some((r) => r.kind === "obr_forecast") ? " The dashed tick marks the OBR's forecast for the period." : ""}
            {" "}Nothing on the dial changes colour with the value.
          </p>
          {typeof dial.how_it_works?.references === "string" && <p>{dial.how_it_works.references}</p>}
          {dial.how_it_works?.source && <p className="dial-source">Source: {dial.how_it_works.source}</p>}
        </div>
      </Disclosure>
      {history && <SeriesHistoryDialog seriesId={dial.series} title={dial.label ?? spec.title} onClose={() => setHistory(false)} />}
    </article>
  );
}
