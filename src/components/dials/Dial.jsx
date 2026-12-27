import { useRef, useState } from "react";
import { ArrowDown, ArrowRight, ArrowUp, ChevronRight, History } from "lucide-react";
import Disclosure from "../Disclosure";
import TitleIcon from "../TitleIcon";
import InfoTip from "../InfoTip";
import ChartDownloadMenu from "../ChartDownloadMenu";
import { TileTrend } from "../KpiTile";
import { fillPeriods } from "../../utils/gaps";
import CardFoot, { useCardDates } from "../cards/CardFoot";
import SeriesHistoryDialog from "../cards/SeriesHistoryDialog";
import { useManifest } from "../../hooks/useManifest";
import { changeClause, staleSource } from "../../utils/headline";
import { formatPeriod, observationLabel } from "../../utils/periods";
import { formatValue, isFlat, unitWords, usSpelling } from "../../utils/values";
import { useCountry } from "../../utils/country";
import { TabLink } from "../../utils/methodLink";
import { buildChartCsv } from "../../utils/chartCsv";
import { displayLabel } from "../../utils/displayLabels";
import { DEFAULT_BASELINE, baselineLabel, describeZ, goodText, readGood, toneSide, zStep } from "../../utils/deviation";
import { DialKey, DialMarks } from "./DialMarks";
import { DIAL_MEASURES, arcSegments, bandBaseline, chipStyle, shortPeriod, zChipText, zOf } from "./dialScale";

export { shortPeriod };
import "./Dial.css";

// The gauge's geometry, in SVG units: a half circle on a 200 × 116 box
const CX = 100;
const CY = 100;
const R = 78;
const TRACK = 12;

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

/** Whether a mark stands outside the arc (a forecast) or crosses it (the target, zero). */
const outsideArc = (kind) => ["obr_forecast", "cbo_projection", "nowcast"].includes(kind);

/** The radii a mark's tick runs between. */
const tickSpan = (kind) => {
  const edge = R + TRACK / 2;
  if (!outsideArc(kind)) return [R - TRACK / 2 - 2, edge + 3];
  return [edge, edge + (kind === "nowcast" ? 13 : 7)];
};

/** The references in words, one per mark, for the gauge's text equivalent. */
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
 * The change on the previous release as a small badge: its direction (up,
 * down, or flat when within the series' flat threshold) and size, "+0.1
 * pts" for a rate. Null without a previous value.
 */
export function changeBadge(dial, unit = dial?.unit ?? "percent") {
  const prev = dial?.previous?.value;
  const given = dial?.change?.amount;
  const amount = given != null && Number.isFinite(Number(given)) ? Number(given) : prev != null && dial?.value != null ? dial.value - prev : null;
  if (amount == null || !Number.isFinite(amount)) return null;
  const decimals = dial.decimals ?? 1;
  const threshold = dial.change?.flat_threshold ?? dial.flat_threshold ?? null;
  const flat =
    dial.change?.direction === "little_changed" ||
    (prev != null && dial.value != null ? isFlat(prev, dial.value, unit, { flatThreshold: threshold }) : Math.abs(amount) < 1e-9);
  const direction = flat ? "flat" : amount > 0 ? "up" : "down";
  const size = new Intl.NumberFormat("en-GB", { minimumFractionDigits: decimals, maximumFractionDigits: decimals }).format(Math.abs(amount));
  const zero = Number(size) === 0;
  const sign = zero ? "" : amount < 0 ? "−" : "+";
  const rate = ["percent", "pp"].includes(String(unit).toLowerCase());
  const text = rate ? `${sign}${size} pts` : formatValue(zero ? 0 : amount, unit, { decimals, plus: true });
  return { direction, amount, text };
}

const ARROWS = { up: ArrowUp, down: ArrowDown, flat: ArrowRight };

/**
 * The publisher and series code from a dial's how_it_works definition
 * ("CPI, 12-month rate. ONS, series D7G7 (MM23)." -> "ONS, series D7G7
 * (MM23)"), or null when it holds a definition instead.
 */
export function sourceWords(dial) {
  const text = dial?.how_it_works?.definition;
  if (!text || !dial.label || !text.startsWith(`${dial.label}. `)) return null;
  return text.slice(dial.label.length + 2).replace(/\.$/, "") || null;
}

/**
 * The dial's CSV: its recent values (the 24-period line, or the latest
 * alone), each with its distance from the 2016-19 average, and the band
 * (average, ±1 SD) and the marks (target, OBR forecast) on every row.
 */
export function dialCsv({ dial, title, measure, base, country = "uk" }) {
  const ref = (kind) => (dial.references ?? []).find((r) => r.kind === kind && r.value != null) ?? null;
  const target = ref("target");
  const obr = ref("obr_forecast");
  const points = (dial.sparkline ?? []).filter((p) => p.value != null);
  const rows = (points.length ? points : [{ period: dial.period, value: dial.value }]).map((p) => ({
    period: p.period,
    value: p.value,
    z: zOf(p.value, base),
    mean: base?.mean ?? null,
    low: base?.low ?? null,
    high: base?.high ?? null,
    target: target?.value ?? null,
    obr: obr?.value ?? null,
  }));
  const label = baselineLabel(DEFAULT_BASELINE);
  return buildChartCsv({
    title: `${title}: ${measure}`,
    units: usSpelling(unitWords(dial.unit ?? "percent"), country) || dial.unit || "",
    source: sourceWords(dial) ?? dial.how_it_works?.source ?? undefined,
    licence: dial.source?.licence ?? dial.licence ?? null,
    columns: [
      { key: "period", label: "Period" },
      { key: "value", label: dial.label ?? measure, decimals: 4 },
      { key: "z", label: `Distance from the ${label} average (SD)`, decimals: 2 },
      { key: "mean", label: `${label} average`, decimals: 4 },
      { key: "low", label: `${label} average minus 1 SD`, decimals: 4 },
      { key: "high", label: `${label} average plus 1 SD`, decimals: 4 },
      ...(target ? [{ key: "target", label: target.label ?? "Target", decimals: 4 }] : []),
      ...(obr ? [{ key: "obr", label: obr.label ?? "OBR forecast", decimals: 4 }] : []),
    ],
    rows,
  });
}

/**
 * One headline dial (PLAN.md section 6), "coloured dial": a half-circle
 * gauge whose arc is painted along its length on the heat map's scale,
 * each short piece by its own distance from the 2016-19 average in SD
 * (blue on the better side, red on the worse, by the series' `good`;
 * grey and teal for a measure with no better direction; near-white near
 * the average, capped at ±3 SD), with a
 * dark needle at the latest value and small dark ticks for the target and
 * the OBR forecast. Under it: the value with a small change arrow, a chip
 * in the tile's colour ("2.0 SD above 2016-19 avg"), History (the series
 * in a dialog) and How it works (the definition, the marks in words, the
 * dates and the 24-period line). The foot is one short line, "Oct 2026 ·
 * next 20 Jan". A value off the scale pins to the end with an arrow and
 * still prints in full. The gauge is role="img" with the same facts as
 * text. The colour scale's legend is the strip's (DialStrip), not each
 * dial's.
 *
 * @param {Object} props
 * @param {{key: string, title: string, icon: string, subtitle: string, series: string}} props.spec - From views.js DIALS
 * @param {Object|null} props.dial - The dial's entry in dials.json (dataContract.readDials)
 * @param {"loading"|"ready"|"missing"|"error"} [props.status]
 */
export default function Dial({ spec, dial, status = "ready" }) {
  const [history, setHistory] = useState(false);
  const cardRef = useRef(null);
  const manifest = useManifest();
  const { code: country } = useCountry();
  const titleId = `dial-${spec.key}-title`;
  const seriesId = dial?.series ?? spec.series;
  const measure = spec.measure ?? DIAL_MEASURES[spec.key] ?? displayLabel(seriesId, dial?.label ?? spec.title);
  const staleFrom = dial ? staleSource(spec.series, manifest, dial) : null;
  const throughText = dial && (dial.data_through_label || dial.data_through) ? `Data through ${dial.data_through_label ?? formatPeriod(dial.data_through)}` : null;
  const cardDates = useCardDates({
    text: throughText,
    series: [seriesId],
    stale: staleFrom ? [{ series: { label: null }, source: staleFrom }] : [],
  });

  const header = (period, download) => (
    <div className="dial-header">
      <div className="dial-header-row">
        <h3 id={titleId} className="dial-title">
          <TitleIcon name={spec.icon} />
          <span className="title-text">{spec.title}</span>
        </h3>
        {period && <span className="dial-period">{period}</span>}
        {download}
      </div>
    </div>
  );

  if (!dial || dial.value == null) {
    return (
      <article className="dial-card is-empty" aria-labelledby={titleId} data-state={status}>
        {header(null, null)}
        <div className="dial-measure">
          <span className="dial-measure-text">{measure}</span>
        </div>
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
  const definition = dialSubtitle(spec.subtitle, dial) ?? dial.label;
  // The publisher's own label when the file gives one ("2026 JUL-SEP")
  const period = dial.period_name ?? observationLabel({ period: dial.period, label: dial.period_label });
  const change = changeClause({ value: dial.value, period: dial.period }, dial.previous && { ...dial.previous, label: dial.previous.period_name ?? dial.previous.period_label ?? dial.previous.label }, { unit, decimals: dial.decimals, flatThreshold: dial.flat_threshold ?? dial.change?.flat_threshold ?? null });
  const badge = changeBadge(dial, unit);
  const Arrow = badge ? ARROWS[badge.direction] : null;
  const refs = referenceTexts(dial, fmt);
  const base = bandBaseline(dial.references);
  const z = zOf(dial.value, base);
  const chip = zChipText(z);
  // Which way is better (dials.json good): the arc and chip are blue on the better side, red on the worse
  const good = readGood(dial.good);
  const segments = arcSegments(scale, base, good);
  const ticks = (dial.references ?? []).filter((r) => ["target", "obr_forecast", "cbo_projection", "nowcast", "zero_line"].includes(r.kind) && (r.value != null || r.kind === "zero_line"));
  const target = ticks.find((r) => r.kind === "target");
  const obr = ticks.find((r) => r.kind === "obr_forecast");
  // The US dials' CBO projections (one or two: the measure, and potential
  // growth or the noncyclical rate), drawn as the OBR forecast is
  const cbo = ticks.filter((r) => r.kind === "cbo_projection");
  // The US Growth dial's GDPNow: a model estimate for the quarter after the
  // needle's, drawn as a longer tick with a ring so it is told apart from
  // the needle and from CBO's dots, even at the same value
  const nowcast = ticks.find((r) => r.kind === "nowcast");
  const nowcastDrawn = nowcast != null && nowcast.value >= scale.min && nowcast.value <= scale.max;
  // The US Prices dial's second reading (CPI-U beside the PCE needle): a
  // hollow triangle outside the arc and a smaller line under the value
  const second = dial.secondary?.value != null ? dial.secondary : null;
  const secondAt = second ? Math.min(1, Math.max(0, (second.value - scale.min) / (scale.max - scale.min))) : null;
  const off = pinned ? `, beyond the ${pinned === "above" ? "top" : "bottom"} of the ${fmtEnd(scale.min)} to ${fmtEnd(scale.max)} scale` : "";
  const zText = z != null ? describeZ(z) : null;
  const aria = `${spec.title}: ${definition}, ${fmt(dial.value)} in ${period}${off}. Scale ${fmtEnd(scale.min)} to ${fmtEnd(scale.max)}.${refs.length ? ` ${refs.join(". ")}.` : ""}${zText ? ` ${zText[0].toUpperCase()}${zText.slice(1)}.` : ""}${second ? ` ${second.label} ${fmt(second.value)} in ${second.period_name ?? formatPeriod(second.period)}.` : ""}`;
  const [nx, ny] = point(t, R - TRACK / 2 - 5);
  const offset = windowOffset(dial);
  const sparkLabel = (p) => (offset == null ? formatPeriod(p, { short: true }) : windowLabel(p, offset) ?? formatPeriod(p, { short: true }));
  // Every period between the first and last, a missing one kept as a break
  const sparkRows = fillPeriods((dial.sparkline ?? []).filter((p) => p.value != null)).map((p) => ({ label: sparkLabel(p.period), value: p.value ?? null }));
  const label = baselineLabel(DEFAULT_BASELINE);
  const source = sourceWords(dial);
  // A definition in the file of its own (not "<label>. <source>")
  const fileDefinition = !source && dial.how_it_works?.definition ? dial.how_it_works.definition : null;
  const download = (
    <ChartDownloadMenu
      download={{
        chartRef: cardRef,
        name: `dial-${spec.key}`,
        exportOptions: { title: `${spec.title}: ${measure}` },
        csv: () => dialCsv({ dial, title: spec.title, measure, base, country }),
      }}
      chartTitle={`${spec.title}: ${measure}`}
      ariaLabel={`Download ${spec.title}`}
    />
  );
  // Each mark's words for its tooltip (DialMarks): what it is, its value, its source
  const RANK = { target: 0, obr_forecast: 1, cbo_projection: 1, nowcast: 2, zero_line: 3 };
  const markOf = (ref) => {
    const v = ref.kind === "zero_line" ? 0 : ref.value;
    const at = (v - scale.min) / (scale.max - scale.min);
    if (at < 0 || at > 1) return null;
    const [inner, outer] = tickSpan(ref.kind);
    const label =
      ref.kind === "target"
        ? `${country === "us" ? "Fed's" : "Bank of England's"} ${ref.label ?? `${fmt(v)} target`}`
        : ref.kind === "zero_line"
          ? "Zero"
          : `${ref.label ?? (ref.kind === "obr_forecast" ? "OBR forecast" : "CBO projection")}: ${fmt(v)}`;
    return {
      key: `${ref.kind}-${v}`,
      rank: RANK[ref.kind] ?? 2,
      label,
      detail: ref.kind === "zero_line" ? `No change: ${fmtEnd(0)}` : null,
      source: ref.source || null,
      anchor: point(at, outer),
      hit: { circle: point(at, (inner + outer) / 2) },
    };
  };
  const marks = [
    { key: "needle", rank: -1, label: `Latest: ${fmt(dial.value)} (${shortPeriod(period)})`, detail: dial.label ?? null, source, anchor: [nx, ny], hit: { line: [CX, CY, nx, ny] } },
    ...ticks.map(markOf).filter(Boolean),
    ...(second
      ? [
          {
            key: "second",
            rank: 2.5,
            label: `${second.label}: ${fmt(second.value)}`,
            detail: second.period_name ?? (second.period ? formatPeriod(second.period) : null),
            source: second.source ?? null,
            anchor: point(secondAt, R + TRACK / 2 + 10),
            hit: { circle: point(secondAt, R + TRACK / 2 + 6) },
          },
        ]
      : []),
  ].sort((a, b) => a.rank - b.rank);
  const bandSource = (dial.references ?? []).find((r) => r.kind === "baseline_band")?.source ?? null;
  const bandText = base ? `${label} average ${fmt(base.mean)}, ±1 SD band ${fmt(base.low)} to ${fmt(base.high)}` : null;
  const arcHover = {
    d: arc(0, 1),
    point: (share, r = R + TRACK / 2) => point(share, r),
    focusText: base ? { label: bandText, detail: goodText(good), source: bandSource } : { label: `Scale ${fmtEnd(scale.min)} to ${fmtEnd(scale.max)}`, detail: `No ${label} average for this measure` },
    at: (share) => {
      const value = scale.min + share * (scale.max - scale.min);
      const zHere = base ? zOf(value, base) : null;
      if (zHere == null) return { label: fmt(value), detail: null };
      const near = Math.abs(zHere) < 0.5;
      const side = toneSide(zHere, good);
      const meaning = near ? null : side === "better" ? "better than average" : side === "worse" ? "worse than average" : "neither better nor worse";
      return { label: `${fmt(value)} here`, detail: [describeZ(zHere), meaning].filter(Boolean).join(", "), band: bandText, source: bandSource };
    },
  };
  // The key under the gauge: only the marks this dial uses
  const keyItems = [
    ...(target ? [{ kind: "target", label: "Target" }] : []),
    ...(obr ? [{ kind: "forecast", label: "OBR forecast" }] : []),
    ...(cbo.length ? [{ kind: "forecast", label: "CBO projection" }] : []),
    ...(nowcastDrawn ? [{ kind: "nowcast", label: `GDPNow model estimate, ${nowcast.period.slice(-2)}` }] : []),
    ...(second ? [{ kind: "second", label: second.label }] : []),
    ...(ticks.some((r) => r.kind === "zero_line") ? [{ kind: "zero", label: "Zero" }] : []),
  ];
  const infoRows = [
    ["Measure", dial.label],
    ["Definition", fileDefinition ? `${definition}. ${fileDefinition}` : definition],
    ["Source", source],
    ["Baseline", base ? `${label} average ${fmt(base.mean)}; ±1 SD ${fmt(base.low)} to ${fmt(base.high)}` : null],
    ["Better when", goodText(good)],
    ["Next release", cardDates?.nextLong],
  ];

  return (
    <article ref={cardRef} className="dial-card" aria-labelledby={titleId}>
      {header(shortPeriod(period), download)}
      <div className="dial-measure">
        <span className="dial-measure-text">{measure}</span>
        <span className="dial-measure-tip" data-export="skip">
          <InfoTip label={dial.label ?? measure} content={infoRows} />
        </span>
      </div>
      <div className="dial-plot">
        <div className="dial-gauge-box">
          <svg className="dial-gauge" viewBox="0 0 200 116" role="img" aria-label={aria}>
            {/* A hairline edge round the arc, so its near-white middle still reads */}
            <path className="dial-edge" d={arc(0, 1)} strokeWidth={TRACK + 2} />
            {segments.length ? (
              segments.map((s) => (
                // Each piece a hair longer than its share, so no seams show
                <path key={s.t0} className="dial-segment" d={arc(s.t0, Math.min(1, s.t1 + 0.004))} stroke={s.colour} strokeWidth={TRACK} data-z={s.z.toFixed(2)} />
              ))
            ) : (
              <path className="dial-track" d={arc(0, 1)} strokeWidth={TRACK} />
            )}
            {ticks.map((ref) => {
              const v = ref.kind === "zero_line" ? 0 : ref.value;
              const at = (v - scale.min) / (scale.max - scale.min);
              if (at < 0 || at > 1) return null;
              // The target crosses the arc; a forecast stands outside it with a dot
              const [inner, outer] = tickSpan(ref.kind);
              const [x0, y0] = point(at, inner);
              const [x1, y1] = point(at, outer);
              return (
                <g key={`${ref.kind}-${v}`} className={`dial-tick is-${ref.kind}`}>
                  <line x1={x0} y1={y0} x2={x1} y2={y1} />
                  {outsideArc(ref.kind) && <circle cx={x1} cy={y1} r={ref.kind === "nowcast" ? 2.8 : 2.2} />}
                </g>
              );
            })}
            {second && (() => {
              // A hollow triangle pointing at the arc from outside it
              const [tx, ty] = point(secondAt, R + TRACK / 2 + 2);
              const [bx, by] = point(secondAt, R + TRACK / 2 + 10);
              const angle = (Math.atan2(by - ty, bx - tx) * 180) / Math.PI;
              return (
                <g className="dial-secondary" transform={`translate(${tx} ${ty}) rotate(${angle})`}>
                  <path d="M0,0 L8,-4.5 L8,4.5 Z" />
                </g>
              );
            })()}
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
          <DialMarks marks={marks} arc={arcHover} name={spec.title} />
        </div>
        <DialKey items={keyItems} />
      </div>
      <p className="dial-reading">
        <span className="dial-value">
          {fmt(dial.value)}
          {pinned && <span className="dial-off-scale"> (off the scale)</span>}
        </span>
        {badge && (
          <span className={`dial-change is-${badge.direction}`} aria-hidden="true">
            <Arrow size={14} strokeWidth={2.25} />
            {badge.text}
          </span>
        )}
        <span className="policy-sr-only">
          {` in ${period}`}
          {change ? `, ${change}` : ""}.
        </span>
      </p>

      <p className={second ? "dial-chip-row has-second" : "dial-chip-row"}>
        {/* The card's rows are a shared grid, so the second reading shares the chip's row */}
        {second && (
          <span className="dial-second">
            <svg viewBox="0 0 10 10" width="10" height="10" aria-hidden="true" className="dial-second-mark">
              <path d="M1,5 L9,1 L9,9 Z" />
            </svg>
            {second.label} {fmt(second.value)} ({shortPeriod(second.period_name ?? formatPeriod(second.period))})
          </span>
        )}
        {chip && (
          <span className="dial-chip" style={chipStyle(z, good)} data-step={zStep(z)} title={zText ?? undefined}>
            {chip}
          </span>
        )}
      </p>
      <div className="dial-links" data-export="skip">
        <button type="button" className="dial-history" onClick={() => setHistory(true)} aria-label={`History: ${dial.label ?? spec.title}`}>
          <History size={16} aria-hidden="true" />
          History
        </button>
        <TabLink tab={spec.key} className="dial-history" aria-label={`See ${spec.title.toLowerCase()}: open the tab`}>
          See {spec.title.toLowerCase()}
          <ChevronRight size={16} aria-hidden="true" />
        </TabLink>
      </div>
      <div className="dial-how-row" data-export="skip">
        <Disclosure compact title="How it works">
          <div className="dial-how">
            <p>{definition}.</p>
            {fileDefinition && <p>{fileDefinition}</p>}
            {dial.how_it_works?.secondary && <p>{dial.how_it_works.secondary}</p>}
            <p>
              {usSpelling(
                `The arc is coloured by distance from the ${label} average, in standard deviations: near-white close to it, deepest at 3 SD. ${goodText(good)} The needle marks the latest value.`,
                country,
              )}
            </p>
            <ul className="dial-refs">
              {target && <li>Dark tick across the arc: {target.label ?? `target, ${fmt(target.value)}`}.</li>}
              {obr && (
                <li>
                  Dark tick with a dot: {obr.label ?? "OBR forecast"}, {fmt(obr.value)}.
                </li>
              )}
              {cbo.map((r) => (
                <li key={r.label}>
                  Dark tick with a dot: {r.label}, {fmt(r.value)}.
                </li>
              ))}
              {nowcast && (
                <li>
                  {nowcastDrawn ? "Longer tick with a ring" : "Off the scale, so not drawn"}: {nowcast.label}, {fmt(nowcast.value)}.
                </li>
              )}
              {second && (
                <li>
                  Hollow triangle: {second.label}, {fmt(second.value)} in {second.period_name ?? formatPeriod(second.period)} ({second.source}).
                </li>
              )}
              {ticks.some((r) => r.kind === "zero_line") && <li>Grey tick: zero.</li>}
              {base && (
                <li>
                  {label} average {fmt(base.mean)}; one SD either side runs from {fmt(base.low)} to {fmt(base.high)}.
                </li>
              )}
              {!target && <li>This measure has no official target.</li>}
            </ul>
            {nowcast && (
              <p>
                GDPNow is the Atlanta Fed&apos;s model estimate of growth in a quarter whose official figure is not out yet. It is updated as new data come in, with no judgment added. It is not an official forecast of the
                Atlanta Fed, its president, the Federal Reserve System or the FOMC. Source:{" "}
                <a href={nowcast.url} target="_blank" rel="noreferrer">
                  Federal Reserve Bank of Atlanta
                </a>
                .
              </p>
            )}
            {cardDates && (cardDates.through || cardDates.updated || cardDates.nextLong || cardDates.staleLines.length > 0) && (
              <dl className="dial-dates">
                {cardDates.through && (
                  <div>
                    <dt>Data through</dt>
                    <dd>{cardDates.through.replace(/^Data through\s+/i, "")}</dd>
                  </div>
                )}
                {cardDates.updated && (
                  <div>
                    <dt>Updated</dt>
                    <dd>{cardDates.updated}</dd>
                  </div>
                )}
                {cardDates.nextLong && (
                  <div>
                    <dt>Next release</dt>
                    <dd>{cardDates.nextLong}</dd>
                  </div>
                )}
                {cardDates.staleLines.map((line) => (
                  <div key={line}>
                    <dt>Late</dt>
                    <dd>{line}</dd>
                  </div>
                ))}
              </dl>
            )}
            {sparkRows.length > 1 && (
              <>
                <TileTrend
                  rows={sparkRows}
                  name={spec.title}
                  format={fmt}
                  seriesLabel={`Last ${sparkRows.length} periods`}
                  highlight={sparkRows.at(-1).label}
                  minSpan={dial.sparkline_min_span ?? 1}
                />
                <p className="policy-sr-only">
                  The line shows the last {sparkRows.length} periods, from {fmt(sparkRows[0].value)} in {sparkRows[0].label} to {fmt(sparkRows.at(-1).value)} in {sparkRows.at(-1).label}.
                </p>
              </>
            )}
            {(source || dial.how_it_works?.source) && (
              <p className="dial-source">
                Source:{" "}
                {dial.how_it_works?.source && /^https?:/.test(dial.how_it_works.source) ? (
                  <a href={dial.how_it_works.source} target="_blank" rel="noreferrer">
                    {source ?? "the publisher's data"}
                  </a>
                ) : (
                  dial.how_it_works?.source ?? source
                )}
              </p>
            )}
          </div>
        </Disclosure>
      </div>
      <div className="dial-foot">
        <CardFoot dates={cardDates} />
      </div>
      {history && (
        <SeriesHistoryDialog
          seriesId={seriesId}
          title={dial.label ?? spec.title}
          icon={spec.icon}
          baseline={base}
          target={target ? { value: target.value, label: target.label ?? `Target ${fmt(target.value)}` } : null}
          good={good}
          onClose={() => setHistory(false)}
        />
      )}
    </article>
  );
}
