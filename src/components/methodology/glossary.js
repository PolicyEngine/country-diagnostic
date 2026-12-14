/**
 * Terms the charts share, defined once on the Methodology tab and linked
 * from each card's "About this chart" (InfoSections: `{ ref: key }`).
 *
 * @type {Record<string, {term: string, meaning: string}>}
 */
export const GLOSSARY = {
  cpi: { term: "CPI", meaning: "Consumer prices index: the official measure of inflation, and the one the Bank of England's 2% target applies to." },
  cpih: { term: "CPIH", meaning: "CPI including owner occupiers' housing costs and council tax. ONS uses it to deflate earnings." },
  rpi: { term: "RPI", meaning: "Retail prices index: an older measure that ONS does not treat as a national statistic, still used for some contracts and index-linked gilts." },
  lfs: { term: "Labour Force Survey", meaning: "The ONS household survey behind the employment, unemployment and inactivity rates, reported for rolling 3-month windows." },
  awe: { term: "Average weekly earnings", meaning: "Pay per employee from the ONS Monthly Wages and Salaries Survey. Regular pay leaves out bonuses; total pay includes them." },
  real_pay: { term: "Real pay", meaning: "Pay growth after inflation: here, average weekly earnings deflated by CPIH." },
  gva: { term: "Gross value added", meaning: "The value of output less the inputs used to make it: the measure behind monthly GDP." },
  psnb: { term: "Public sector net borrowing", meaning: "What the public sector spends beyond its receipts in a period, excluding public sector banks." },
  psnd: { term: "Public sector net debt", meaning: "The public sector's financial liabilities less its liquid assets, here as a share of GDP and excluding the Bank of England." },
  sd: { term: "Standard deviation (SD)", meaning: "How far a measure's values spread around their average. The heat map measures each value's distance from its 2016-19 average in SDs of the 2016-19 values." },
  obr: { term: "OBR", meaning: "Office for Budget Responsibility: the UK's official fiscal forecaster, publishing forecasts each spring and autumn." },
  vintage: { term: "Forecast vintage", meaning: "One published forecast, named by the month it came out." },
  uprating: { term: "Uprating", meaning: "The annual April rise in benefit rates, by convention the CPI rate for the September before." },
  triple_lock: { term: "Triple lock", meaning: "The rule that the State Pension rises each April by the highest of earnings growth, September CPI and 2.5%." },
  fiscal_drag: { term: "Fiscal drag", meaning: "The rise in tax paid when tax thresholds stay fixed while incomes rise." },
};

/** The Methodology tab's anchor for a shared term. */
export const glossaryAnchor = (key) => `term-${key}`;
