/**
 * Short, plain names for rows, legends and dials, by series id: the page
 * shows these; the full label (the series file's `label`) stays in the
 * info tooltip, the CSV and screen-reader text. Anything not listed uses
 * the file's own short_label.
 */
export const DISPLAY_LABELS = {
  gdp_3m3m: "GDP, 3 months on 3",
  gdp_index: "GDP, on a year earlier",
  gdp_qoq: "GDP, quarter on quarter",
  gdp_ph: "GDP per head",
  ias_expect: "Public inflation expectations",
  dmp_price_expect: "Firms' price expectations",
  hci_all: "HCI: all households",
  hci_decile_1: "HCI: lowest-income tenth",
  hci_decile_10: "HCI: highest-income tenth",
  hci_retired: "HCI: retired",
  hci_private_renter: "HCI: private renters",
  cpi_energy: "Household energy CPI",
  rti_median_pay: "Median pay (payroll)",
  rhdi_ph: "Real income per head",
  psnb: "Borrowing",
  psnd_ex_boe: "Net debt, excluding Bank of England",
  psnd_ex: "Net debt, including Bank of England",
  psnfl: "Net financial liabilities",
  receipts_nics: "National Insurance receipts",
  v_u: "Vacancies per unemployed",
  afford: "House price to earnings",
  mort_eff: "Average mortgage rate",
  mort_2y: "2-year fixed mortgage",
  mort_5y: "5-year fixed mortgage",
  saving_rate_instant: "Instant-access savings",
  saving_rate_1y: "1-year fixed savings bond",
};

// The US page's short names. Some US ids match UK ones (cpi_energy, v_u),
// so a US series or row never takes a UK name
export const US_DISPLAY_LABELS = {
  v_u: "Job openings per unemployed",
  pce_price: "PCE prices",
  core_pce: "Core PCE",
  core_cpi: "Core CPI-U",
  gdp_saar: "Real GDP, annual rate",
  real_ahe: "Real hourly earnings",
  customs_12m: "Customs (12 months)",
};

// The publishers of US series and heat-map rows (their files carry no country)
const US_PUBLISHERS = /^(BEA|BLS|Census Bureau|FHFA|Federal Reserve|Freddie Mac|University of Michigan|Treasury|PolicyEngine from (BLS|BEA|Treasury|Federal Reserve))/;

/** Whether a series file or heat-map row is the US page's. */
const isUs = (x) => x?.country === "us" || US_PUBLISHERS.test(x?.source?.publisher ?? x?.publisher ?? "");

// The end of a full label that names the series' transform, before any bracket
const TRANSFORM_CLAUSE =
  /, (?:12 months to date, % of GDP|12 months to date, change on a year earlier|3 months to date on a year earlier|change on a year earlier|12-month change|4-quarter change|3 months on the previous 3 months)(?: \(percentage points\))?(?=(?: \([^()]*\))?$)/;

/**
 * A series' full label where its published values are shown: files whose
 * heat-map row is a change say so in the label ("Bank Rate, change on a year
 * earlier"), which is wrong beside the level ("Bank Rate").
 */
export const levelLabel = (series) => (!series?.transform || series.transform === "level" ? series?.label : String(series.label ?? "").replace(TRANSFORM_CLAUSE, ""));

/** The short name to show for a series (or row): the map, else its short_label, else its label. */
export function displayLabel(seriesOrId, fallback = null) {
  const id = typeof seriesOrId === "string" ? seriesOrId : seriesOrId?.series ?? seriesOrId?.id;
  if (seriesOrId && typeof seriesOrId === "object" && isUs(seriesOrId)) {
    return (id && US_DISPLAY_LABELS[id]) ?? seriesOrId.short_label ?? seriesOrId.label ?? fallback;
  }
  if (id && DISPLAY_LABELS[id]) return DISPLAY_LABELS[id];
  if (seriesOrId && typeof seriesOrId === "object") return seriesOrId.short_label ?? seriesOrId.label ?? fallback;
  return fallback ?? id ?? "";
}
