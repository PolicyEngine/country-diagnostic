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

/** The US page's glossary (its Sources and methods tab). */
export const US_GLOSSARY = {
  cpi_u: { term: "CPI-U", meaning: "BLS's consumer price index for all urban consumers: the most-quoted US inflation measure. BLS does not revise the unadjusted index once published." },
  cpi_w: { term: "CPI-W", meaning: "The consumer price index for urban wage earners and clerical workers. Its July-September average sets the Social Security cost-of-living adjustment." },
  chained: { term: "Chained CPI-U", meaning: "A CPI-U that allows for shoppers switching between goods as relative prices change. The IRS indexes tax brackets and other amounts to it." },
  pce: { term: "PCE prices", meaning: "BEA's price index for personal consumption expenditures. The Federal Reserve's 2% inflation goal is defined on it." },
  cps: { term: "Current Population Survey", meaning: "The monthly household survey (Census Bureau for BLS) behind the unemployment rate, participation and U-6." },
  ces: { term: "Current Employment Statistics", meaning: "The monthly BLS survey of employers behind payroll employment and average hourly earnings." },
  fiscal_year: { term: "Fiscal year", meaning: "The federal budget year, October to September, named by the year it ends: FY2027 runs from October 2026 to September 2027." },
  mts: { term: "Monthly Treasury Statement", meaning: "Treasury's monthly account of federal receipts, outlays and the deficit." },
  debt_public: { term: "Debt held by the public", meaning: "Federal debt held outside the government's own accounts (including by the Federal Reserve), here as a share of GDP." },
  sd: GLOSSARY.sd,
  cbo: { term: "CBO", meaning: "Congressional Budget Office: Congress's nonpartisan budget and economic forecaster, publishing a baseline each year and updates between." },
  spf: { term: "Survey of Professional Forecasters", meaning: "The Philadelphia Fed's quarterly survey of about 40 private forecasters; the charts show its median forecasts." },
  vintage: GLOSSARY.vintage,
  cola: { term: "COLA", meaning: "The cost-of-living adjustment to Social Security and SSI each January, the CPI-W rise between the July-September averages of the last two years." },
  indexing: { term: "Indexing", meaning: "Raising an amount set in law each year by a price index, as the IRS does for tax brackets with chained CPI-U." },
  frozen: { term: "Frozen threshold", meaning: "An amount set in law in dollars and never indexed, so inflation lowers its real value each year." },
};

/** A country's glossary: the US page's, else the UK's. */
export const glossaryFor = (code) => (code === "us" ? US_GLOSSARY : GLOSSARY);

/** The Methodology tab's anchor for a shared term. */
export const glossaryAnchor = (key) => `term-${key}`;
