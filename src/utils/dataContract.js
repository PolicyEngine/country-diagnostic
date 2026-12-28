/**
 * The data contract: every public/data file the page reads, its name and
 * how it is read. This is the only module that knows the files' field
 * names (plan.yaml `schemas:`), so a change on the pipeline side is a
 * change here. Each reader is lenient: a missing optional field gives a
 * default, never a crash, so an incomplete file renders as an empty or
 * partial state.
 *
 * Files with a schema in plan.yaml: series/<id>.json, heatmap/<tab>.json,
 * dials.json, vintages/<variable>.json, manifest.json. Files whose shape
 * plan.yaml does not give yet (calendar.json, households.json,
 * fiscal_drag.json) follow the shapes documented on their readers below.
 */
import { byPeriod, periodOrdinal, windowOffset, withWindow } from "./periods";
import { DEFAULT_BASELINE } from "./deviation";
import { changeUnit } from "./values";

export const FILES = {
  manifest: "manifest.json",
  dials: "dials.json",
  calendar: "calendar.json",
  households: "households.json",
  fiscalDrag: "fiscal_drag.json",
  obrComparison: "obr_comparison.json",
  hciGroups: "hci_groups.json",
  // US: what changed between CBO's last two baselines
  cboBaselineChanges: "cbo_baseline_changes.json",
  series: (id) => `series/${id}.json`,
  heatmap: (tab) => `heatmap/${tab}.json`,
  vintages: (variable) => `vintages/${variable}.json`,
};

const asArray = (value) => (Array.isArray(value) ? value : []);
const num = (value) => (value == null || value === "" || !Number.isFinite(Number(value)) ? null : Number(value));

/**
 * A series file (plan.yaml schemas.series): id, label, short_label, unit,
 * decimals, frequency, source {publisher, dataset, series_id, url,
 * licence}, release {last_release, next_release}, transform,
 * period_convention, observations [{period, value, first_published?,
 * label?}], data_through, fetched_at. Observations come back sorted.
 */
export function readSeries(json) {
  if (!json || typeof json !== "object") return null;
  const fiscal = json.frequency === "FY" || json.period_convention === "fiscal_year";
  const observations = asArray(json.observations)
    .filter((o) => o && o.period != null)
    .map((o) => ({ ...o, period: String(o.period), value: num(o.value) }))
    .sort((a, b) => periodOrdinal(a.period, { fiscal }) - periodOrdinal(b.period, { fiscal }));
  const withValue = observations.filter((o) => o.value != null);
  return {
    id: json.id,
    // The US page writes "% of GDP" with its sign (the UK's has none)
    ...(json.country ? { country: json.country } : {}),
    label: json.label ?? json.id,
    short_label: json.short_label ?? json.label ?? json.id,
    unit: json.country === "us" ? usUnit(json.unit) ?? "" : json.unit ?? "",
    decimals: json.decimals ?? 1,
    frequency: json.frequency ?? null,
    transform: json.transform ?? null,
    period_convention: json.period_convention ?? null,
    flat_threshold: json.flat_threshold ?? null,
    source: json.source ?? {},
    release: json.release ?? {},
    notes: asArray(json.notes),
    observations,
    // The pipeline's values after its transform (`transform`), in
    // `transformed_unit`; observations stay as published
    transformed: asArray(json.transformed)
      .filter((o) => o && o.period != null)
      .map((o) => ({ ...o, period: String(o.period), value: num(o.value) }))
      .sort((a, b) => periodOrdinal(a.period, { fiscal }) - periodOrdinal(b.period, { fiscal })),
    transformed_unit: json.transformed_unit ?? null,
    data_through: json.data_through ?? withValue.at(-1)?.period ?? null,
    fetched_at: json.fetched_at ?? null,
    fiscal,
    // A series published by group (the Household Costs Indices by income
    // decile and tenure): [{ id, label, observations }] (not in plan.yaml yet)
    breakdown: asArray(json.breakdown).map((b) => ({
      id: b.id ?? b.label,
      label: b.label ?? b.id,
      kind: b.kind ?? null,
      observations: asArray(b.observations)
        .map((o) => ({ ...o, period: String(o.period), value: num(o.value) }))
        .sort((x, y) => periodOrdinal(x.period) - periodOrdinal(y.period)),
    })),
  };
}

/**
 * A value's distance from its row's average in SD, unrounded. The file's z
 * is this rounded to two decimals, and rounding that again to one for the
 * page can print 1.3 for a 1.249 the dial and the history print as 1.2.
 * The file's own z where it has none (not compared) or where its value and
 * baseline do not give it.
 */
function fullZ(value, z, baseline) {
  const fileZ = num(z);
  if (fileZ == null || value == null || baseline?.mean == null) return fileZ;
  const sd = Math.max(Number(baseline.sd) || 0, Number(baseline.sd_floor) || 0);
  if (!(sd > 0)) return fileZ;
  const exact = (value - Number(baseline.mean)) / sd;
  return Math.abs(exact - fileZ) < 0.01 ? exact : fileZ;
}

/** A heat map row whose latest value and cells carry their unrounded distances. */
const withFullZ = (row) => {
  const full = (c) => ({ ...c, z: fullZ(num(c.value), c.z, row.baseline) });
  return { ...row, latest: row.latest ? full(row.latest) : row.latest, cells: asArray(row.cells).map(full) };
};

/**
 * A heat map file (plan.yaml schemas.heatmap): tab, baseline {start, end},
 * columns ["2025-11", …], groups [{id, label, rows [{series, label, unit,
 * transform, period_convention?, decimals?, latest {period, value, z,
 * label?}, baseline {mean, sd, n, short, sd_floor, start?, end?}, cells
 * [{period, value, z, column?, label?}], flags [], release?}]}].
 *
 * A cell's `column` (the month column it sits under) is optional: without
 * it, the column comes from its period (periods.columnOf).
 */
export function readHeatmap(json) {
  if (!json || typeof json !== "object") return null;
  // The pipeline writes each cell's `period` as its month column and keeps
  // the observation's own period in `source_period`
  const cell = (c) => ({
    ...c,
    column: c.column ?? (c.source_period !== undefined ? String(c.period) : undefined),
    period: c.source_period ?? c.period,
    value: num(c.value),
    z: num(c.z),
  });
  // A US file: the US pipeline lists its not-yet-available rows (the UK's has no such list)
  const isUs = json.country === "us" || Array.isArray(json.not_yet_available);
  return {
    tab: json.tab,
    baseline: json.baseline ?? DEFAULT_BASELINE,
    // Other baseline windows a reader can choose: { "2015-19": {start, end} }
    baselineWindows: json.baseline_windows ?? null,
    columns: asArray(json.columns).map(String),
    groups: withNotYet(
      asArray(json.groups).map((g) => ({
        id: g.id ?? g.label,
        label: g.label ?? g.id,
        // A detail group the page opens folded (the US files mark them)
        folded: g.folded === true,
        rows: asArray(g.rows).map(withFullZ).map((r) => ({
          ...r,
          unit: changeUnit(r.transform, isUs ? usUnit(r.unit) : r.unit),
          label: r.label ?? r.series,
          latest: r.latest ? withWindow([{ ...r.latest, value: num(r.latest.value), z: num(r.latest.z) }], windowOffset(r.period_convention, r.transform))[0] : null,
          baseline: r.baseline ?? null,
          cells: withWindow(asArray(r.cells).map(cell), windowOffset(r.period_convention, r.transform)),
          flags: asArray(r.flags),
        })),
      })),
      asArray(json.not_yet_available),
    ),
    // Row groups the plan lists that have no series yet: [{id, label, reason}]
    omittedGroups: asArray(json.omitted_groups),
    dataThrough: json.data_through ?? null,
  };
}

/** A US unit as the page shows it: a share of GDP as a percentage. */
const usUnit = (unit) => (unit === "percent_of_gdp" ? "percent" : unit);

/**
 * The rows a heat map lists as not yet available (the US rows that need a
 * key nobody has set), each added at the end of its group as a row with no
 * values: shown greyed with its reason, never coloured or opened. A file
 * without the list (the UK's) is unchanged.
 */
function withNotYet(groups, notYet) {
  if (!notYet.length) return groups;
  const out = groups.map((g) => ({ ...g, rows: [...g.rows] }));
  for (const n of notYet) {
    const row = {
      series: n.series,
      label: `${n.label ?? n.series} (not yet available)`,
      short_label: n.short_label ?? n.label ?? n.series,
      unit: n.unit ?? "percent",
      coloured: false,
      latest: null,
      baseline: null,
      cells: [],
      flags: [],
      status: "not_yet_available",
      notYet: n.reason ?? "Not yet available",
      // Its publisher, so the row reads as a US one
      source: { publisher: n.publisher ?? "Census Bureau" },
    };
    const group = out.find((g) => g.label === n.group || g.id === n.group);
    if (group) group.rows.push(row);
    else out.push({ id: n.group ?? "not_yet", label: n.group ?? "Not yet available", rows: [row] });
  }
  return out;
}

/**
 * dials.json (plan.yaml schemas.dial): an array of dials, or { dials: [] }.
 * Each: id, series, value, period, label?, data_through, previous {value,
 * period, label?}, change_text, scale {min, max}, references [{kind,
 * value, low, high, label, source}], sparkline [{period, value}],
 * how_it_works {definition, references, source}. Keyed by id and series.
 */
export function readDials(json) {
  const list = Array.isArray(json) ? json : asArray(json?.dials);
  const byKey = {};
  for (const d of list) {
    if (!d) continue;
    const dial = {
      ...d,
      value: num(d.value),
      previous: d.previous ? { ...d.previous, value: num(d.previous.value) } : null,
      references: asArray(d.references),
      sparkline: asArray(d.sparkline).filter((p) => p && p.period != null).sort(byPeriod),
    };
    for (const key of [d.id, d.series, String(d.id ?? "").replace(/^dial-/, "")]) if (key) byKey[key] = dial;
  }
  return byKey;
}

/**
 * A vintages file (plan.yaml schemas.vintages): variable, unit,
 * period_type (calendar_year | fiscal_year), outturn [{period, value,
 * source, as_of}], vintages [{id: "2010-06", label: "June 2010",
 * publisher: "OBR" | "HM Treasury", values [{period, value}]}],
 * source_files [{name, sha256}]. Optionally outturn_note, the subtitle
 * naming which outturn is used.
 */
export function readVintages(json) {
  if (!json || typeof json !== "object") return null;
  return {
    variable: json.variable,
    unit: json.unit ?? "",
    period_type: json.period_type ?? "calendar_year",
    outturn: asArray(json.outturn).map((o) => ({ ...o, period: String(o.period), value: num(o.value) })),
    vintages: asArray(json.vintages).map((v) => ({
      ...v,
      id: String(v.id),
      label: v.label ?? String(v.id),
      values: asArray(v.values).map((p) => ({ ...p, period: String(p.period), value: num(p.value) })),
    })),
    outturn_note: json.outturn_note ?? null,
    source_files: asArray(json.source_files),
    // A level file's extras (vintages/gdp_level.json): the index's unit
    // and base, the method in words and the pipeline's own summary
    unit_label: json.unit_label ?? null,
    index_unit: json.index_unit ?? null,
    index_base: json.index_base ?? null,
    method_note: json.method_note ?? null,
    summary: json.summary && typeof json.summary === "object" ? json.summary : null,
    label: json.label ?? null,
    licence: json.licence ?? json.source?.licence ?? null,
  };
}

/**
 * A level vintages file shown as its index (2019 = 100): every outturn and
 * forecast value replaced by its `index`, the unit "index".
 */
export function asIndex(file) {
  if (!file) return file;
  return {
    ...file,
    unit: "index",
    outturn: file.outturn.map((o) => ({ ...o, value: o.index == null ? null : num(o.index) })),
    vintages: file.vintages.map((v) => ({ ...v, values: v.values.map((p) => ({ ...p, value: p.index == null ? null : num(p.index) })) })),
  };
}

/**
 * manifest.json (plan.yaml schemas.manifest): updated, checked,
 * data_through by tab (either { prices: "2026-11" } or { by_tab: {…} }),
 * policyengine {version, policyengine_uk}, sources [{id, last_release,
 * next_release, status: ok|stale|failed}], flags [].
 */
export function readManifest(json) {
  if (!json || typeof json !== "object") return null;
  const through = json.data_through?.by_tab ?? json.data_through ?? {};
  return {
    updated: json.updated ?? null,
    checked: json.checked ?? null,
    dataThroughByTab: typeof through === "object" ? through : {},
    // The same, as periods: { jobs: "2026-09" }
    periodByTab: json.data_through_period && typeof json.data_through_period === "object" ? json.data_through_period : {},
    policyengine: json.policyengine ?? null,
    sources: Object.fromEntries(asArray(json.sources).filter((s) => s?.id).map((s) => [s.id, s])),
    flags: asArray(json.flags),
    // Series the plan lists but this version leaves out: [{plan_id, reason}]
    excluded: asArray(json.excluded),
    // The all-data files and the newest and next releases (data job)
    files: json.files && typeof json.files === "object" ? json.files : null,
    latest_release: json.latest_release ?? null,
    next_release: json.next_release ?? null,
    // The US public finances build's block: { sources [{id, repo, commit}], … }
    public_finances: json.public_finances && typeof json.public_finances === "object" ? json.public_finances : null,
  };
}

/**
 * calendar.json (plan.yaml schemas.calendar): { from, to, ons_status,
 * releases [{date, label, title, publisher, tabs, provisional, source}],
 * hand_entered [{publisher, label, source, checked, next_date,
 * dates_in_window, note}] }, or a bare array of releases. Read as
 * { releases (sorted by date), notes [{publisher, label, note, source}]
 * for hand-entered sources with no date in the window, onsStatus }.
 */
export function readCalendar(json) {
  const list = Array.isArray(json) ? json : asArray(json?.releases);
  const releases = list
    .filter((r) => r && r.date && r.label)
    .map((r) => ({ ...r, id: r.id ?? `${r.label}-${r.date}` }))
    .sort((a, b) => String(a.date).localeCompare(String(b.date)));
  const notes = asArray(json?.hand_entered)
    .filter((h) => h && !h.next_date && h.note)
    // The note's first sentence only: the rest is for whoever keeps the file
    .map((h) => ({ publisher: h.publisher ?? null, label: h.label ?? null, note: String(h.note).split(/(?<=\.)\s+/)[0], source: h.source ?? null }));
  return {
    releases,
    notes,
    // The days the calendar covers
    from: json?.from ?? null,
    to: json?.to ?? null,
    onsStatus: Array.isArray(json) ? null : json?.ons_status ?? null,
    // The day the calendar was built ("from" is three weeks earlier)
    today: Array.isArray(json) ? null : json?.today ?? null,
    // Sources dated by hand whose next date is known: { publisher, label, date }
    byHand: asArray(json?.hand_entered)
      .filter((h) => h && h.next_date && h.label)
      .map((h) => ({ publisher: h.publisher ?? null, label: h.label, date: String(h.next_date), source: h.source ?? null })),
  };
}

/**
 * households.json (shape not in plan.yaml yet; this is what the page reads):
 * {
 *   benefit_uprating: { state, april: "2027-04", september_cpi {value, period},
 *     uprating, announced?, next_input?, history [{year, september_cpi, uprating}],
 *     not_cpi [{benefit, from, to, change}],
 *     example_family { description, years: ["2026-27", "2027-28"],
 *       rows [{item, values: [number, number], unit: "gbp_month"|"gbp_year"}] } },
 *   triple_lock: { state, april, rise, earnings {value, period, label},
 *     cpi {value, period}, floor, set_by: "earnings"|"cpi"|"floor",
 *     weekly {from, to}, history [{year, earnings, cpi, floor, rise, set_by}],
 *     next { april, state, earnings, cpi, projected, note } },
 *   policyengine?: { version, policyengine_uk }
 * }
 */
export function readHouseholds(json) {
  if (!json || typeof json !== "object") return null;
  return {
    benefit_uprating: readUprating(json.benefit_uprating),
    triple_lock: readTripleLock(json.triple_lock),
    policyengine: json.policyengine ?? null,
  };
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
/** "2026-07" as the 3 months ending then: "May to July 2026". */
function threeMonthsTo(period) {
  const m = /^(\d{4})-(\d{2})$/.exec(period ?? "");
  if (!m) return null;
  const end = Number(m[2]) - 1;
  const start = (end + 10) % 12;
  return `${MONTHS[start]}${start > end ? ` ${Number(m[1]) - 1}` : ""} to ${MONTHS[end]} ${m[1]}`;
}
/** April "2027" as its financial year "2027-28". */
const fiscalOf = (april) => (/^\d{4}$/.test(String(april ?? "")) ? `${april}-${String(Number(april) + 1).slice(2)}` : null);

const FAMILY_ITEMS = {
  uc_standard_allowance: "Universal Credit standard allowance",
  uc_child_element: "Universal Credit child element",
  uc_housing_costs_element: "Universal Credit housing element",
  universal_credit: "Universal Credit",
  child_benefit: "Child Benefit",
  LHA_cap: "Local Housing Allowance cap",
  hbai_household_net_income: "Household net income",
};

/**
 * households.json benefit_uprating, as written by the pipeline: { april,
 * state, rule, september_cpi [{april, september, value, first_published}],
 * uprating_by_year [{april, year, september_cpi, uc_standard_allowance_rise,
 * uc_child_element_rise, basic_state_pension_rise, new_state_pension_rise,
 * rates_basis, citation {title, url}, note}],
 * uc_act_2025 {uplift_percent {year: pct}, citation, url}, dwp_comparison
 * {year, items [{label, dwp, policyengine, matches}]}, example_family
 * {description, years {year: {item: £ a year}}, note}, dates }. Read into
 * what the cards draw; a file already in that form passes through.
 */
function readUprating(u) {
  if (!u || typeof u !== "object") return null;
  if (!Array.isArray(u.september_cpi)) return u;
  const rows = u.september_cpi.filter((r) => r && num(r.value) != null);
  const now = rows.find((r) => String(r.april) === String(u.april)) ?? rows.at(-1);
  const year = fiscalOf(u.april);
  const uplift = num(u.uc_act_2025?.uplift_percent?.[year]);
  return {
    april: u.april ?? null,
    state: u.state ?? null,
    rule: u.rule ?? null,
    september_cpi: now ? { period: now.september, value: num(now.value), first_published: num(now.first_published) } : null,
    uprating: now ? num(now.value) : null,
    not_cpi:
      uplift != null
        ? [{ benefit: "Universal Credit standard allowance", text: `September CPI, then a further ${uplift}% uplift in ${year}`, citation: u.uc_act_2025?.citation, href: u.uc_act_2025?.url }]
        : [],
    history: Array.isArray(u.uprating_by_year) && u.uprating_by_year.length
      ? u.uprating_by_year.map((r) => ({
          year: String(r.april),
          fiscal_year: r.year ?? fiscalOf(r.april),
          september_cpi: num(r.september_cpi),
          september_cpi_period: r.september_cpi_period ?? null,
          uc_standard_allowance: num(r.uc_standard_allowance_rise),
          uc_standard_allowance_monthly: num(r.uc_standard_allowance_monthly),
          uc_child_element: num(r.uc_child_element_rise),
          basic_state_pension: num(r.basic_state_pension_rise),
          new_state_pension: num(r.new_state_pension_rise),
          proposed: /proposed/i.test(r.rates_basis ?? ""),
          basis: r.rates_basis ?? null,
          rates_source: r.rates_source ?? null,
          note: r.note ?? null,
          citation: r.citation?.title ? { title: r.citation.title, url: r.citation.url ?? null } : null,
        }))
      : rows.map((r) => ({ year: String(r.april), september_cpi: num(r.value) })),
    dwp_comparison: u.dwp_comparison ?? null,
    // The Universal Credit Act 2025 rise in words, as the pipeline wrote it
    uc_explanation: u.uc_act_2025?.explanation?.text ? readUcExplanation(u.uc_act_2025) : null,
    // Each standard allowance's path under the Act: { SINGLE_OLD: [{year, amount}], ... }, DWP's published rate where there is one
    uc_paths: Object.fromEntries(
      Object.entries(u.uc_act_2025?.standard_allowance ?? {}).map(([k, v]) => [k, asArray(v?.path).map((p) => ({ year: String(p.year), amount: num(p.published ?? p.amount_rounded) }))]),
    ),
    announced: u.dates?.announced ?? null,
    source: u.dates?.source ?? u.dwp_comparison?.source ?? null,
    example_family: readFamily(u.example_family),
    // The other example households, in the file's order (the pipeline leaves out one it cannot compute)
    example_households: asArray(u.example_households).map(readHousehold).filter(Boolean),
  };
}

/** An example household's amounts in both years: only what the card draws. */
function readFamily(family) {
  const years = family?.years && typeof family.years === "object" ? Object.keys(family.years) : [];
  if (!years.length) return null;
  return {
    description: family.description ?? null,
    note: family.note ?? null,
    lha: readLha(family.lha),
    years,
    rows_note: family.rows_note ?? null,
    // PolicyEngine's amounts next to the published rates
    published_check: asArray(family.published_check)
      .filter((c) => c?.label && num(c.published) != null && num(c.policyengine) != null)
      .map((c) => ({ year: String(c.year), label: String(c.label), rate: num(c.rate), unit: c.unit ?? "", periods: num(c.periods), published: num(c.published), policyengine: num(c.policyengine), difference: num(c.difference) ?? 0 })),
    // Every amount added to or taken from net income, itemised by the pipeline
    lines: asArray(family.rows)
      .filter((r) => r && r.label && years.every((y) => num(r[y]) != null))
      .map((r) => ({ variable: String(r.variable ?? r.label), label: String(r.label), kind: r.kind ?? "income", values: years.map((y) => num(r[y])) })),
    rows: Object.entries(FAMILY_ITEMS)
      .filter(([key]) => years.some((y) => family.years[y]?.[key] != null))
      .map(([key, item]) => ({ item, unit: "gbp_year", values: years.map((y) => num(family.years[y]?.[key])) })),
  };
}

/**
 * One of example_households: as the example family, with its name and icon
 * for the selector, its facts, how its inputs are set (`basis`), what is
 * counted and not, and PolicyEngine's amounts against the published rates.
 */
function readHousehold(h) {
  const family = readFamily(h);
  if (!family || !h.id || !h.label) return null;
  const words = (list) => asArray(list).filter((t) => typeof t === "string" && t);
  return {
    ...family,
    id: String(h.id),
    label: String(h.label),
    icon: h.icon ?? null,
    facts: asArray(h.facts).filter((f) => f?.text).map((f, i) => ({ key: `${f.icon ?? "fact"}-${i}`, icon: f.icon ?? null, text: String(f.text) })),
    basis: h.basis ?? null,
    counted: words(h.counted),
    not_counted: words(h.not_counted),
    sources: asArray(h.sources).filter((x) => x?.label && x?.url).map((x) => ({ label: String(x.label), href: String(x.url) })),
  };
}

/**
 * The example family's Local Housing Allowance: { brma, category, year,
 * cap_monthly, rent_monthly, uncovered_rent_monthly, freeze_caveat {text,
 * title, url}, source }, all from the file.
 */
function readLha(lha) {
  if (!lha || typeof lha !== "object") return null;
  const caveat = lha.freeze_caveat;
  return {
    area: lha.brma ?? null,
    category: lha.category ?? null,
    year: lha.year ?? null,
    cap: num(lha.cap_monthly ?? lha.uc_monthly_rate),
    rent: num(lha.rent_monthly),
    uncovered: num(lha.uncovered_rent_monthly),
    caveat: caveat?.text ? { text: caveat.text, title: caveat.title ?? null, url: caveat.url ?? null } : null,
    source: lha.source ?? null,
  };
}

/**
 * households.json triple_lock, as written by the pipeline: { rule, current
 * {april, rise, binding, inputs {earnings, cpi, floor}, new_state_pension_
 * before, new_state_pension_after_dwp, state}, history [{april,
 * cpi_september, earnings_may_july, floor, rule, rule_rise, binding,
 * actual_rise_basic, note, citation, basic_state_pension, new_state_pension}], projection {april, rise, binding, cpi_latest,
 * earnings_latest} }. Read into what the cards draw.
 */
function readTripleLock(t) {
  if (!t || typeof t !== "object") return null;
  if (!t.current) return t;
  const c = t.current;
  const earnings = c.inputs?.earnings;
  const cpi = c.inputs?.cpi;
  const p = t.projection;
  return {
    rule: t.rule ?? null,
    april: c.april ?? null,
    rise: num(c.rise),
    set_by: c.binding ?? null,
    state: c.state ?? null,
    source: c.source ?? null,
    weekly:
      num(c.new_state_pension_before) != null
        ? { from: num(c.new_state_pension_before), to: num(c.new_state_pension_after_dwp ?? c.new_state_pension_after_computed) }
        : null,
    earnings: earnings ? { period: earnings.period, label: threeMonthsTo(earnings.period), value: num(earnings.value_used) } : null,
    cpi: cpi ? { period: cpi.period, value: num(cpi.value_used) } : null,
    floor: num(c.inputs?.floor) ?? 2.5,
    next: p
      ? { april: p.april, state: "inputs_pending", projected: num(p.rise), earnings: num(p.earnings_latest?.value), cpi: num(p.cpi_latest?.value), due: p.inputs_due ?? null }
      : null,
    history: asArray(t.history).map((h) => ({
      year: String(h.april),
      floor: num(h.floor),
      cpi: num(h.cpi_september?.value_used),
      earnings: num(h.earnings_may_july?.value_used),
      rise: num(h.actual_rise_basic ?? h.rule_rise),
      set_by: h.binding ?? null,
      rule: h.rule ?? null,
      note: h.note ?? null,
      citation: h.citation?.title ? { title: String(h.citation.title), url: h.citation.url ?? null } : null,
      basis: h.cpi_september?.basis ?? null,
      // The full weekly rates from that April, £ a week, where the file has them
      basic_weekly: num(h.basic_state_pension),
      new_weekly: num(h.new_state_pension),
    })),
  };
}

/**
 * The Universal Credit Act 2025 standard allowance rise (households.json
 * benefit_uprating.uc_act_2025.explanation): the amounts at each step and
 * the two rates, the year before's uplift (why the start is below last
 * year's rate) and the pipeline's sentence, kept for the table and About.
 */
function readUcExplanation(act) {
  const e = act.explanation;
  const [a] = String(e.year ?? "").split("-");
  const prevYear = /^\d{4}$/.test(a) ? `${Number(a) - 1}-${String(Number(a)).slice(2)}` : null;
  return {
    year: e.year ?? null,
    prev_year: prevYear,
    before: num(e.before),
    start: num(e.start),
    after_cpi: num(e.after_cpi),
    after: num(e.after),
    rise: num(e.rise_percent),
    cpi: num(e.cpi),
    uplift: num(e.uplift),
    prev_uplift: prevYear ? num(act.uplift_percent?.[prevYear]) : null,
    text: String(e.text),
  };
}

/**
 * fiscal_drag.json (pipeline modal_fiscal_drag.py): { status: "pending" }
 * before anything has run; "partial" with the thresholds and the
 * CPI-uprated counterfactual but no population estimate (extra null);
 * "ready" with both. { tax_year, thresholds [{year, personal_allowance,
 * higher_rate, earnings_index, *_gbp, earnings_gbp_week, earnings_months,
 * in_force}], counterfactual_thresholds {tax_year, personal_allowance_gbp,
 * higher_rate_gbp, by_year [{year, september_cpi, personal_allowance_gbp,
 * higher_rate_gbp}]}, extra {taxpayers, higher_rate_taxpayers} | null,
 * legislated_until, policyengine }. `pending`: no thresholds to show.
 */
export function readFiscalDrag(json) {
  if (!json || typeof json !== "object") return { pending: true, status: "pending" };
  const thresholds = asArray(json.thresholds).filter((r) => r && r.year);
  const shown = (json.status === "ready" || json.status === "partial") && thresholds.length > 0;
  return {
    ...json,
    thresholds,
    extra: json.extra && typeof json.extra === "object" ? json.extra : null,
    counterfactual_thresholds: json.counterfactual_thresholds ?? null,
    pending: !shown,
  };
}

/**
 * obr_comparison.json: the latest outturns against the OBR's latest
 * forecast for the same period. { vintage, publication, rows [{measure,
 * series, period, period_name, outturn, forecast, difference, unit,
 * forecast_source}], psnb {measure, fiscal_year, year_to_date_to,
 * year_to_date_name, year_to_date_gbp_bn, obr_full_year_gbp_bn, note} }.
 */
export function readObrComparison(json) {
  if (!json || typeof json !== "object") return null;
  return {
    vintage: json.vintage ?? null,
    publication: json.publication ?? null,
    rows: asArray(json.rows)
      .filter((r) => r && r.measure)
      .map((r) => ({ ...r, outturn: num(r.outturn), forecast: num(r.forecast), difference: num(r.difference) })),
    psnb: json.psnb ?? null,
  };
}

/**
 * hci_groups.json: the Household Costs Indices' latest 12-month rate for
 * each household group. { period, label ("Sep-2026 [p]"), unit, measure,
 * source {publisher, dataset, file, licence}, groups [{group, value}] }.
 */
export function readHciGroups(json) {
  if (!json || typeof json !== "object") return null;
  const groups = asArray(json.groups)
    .filter((g) => g && g.group && num(g.value) != null)
    .map((g) => ({ group: String(g.group), value: num(g.value) }));
  if (!groups.length) return null;
  return {
    period: json.period ?? null,
    label: json.label ?? null,
    unit: json.unit ?? "percent",
    measure: json.measure ?? null,
    source: json.source ?? null,
    groups,
  };
}

// Stable parse functions for useDataFile (one per reader)
const json = (read) => (text) => read(JSON.parse(text));
/**
 * cbo_baseline_changes.json (schemas/cbo_baseline_changes.schema.json):
 * old and new baselines {id, label}, groups [{id, label}], series [{id,
 * group, label, unit, period_type, note, old, new, change}], the
 * convention and revision checks, source, credit, licence. Series with no
 * revision are dropped.
 */
export function readCboBaselineChanges(json) {
  if (!json || typeof json !== "object" || !json.old || !json.new) return null;
  const points = (list) => asArray(list).filter((p) => p && p.period != null).map((p) => ({ ...p, period: String(p.period), value: num(p.value) }));
  return {
    ...json,
    groups: asArray(json.groups),
    series: asArray(json.series)
      .map((s) => ({
        ...s,
        old: points(s.old),
        new: points(s.new),
        change: asArray(s.change).map((c) => ({ period: String(c.period), abs: num(c.abs), pct: num(c.pct) })),
      }))
      .filter((s) => s.change.length > 0),
    credit: json.credit ?? { text: "Based on the CBO baseline tracker by Max Ghenis and Pavel Makarchuk", url: "https://cbo-baseline-tracker.vercel.app" },
    source: json.source ?? { repo: "US-CBO/cbo-data", commit: "", url: "https://github.com/US-CBO/cbo-data" },
  };
}

export const PARSE = {
  series: json(readSeries),
  heatmap: json(readHeatmap),
  dials: json(readDials),
  vintages: json(readVintages),
  manifest: json(readManifest),
  calendar: json(readCalendar),
  households: json(readHouseholds),
  fiscalDrag: json(readFiscalDrag),
  obrComparison: json(readObrComparison),
  hciGroups: json(readHciGroups),
  cboBaselineChanges: json(readCboBaselineChanges),
};
