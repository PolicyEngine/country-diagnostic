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

/** The short name to show for a series (or row): the map, else its short_label, else its label. */
export function displayLabel(seriesOrId, fallback = null) {
  const id = typeof seriesOrId === "string" ? seriesOrId : seriesOrId?.series ?? seriesOrId?.id;
  if (id && DISPLAY_LABELS[id]) return DISPLAY_LABELS[id];
  if (seriesOrId && typeof seriesOrId === "object") return seriesOrId.short_label ?? seriesOrId.label ?? fallback;
  return fallback ?? id ?? "";
}
