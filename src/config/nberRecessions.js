/**
 * US recessions as the National Bureau of Economic Research dates them:
 * from the month of the business-cycle peak to the month of the trough,
 * since the 2-year Treasury yield begins (June 1976). Checked against
 * NBER's table on 18 December 2026; NBER has dated no peak since April
 * 2020's trough.
 */
export const NBER_SOURCE = {
  label: "National Bureau of Economic Research, US business cycle expansions and contractions",
  href: "https://www.nber.org/research/data/us-business-cycle-expansions-and-contractions",
  checked: "2026-12-18",
};

export const NBER_RECESSIONS = [
  { peak: "1980-01", trough: "1980-07" },
  { peak: "1981-07", trough: "1982-11" },
  { peak: "1990-07", trough: "1991-03" },
  { peak: "2001-03", trough: "2001-11" },
  { peak: "2007-12", trough: "2009-06" },
  { peak: "2020-02", trough: "2020-04" },
];
