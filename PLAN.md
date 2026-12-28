# UK economy tracker: plan for review

Repo: `PolicyEngine/country-diagnostic` (local clone at `/Users/vahid/country-diagnostic`). Name: **UK economy tracker**, at `policyengine.org/uk/economy` (decided 14 December 2026; see section 15).

This is a plan only. This planner scaffolded, committed and pushed nothing. The machine-readable version is `plan.yaml` in the same folder. I checked every data source below on 14 December 2026: the indicator table gives each one's status and the value I saw.

## Contents

1. Goals and audience
2. What is in version 1 and what waits
3. Template reuse
4. Page-by-page layout
5. The heat map and its baseline
6. The four dials
7. Households tab
8. Forecast vintages chart
9. Indicator table
10. Data pipeline
11. Design and neutrality
12. Accessibility
13. Testing
14. Deployment and embedding
15. Decisions (14 December 2026)
16. Open questions
17. Build sequence
18. What I dropped from the standard planner, and why

## 1. Goals and audience

The dashboard shows, once a month and on each release day, where the UK economy stands against its pre-pandemic norm, and what that means for households. Most economic dashboards stop at the economy. The Households tab is where PolicyEngine adds something: it turns the latest CPI and earnings figures into benefit and State Pension rates, and counts the extra income taxpayers that frozen thresholds create.

Audience: the public, journalists and policy researchers. Readers should be able to answer three questions in under a minute:

- Which measures are far from normal right now, and in which direction?
- How has each one moved over the last year?
- What do the latest figures mean for next April's benefits, the State Pension and income tax?

The data model is country-neutral (series, groups, tabs and dials are configuration), so a US or Canada version can reuse the frame later. This plan covers the UK only.

## 2. What is in version 1 and what waits

| Version | Contents |
|---|---|
| v1 | Template chrome (PolicyEngine header, teal title band, sticky tabs and sub-tabs, white cards on grey). Four dials with History and How it works. Heat map on tabs 1-6. History chart cards on every tab. Households tab items a-c: benefit uprating, triple lock, fiscal drag. Forecast vintages chart for GDP growth, CPI, unemployment and borrowing. "Updated" and "Data through" on the band and every card. All data (Excel and CSV) at the top; CSV, PNG, SVG and text downloads on every card. Next releases strip. Latest outturn against the OBR October 2026 forecast. Advanced options on the heat map (baseline window, Reset to baseline). Sources and methods tab. |
| v1.1 | Forecast vintages against first-release outturn (toggle, built for GDP growth) and a real GDP level version. OBR in-year monthly borrowing profile. Ofgem price cap and the National Living Wage bite, which have no confirmed machine-readable source yet. |
| v2 | Real household income nowcast by income decile, and poverty nowcasts for children, working-age adults and pensioners, from PolicyEngine UK microsimulation with the latest CPI and earnings. PolicyEngine's macro tools (`forecast_uk`, `svar_inflation_incidence` in PolicyEngine/macro) could supply the inputs. A chart builder page like EconHeatmap's Chart Genie. US and Canada versions. |
| Not planned | GfK consumer confidence and S&P Global PMIs need licences. Free substitutes for later: the Decision Maker Panel's uncertainty series (sheet "Overall uncertainty" in the monthly file I opened) and the Bank of England Agents' summary of business conditions (quarterly text). |

## 3. Template reuse

The template is PolicyEngine's UK Autumn Budget 2026 dashboard (`PolicyEngine/uk-autumn-budget-dashboard-2026`, commit `02673b7`, 2 December 2026; live at `policyengine.org/uk/autumn-budget-2026`). I read the clone at `/private/tmp/claude-501/s/141385372262/scratchpad/ab-template` without changing it. I also traced what each chrome file imports. Several files that look like generic chrome import budget modules: `ChartMoreInfo` pulls in measure revenue and policy details, `chartCsv` imports geography, `ViewTabs` imports publication code, and the chart card imports the outlook's fiscal-year helpers. The "keep as-is" list is therefore short, and step 1 of the build is stripping, not copying.

### The template's stack, and where it overrides the generic planner

| Item | Template | Generic planner or skills say | Decision |
|---|---|---|---|
| ui-kit | `^0.12.0`. `layout.tsx` renders `PolicyEngineShell` and imports `styles.css` and `legacy/tokens.css` | 0.4.0; no `PolicyEngineShell` | Follow the template |
| Charts | recharts `^2.15` | recharts 3.8 or later with `niceTicks="snap125"` | Follow the template: use its axis helpers in `chartTheme.js` (`zeroBasedAxis`, `symmetricAxis`, fitted axes) |
| Language | TSX shell (`layout.tsx`, `page.tsx`), JSX components (`App.jsx` is 1,571 lines), JS utilities, `allowJs` | TSX | Keep the mix for speed; new components in JSX |
| Tabs | Five views and sub-tabs, in the address as `?tab=` and `?sub=` | At most four tabs | Eight tabs (see section 18) |
| Tests | vitest 4, jsdom, Testing Library; colour guard; download-format test; tab smoke test | vitest | Follow the template |
| Python | 3.13, uv, `policyengine[uk]` pinned through `uv.lock` | Same | Same |

### Copy as-is

- Config: `postcss.config.mjs`, `eslint.config.mjs`, `tsconfig.json`, `.gitattributes`, `.prettierignore`, `.python-version`.
- App shell assets: `src/app/fonts.css`, `src/app/fonts/` (self-hosted Inter and its licence), `src/app/siteHeader.css`, `src/app/icon.svg`, `src/assets/policyengine-*.svg`.
- `src/utils/siteNav.js` (the policyengine.org UK menu).
- Components: `Disclosure`, `PillChevron`, `PillSelect`, `Tip`, `TitleIcon`, `ViewToggle` (chart/table), `SeriesToggle` (show or hide lines), `SectionHeading`, `Note`, `StatTiles`, `SiteFooter`, `SubTabs`, `CountUpText`, `HomeButton`, `ViewportTooltip`, `FloatingTooltip`, `SwapTransition`, `Reveal`, each with its CSS.
- Hooks: `useCollapse`, `usePresence`, `useSegmentThumb`, `useElementWidth`, `useCountUp`, `useScrollReveal`, `useDataFile`.
- Utilities: `downloadFile`, `rasteriseSvg`, `exportDomAsSvg`, `svgHelpers`, `textMeasure`, `tooltipPlacement`, `chartLogo`, `chartMotion`, `legendLayout`, `ChartUnitLabel`, `useWidth`, `analytics` (policyengine.org's Google Analytics property, production builds only).
- `src/test/colourGuard.js`.

### Adapt

| Template file | Becomes | Change |
|---|---|---|
| `package.json` | same | Rename to `country-diagnostic`; drop `canonicalize`, `d3` and `topojson-client` unless a chart needs them |
| `next.config.ts` | same | `basePath` defaults to `/uk/economy`; keep the policyengine version read from `uv.lock`; drop the household API check and geography list |
| `vercel.json` | same | Cache headers for `/uk/economy/data/*` |
| `src/app/layout.tsx`, `page.tsx` | same | Keep `PolicyEngineShell`, header CSS, fonts, footer and analytics. Drop the publication boot, early-manifest, chart-chunk, boot-view and deep-link scripts. Bake "Updated" and "Data through" into the static HTML from `manifest.json` |
| `src/app/globals.css` | same | Keep tokens, site nav, band, sticky tabs, cards, section headings, disclosures, chart grid, legends, footer and responsive rules. Drop the policies, timeline, map, household and measure sections. Add the deviation tokens to `:root` |
| `src/App.jsx` | same | New `VIEWS` (eight tabs). Keep the sticky band, tabs, sub-tabs and address sync. Remove the policy selector, year pill, landing page, publication and measure-catalogue providers. Add the dial strip and the next-releases strip |
| `ViewTabs.jsx` | same | Remove the publication import |
| `livingStandards/LsCard.jsx` | `ChartCard.jsx` | The chart card: title and period, one-sentence headline, a visible subtitle line for caveats (new), controls pill, chart/table toggle, Download, plot and legend, closed "About this chart" (How it's calculated, Definitions, Caveats, Sources), and "Data through" in the foot. Monthly and quarterly date labels instead of fiscal years |
| `livingStandards/ViewCard.jsx` | `MultiViewCard.jsx` | Imports only |
| `livingStandards/HeadlineTile.jsx` | `KpiTile.jsx` | The KPI card with sparkline, as on the "Forecast changes" and "Poverty" sub-tabs. Monthly and quarterly axes; a minimum span per series so a 0.1-point move stays flat |
| `OverTimeChart.jsx`, `LsCharts.jsx` | `charts/HistoryChart.jsx` | Line over time with the 2016-19 band shaded and optional target and OBR forecast lines |
| `ChartMoreInfo.jsx`, `InfoSections.jsx` | same | Keep the four-part structure; delete the employer-cost, zero-measure, population and measure-revenue parts |
| `ChartTooltip.jsx`, `GroupedLegend.jsx` | same | Remove measure-catalogue and year imports |
| `ChartDownloadMenu.jsx`, `chartDownloads.js`, `chartCsv.js`, `exportFrame.js`, `exportChartAsSvg.js` | same | Keep CSV, PNG, SVG and text. Every file carries "Data through", "Updated" and the source instead of the selected policies |
| `ControlBar.jsx` | same | Each card supplies its own options (transform, range, baseline window) |
| `chartTheme.js` | same | Keep colours, axis helpers and margins; drop the measure ramps; add the deviation ramp as the JS mirror of the CSS tokens |
| `YearSlider.jsx` | `VintageSlider.jsx` | Choose one forecast vintage; keep keyboard support; drop the play button |
| `FrozenThresholdsCard.jsx`, `frozenThresholds.js` | Fiscal drag card | Thresholds against average earnings, outturn then OBR forecast |
| `MethodologyTab.jsx`, `methodology/*` | Sources and methods tab | Generated source table, baseline rule, glossary |
| `sources.js` | same pattern | Generated from the series configuration |
| `uk_budget_data/living_standards/obr.py` | `country_diagnostic_data/sources/obr.py` | Reads the EFO economy tables and the historical forecasts database |
| `uk_budget_data/living_standards/modal_run.py` | Fiscal drag Modal job | Image and `uv_sync` pattern |
| `uk_budget_data/state_pension.json` | removed | Rates read from policyengine-uk and checked against DWP's page in a test |
| `colourGuard.test.js`, `downloadFormats.test.js`, `tabsSmoke.test.jsx`, `viewTabs.test.jsx`, `shellStickyNav.test.jsx`, `src/test/setup.js` | same | New tabs; drop the Web Crypto and publication-cache setup |
| `Makefile` | same | `install`, `fetch`, `build-data`, `validate`, `households`, `test`, `dev`, `build`; no Docker targets |
| `.github/workflows/ci.yml` | same | One Python job and one web job; no shards or certified-data jobs |
| `.github/workflows/adopt-policyengine-release.yml` | simplified | Draft PR on a new policyengine bundle; triggers the households and fiscal drag jobs |

### Drop

- All of `src/uk_budget_data/` except the two files adapted above: budget measures, reforms, publication, attestation, receipts, manifests, constituencies, the household API and data limits.
- Household calculator: `HouseholdCalculator`, `HouseholdScatter*`, `personal/*`, `PersonalImpactTab`, the household hooks and utilities.
- Policy selection: `PolicySelector`, `PolicyCards`, `PolicyChange`, `policies/*`, `MeasureKey`, `MeasureRowLabel`, `MeasureSharesChart`, `MeasureEffectsView`, `MeasuresPovertyCard`, measure and policy utilities.
- Budget charts: `BudgetaryImpactChart`, `WaterfallChart`, `DistributionalChart`, `DecileImpactCard`, `SummaryMetricChart`, `OBRComparisonTable`, `OBRDumbbellChart` (dumbbell dots overlap when changes are tiny), `ObrDifferencePanel`.
- Geography: constituency map and table, regions, geography methodology and utilities, map data files.
- Young people, pensioners and age sections; the landing page; the overview drawer; twin links; the replication line (its content moves to the methods tab).
- Publication machinery: `components/publication/*`, `utils/publication/*`, `publicationBoot.ts`, update toast, unpublished-year placeholders, `scripts/check-public-files.mjs` and their tests.
- Drill and mock material: `.beads/`, `docs/budget-day-*`, `docs/w5-handover.md`, W4 and W5 fixtures, publication fixtures, attestation and silhouette scripts.
- The Cloud Run household API: `Dockerfile`, `docker-compose.yml`, `cloudbuild.yaml`, `cloudbuild-rollback.yaml`, `.gcloudignore`, the deploy-api, read-api-memory and results-on-modal workflows. The Modal workflow's pattern is reused for fiscal drag.
- `public/data/*`, `public/reports/*`, `data_inputs/*` (except the OBR workbooks), and the Python `tests/`.

### New components the template lacks

**Dial** (`src/components/dials/Dial.jsx`, SVG). A 180-degree gauge on a neutral grey track. A light band marks the 2016-19 average plus or minus one standard deviation. Ticks mark the target (CPI only) and the OBR forecast for the period. A dark needle shows the latest value. Below the gauge: the value in large type, its period, "Data through", the change on the previous release in words ("little changed from 3.5% in September" under the flat threshold), and a 24-month sparkline from `KpiTile`. Each dial has two links. History opens the series' chart card. How it works opens a disclosure with the definition, what the marks mean and the source. A value outside the scale pins to the end with an arrow and still prints in full. The SVG has `role="img"` and a text equivalent.

**Heat map** (`src/components/heatmap/HeatMap.jsx`, HTML table with `role="grid"`). See section 5.

**Forecast vintages chart** (`src/components/charts/ForecastVintagesChart.jsx`, Recharts inside `ChartCard`). See section 8.

**Next releases strip** (`ReleaseStrip.jsx`) and **forecast comparison table** (`ForecastComparisonTable.jsx`).

## 4. Page-by-page layout

Every page has the same frame, top to bottom:

1. **PolicyEngine site header** (`PolicyEngineShell`, policyengine.org's UK menu).
2. **Title band** (teal): "UK economy tracker", a one-line description, "Updated 16 Dec 2026 · Data through November 2026 (prices), August to October 2026 (jobs)", and two buttons: All data (Excel) and All data (CSV).
3. **Dial strip**: Prices, Jobs, Pay, Growth. It scrolls away; the tab bar below it stays sticky.
4. **Next releases strip**: chips such as "Labour market: 15 Dec", "CPI: 16 Dec", "GDP and public finances: 22 Dec", from the ONS release calendar API plus hand-entered Bank of England and OBR dates.
5. **Sticky folder tabs**, kept in the address as `?tab=` and `?sub=`.
6. **Content** in white cards on grey; the template's compact footer.

Every topic tab follows the template's takeaway, evidence, detail order: the heat map first, then chart cards, then any notes. Every chart card has a one-sentence headline computed from its data, a visible subtitle carrying the main caveat, the controls pill, chart/table toggle, Download, the plot, "Data through", and a closed "About this chart".

| Tab | Sub-tabs | Heat-map groups | Chart cards |
|---|---|---|---|
| Prices | none | Headline; Underlying; Essentials; Pipeline; Expectations; Who it hits | CPI, CPIH and RPI with the 2% target line; CPI by component (each component's own 12-month rate: food, energy, services, goods); Household Costs Indices by income decile, tenure and retired households (latest quarter); forecast vintages for CPI |
| Jobs | none | Employment; Unemployment; Inactivity; Tightness | Unemployment and inactivity rates; vacancies per unemployed person; payrolled employees, change on a year earlier; forecast vintages for unemployment |
| Pay and incomes | none | Earnings; Real pay; Minimum wage; Household income | Nominal and real pay growth; public and private regular pay; real household disposable income per head and the saving ratio |
| Growth and spending | none | Output; Spending; Business | Monthly GDP 3 months on 3 months, with services, production and construction; retail sales and household consumption; **forecast vintages for real GDP growth** |
| Money and housing | none | Rates; Mortgages; Credit and saving; Housing | Bank Rate with 2-year and 10-year gilt yields; quoted mortgage rates and approvals; house prices and private rents, change on a year earlier |
| Public finances | Overview; Against the forecast | Borrowing; Debt; Receipts | Borrowing year to date against the same months last year; net debt excluding the Bank of England as a share of GDP. Against the forecast: borrowing year to date against the OBR full-year forecast; forecast vintages for borrowing; latest outturn against the OBR October 2026 forecast for CPI, unemployment, earnings and GDP |
| Households | Benefit uprating; Triple lock; Fiscal drag | none | See section 7 |
| Sources and methods | none | none | What the dashboard shows and does not; the baseline and colour rule; every series with publisher, dataset, ID, endpoint, frequency, lag, transform and licence (generated from the configuration); how "Updated" and "Data through" are set; model versions; revisions; glossary |

## 5. The heat map and its baseline

Each topic tab opens with a heat map, as on EconHeatmap.

- **Rows**: measures grouped by sub-category (the groups in section 4).
- **Columns**: Measure; Latest (value and period); 2016-19 average; then the last 12 months. Quarterly series, and Labour Force Survey and vacancy series (3-month rolling windows), put each value in the column of the window's last month: unemployment for July to September 2026 sits under September. A month not yet published shows a dash.
- **Cell colour**: standard deviations from the 2016-19 average of the row's transformed series, z = (value − baseline mean) / baseline SD, in seven steps: within 0.5 SD either side is "near", then steps at 0.5-1.5, 1.5-2.5 and 2.5 or more SD below (teal) or above (grey-purple). Values beyond 3 SD use the end step. The cell always prints the value; colour is never the only carrier.
- **Sort**: by category (default) or by distance from the average (the latest |z|).
- **Interaction**: focus or hover shows the value, period, z, baseline mean and SD, and release date. Enter or a click opens the series' history card in a dialog.
- **Advanced options** (inside the Options pill): baseline window (2016-19 default, 2015-19, 2010-19), colour on or off, "Show distance in SD" (prints the signed z-score in each cell in place of the value), and Reset to baseline, which restores 2016-19 and colour on. The page ships each series' history, so a new window is computed in the browser.
- **Downloads**: CSV (values and z), PNG, SVG, text.

### Why 2016-19 (decided 14 December 2026)

The window covers the four full calendar years before the pandemic (2020-21) and the energy price shock (2022-23). It matches EconHeatmap's baseline, so the UK page reads the same way as the US original. It leaves out 2015, when the oil price fall held CPI inflation near zero: CPI averaged 0.0% in 2015 and touched −0.1% in April. With 2015 included, the CPI baseline mean falls from 1.9% to 1.5%. Four years give 48 monthly or 16 quarterly observations for each series' mean and standard deviation. The window does include the rise in inflation after sterling fell in 2016; CPI peaked at 3.1% in November 2017.

October 2026 CPI (3.6%) sits 2.0 standard deviations above the 2016-19 average (mean 1.9%, SD 0.86). Advanced options also offer 2015-19 and 2010-19, and the methods tab reports how the colours change under each.

### Rules that keep the colours honest

- **Transform before scoring.** A z-score on a trending level (an index, a £ amount, a count) means nothing. Every such row carries a growth or ratio transform: 12-month change, 3 months on 3 months, 4-quarter change, rolling 12-month borrowing as a share of rolling GDP, financial-year-to-date sums. The transform appears in the indicator table and in each row's tooltip.
- **Minimum standard deviation.** Bank Rate and quoted rates barely moved in 2016-19, so their raw z-scores would be extreme. Each such row has a stated SD floor (for example 0.25 percentage points), and Bank Rate is scored on its change on a year earlier.
- **Short histories.** A series needs at least 24 monthly or 8 quarterly observations inside 2016-19, counted after its transform.
  - A series that starts inside the window uses what it has and carries a flag naming its real window. The DMP's firm price expectations start in 2017, so that row reads "Short baseline: 2017-19" (36 months).
  - Private rents (PIPR) need no flag under 2016-19: their annual change starts in January 2016, so all 48 months are there.
  - A series with fewer observations than the minimum is printed but not coloured, with the note "No pre-2020 baseline". HMRC's monthly receipts by tax start in April 2017, so a rolling 12-month sum starts in March 2018 and has only 22 months in the window. Those rows stay uncoloured. The coloured receipts row uses ONS's public sector current receipts (JW2O, monthly from April 1997), as a rolling 12-month share of GDP.
- **Public finances.** Monthly borrowing is not seasonally adjusted, so the heat map scores a rolling 12-month sum as a share of rolling nominal GDP. The year-to-date view lives in the chart cards.

## 6. The four dials

| Dial | Series | Scale | Reference marks | Visible subtitle |
|---|---|---|---|---|
| Prices | CPI, 12-month rate (D7G7) | 0 to 10% | 2% target; 2016-19 band; OBR forecast for the quarter | "Consumer prices index, change on a year earlier" |
| Jobs | Unemployment rate, 16+ (MGSX) | 2 to 10% | 2016-19 band; OBR forecast | "Labour Force Survey, 3 months to [month]; no official target" |
| Pay | Real regular pay growth (A2FA) | −4 to +6% | Zero line; 2016-19 band | "Average weekly earnings, regular pay, deflated by CPIH (ONS's headline measure)" |
| Growth | Monthly GDP, 3 months on previous 3 months (ED3H) | −1.5 to +1.5% | Zero line; 2016-19 band; OBR forecast | "Gross value added, 3 months on the previous 3 months" |

Only CPI has an official target. The other three dials use the 2016-19 average and, where the OBR forecasts the measure, the October 2026 forecast as their references, and the How it works panel says so.

## 7. Households tab

### a. Benefit uprating

**Rule.** Each autumn the Department for Work and Pensions reviews benefit rates under the Social Security Administration Act 1992. By convention, most working-age and disability benefits then rise the following April by the CPI 12-month rate for September. Not every benefit follows CPI. In 2027-28 the Universal Credit standard allowance for a single claimant aged 25 or over rises from £424.90 to £443.21 a month (4.3%), while September 2026 CPI was 3.5% (DWP rates page, published 11 November 2026). The tracker reads each 2027-28 rate from policyengine-uk and labels any benefit that does not rise with CPI. Before build, check the legal basis for the standard allowance's larger rise against the legislation; I did not.

**States**: inputs pending, input known, announced, in force. April 2027 is "announced": September 2026 CPI of 3.5% was published in October 2026, a written ministerial statement set the rates on 28 October, and DWP published them on 11 November.

**Cards**:

- A KPI tile: September CPI and the uprating it sets.
- History: September CPI against the April uprating, 2012 to 2027.
- The example family's amounts for 2026-27 and 2027-28: UC standard allowance, child element, housing element, Child Benefit and net income, from a policyengine-uk household simulation. The proposed family is a couple with two children aged 5 and 8, one adult earning £20,000 a year, renting privately for £950 a month in Leeds (open question 6). A test checks the PolicyEngine amounts against DWP's page; DWP gives £695.71 a month for joint claimants with one or both aged 25 or over.

### b. Triple lock

**Rule.** The new and basic State Pension rise each April by the highest of:

- the CPI 12-month rate for September (D7G7);
- May–July earnings growth as published in ONS's October release: average weekly earnings, total pay, 3-month average on a year earlier (the July value of KAC3 as it stands in the October labour market release, published alongside September CPI);
- 2.5%.

**April 2027** ("announced"): earnings 3.9% (May to July 2026, as published in ONS's October 2026 labour market release), CPI 3.5%, floor 2.5%. The rise is 3.9%, and the full new State Pension goes from £241.30 to £250.70 a week (DWP, 11 November 2026).

**April 2028** ("inputs pending"): the earnings input (May to July 2027, as published in ONS's October 2027 labour market release) and the CPI input (September 2027) both arrive in October 2027. Until then the card shows the latest readings (earnings 3.6% for July to September 2026; CPI 3.6% for October 2026), labelled "latest readings, not the inputs", and a rate projected from them.

**Revisions.** The uprating uses CPI as first published and earnings as published in the October release, so the pipeline stores each input's first-published and second-published values. ONS keeps every past version of a time series (`.../timeseries/kac3/lms/previous/vN`). As an example, KAC3 for April to June 2026 was 4.1% when first published and is 4.2% now.

**Cards**: a KPI tile (the rise, old and new weekly rates, state badge); a grouped bar chart for each April from 2012 to 2027 (2.5%, September CPI, May to July earnings), with the input that set the rise outlined and labelled.

### c. Fiscal drag

- **Thresholds against earnings.** The personal allowance (£12,570) and higher-rate threshold (£50,270), read from policyengine-uk with their freeze end date, indexed against average earnings (2021-22 = 100). This adapts the template's frozen thresholds card.
- **Extra taxpayers.** Income taxpayers and higher-rate taxpayers in the current tax year under frozen thresholds, minus the number if the thresholds had risen with CPI since 2021-22 (open question 5). Computed with `pe.uk.managed_microsimulation()`.
- **Where it runs.** Modal, not GitHub Actions. A Microcosm microsimulation needs about 35 GB of memory per process (from the PolicyEngine/uk-triple-lock README); GitHub's standard runner has 16 GB. The certified UK dataset is private and is read inside Modal with the workspace secret `pe-uk-private-hf-read-token`, as the template's Modal workflow does. The job runs on demand, on a new OBR vintage or on a policyengine bundle bump, not daily: the result changes only when thresholds, the forecast or the model change.
- **Subtitle caveat**: "PolicyEngine estimates from survey data reweighted to official totals; HMRC's own taxpayer projections differ." The HMRC comparison table is UNVERIFIED.

### d. Version 2

A real household income nowcast by income decile, and poverty nowcasts for children, working-age adults and pensioners, using the latest CPI and earnings. The PolicyEngine macro tools are an option for the inputs.

## 8. Forecast vintages chart

**Source.** The OBR's historical official forecasts database, plus the latest EFO detailed forecast tables (economy). I could not fetch either from obr.uk: the site returns a Cloudflare challenge to scripts. I verified the content from a local copy, `~/uk-triple-lock/data/raw/Historical_official_forecasts_database_Spring_2026.xlsx`.

**Coverage** (131 sheets):

| Sheet | Variable | Period basis | Vintages |
|---|---|---|---|
| `UKGDP` | Real GDP growth, per cent | Calendar years 1982-2030 | November 1983 to March 2026. Rows before June 2010 are Treasury forecasts |
| `CPI` | CPI inflation, change on a year earlier | Calendar years | June 2010 to March 2026 |
| `Unemplrate` | ILO unemployment rate | Calendar years | June 2010 to March 2026 |
| `£PSNB` | Public sector net borrowing, £ billion | Fiscal years 1970-71 to 2030-31 | April 1970 to March 2026 |

- Each sheet has an "Outturn data" row, "as available at last forecast".
- Duplicate sheets named "... (2)" must be skipped.
- The database has growth only, no real GDP level, so the level version waits for v1.1.
- The October 2026 vintage comes from the October 2026 EFO economy tables; the template holds a copy I opened.
- Licence: OGL v3, stated in the EFO. I could not read the database's own page.
- **Status: content verified; download URL not machine-fetchable.** Someone downloads both files by hand at each fiscal event and commits them under `data_inputs/obr/` with a sha256. The template already handles OBR files this way.

**Which outturn.** I recommend comparing against the latest ONS outturn:

- GDP growth: IHYP.
- CPI: percentage change in the annual-average CPI index (D7BT).
- Unemployment: average of MGSX's four calendar-quarter values.
- Borrowing: financial-year sum of DZLS.

Subtitle: "Outturn is the latest ONS estimate. ONS revises GDP, so the figures each forecast was made against differed." A toggle on GDP growth ("Latest estimate", the default, or "As first published") compares the forecasts with the first published figures instead. They come from ONS's real-time database for GDP (ABMI), one column per publication: each year's four quarters over the four before, both from the first column that has the year's fourth quarter. ONS's past series versions start in December 2015, too late for the forecasts since 2010.

**Design** (in the template's chart card):

- Outturn: a solid dark line.
- Each vintage: a thin dashed muted line, starting at the year it was published.
- Latest vintage: solid teal.
- Vintage slider: highlights one forecast.
- Hover: the vintage date and its values.
- Range: Since 2010 (default, OBR only), Last 10, or All (labelled "includes Treasury forecasts before 2010").
- Table view: one row per vintage, one column per year.
- Downloads as on every card.

**Headline**, computed at build and stated factually. Example: "Across the 32 OBR forecasts since June 2010, the forecast for GDP growth in the following calendar year differed from the latest estimate by 1.2 percentage points on average, excluding 2020 and 2021." The figures in that sentence are placeholders. The copy never says a forecast "got it wrong".

**Placement**:

- Growth and spending: real GDP growth (the main use).
- Prices: CPI.
- Jobs: unemployment.
- Public finances, "Against the forecast" sub-tab: borrowing.

**Version**: v1, because the content is verified and the parser is simple. Hand vendoring is the one manual step.

## 9. Indicator table

Status key:

- **Verified**: I fetched the endpoint on 14 December 2026 and saw the identifier, its title and the latest observation.
- **Endpoint verified**: the file or page is reachable and I located the sheet; the exact cells are mapped at build.
- **Derived**: PolicyEngine computes it from verified series; it is not an official statistic.
- **UNVERIFIED**: no machine-readable endpoint confirmed.

ONS endpoints use `https://api.beta.ons.gov.uk/v1/data?uri=<path>`. That endpoint returned the same JSON as the website's `<path>/data`, which every ONS series below also returned. Bank of England endpoints use the Interactive Database CSV (`_iadb-fromshowcolumns.asp?csv.x=yes&...&SeriesCodes=<code>&CSVF=TN&UsingCodes=Y`). Licences: the Bank of England's legal page puts its data under the OGL, excluding some exchange-rate data. The OGL for OBR is stated in the EFO. Rows marked "not re-checked" carry the publisher's standard OGL v3 terms, which I did not re-read this session. The Decision Maker Panel says its aggregate data are "freely available" if cited; that is not the OGL.

ONS dates Labour Force Survey and vacancy series by the middle month of their rolling quarter: MGSX dated August 2026 covers July to September 2026, and AP2Y dated September covers August to October. Earnings 3-month averages are dated by their last month. The pipeline keeps ONS's own period label for each observation, shows that label on the page, and matches derived ratios such as vacancies per unemployed person on it.

Pin each series to its dataset as well as its ID. Several IDs have stale twins in other datasets that stopped updating: BCJD in LMS (2017), GD74 in MM22 (January 2025), JVZ7 and K646 in MM22 (2020), NRJS in QNA (2016), and IHXY in UKEA (2017).

### Prices

| Status | Measure | Group | Publisher | Dataset | Series ID | Freq | Typical lag | Transform for heat map | Latest seen (14 Dec 2026) | Licence | Endpoint |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Verified | CPI, 12-month rate | Headline | ONS | MM23 | `D7G7` | M | ~4-5 weeks | level (already a 12-month rate) | Oct 2026 = 3.6% | OGL v3 | `https://api.beta.ons.gov.uk/v1/data?uri=/economy/inflationandpriceindices/timeseries/d7g7/mm23` |
| Verified | CPI index (2015=100) | Headline (support) | ONS | MM23 | `D7BT` | M | ~4-5 weeks | index; used for annual-average CPI in the forecast vintages chart | Oct 2026 = 144.9 | OGL v3 | `https://api.beta.ons.gov.uk/v1/data?uri=/economy/inflationandpriceindices/timeseries/d7bt/mm23` |
| Verified | CPIH, 12-month rate | Headline | ONS | MM23 | `L55O` | M | ~4-5 weeks | level | Oct 2026 = 3.7% | OGL v3 | `https://api.beta.ons.gov.uk/v1/data?uri=/economy/inflationandpriceindices/timeseries/l55o/mm23` |
| Verified | RPI, 12-month rate | Headline | ONS | MM23 | `CZBH` | M | ~4-5 weeks | level | Oct 2026 = 4.2% | OGL v3 | `https://api.beta.ons.gov.uk/v1/data?uri=/economy/inflationandpriceindices/timeseries/czbh/mm23` |
| Verified | CPI excluding energy, food, alcohol and tobacco, 12-month rate | Underlying | ONS | MM23 | `DKO8` | M | ~4-5 weeks | level | Oct 2026 = 2.8% | OGL v3 | `https://api.beta.ons.gov.uk/v1/data?uri=/economy/inflationandpriceindices/timeseries/dko8/mm23` |
| Verified | CPI services, 12-month rate | Underlying | ONS | MM23 | `D7NN` | M | ~4-5 weeks | level | Oct 2026 = 3.7% | OGL v3 | `https://api.beta.ons.gov.uk/v1/data?uri=/economy/inflationandpriceindices/timeseries/d7nn/mm23` |
| Verified | CPI goods, 12-month rate | Underlying | ONS | MM23 | `D7NM` | M | ~4-5 weeks | level | Oct 2026 = 3.5% | OGL v3 | `https://api.beta.ons.gov.uk/v1/data?uri=/economy/inflationandpriceindices/timeseries/d7nm/mm23` |
| Verified | CPI food and non-alcoholic beverages, 12-month rate | Essentials | ONS | MM23 | `D7G8` | M | ~4-5 weeks | level | Oct 2026 = 0.9% | OGL v3 | `https://api.beta.ons.gov.uk/v1/data?uri=/economy/inflationandpriceindices/timeseries/d7g8/mm23` |
| Verified | CPI electricity, gas and other fuels, 12-month rate | Essentials | ONS | MM23 | `D7GT` | M | ~4-5 weeks | level | Oct 2026 = 7.8% | OGL v3 | `https://api.beta.ons.gov.uk/v1/data?uri=/economy/inflationandpriceindices/timeseries/d7gt/mm23` |
| **UNVERIFIED** | Ofgem price cap, typical dual-fuel annual bill | Essentials | Ofgem | Energy price cap default tariff levels | `-` | Q | announced ~5 weeks before each quarter | level (£/year); hand-maintained table data_inputs/ofgem_cap.csv | not read | Ofgem terms not checked | `manual: https://www.ofgem.gov.uk/energy-regulation/domestic-and-non-domestic/energy-pricing-rules/energy-price-cap/energy-price-cap-default-tariff-levels` |
| Verified | CPI fuels and lubricants, 12-month rate | Essentials | ONS | MM23 | `D7IO` | M | ~4-5 weeks | level | Oct 2026 = 33.2% | OGL v3 | `https://api.beta.ons.gov.uk/v1/data?uri=/economy/inflationandpriceindices/timeseries/d7io/mm23` |
| Verified | CPI actual rents for housing, 12-month rate | Essentials | ONS | MM23 | `D7GQ` | M | ~4-5 weeks | level | Oct 2026 = 4.3% | OGL v3 | `https://api.beta.ons.gov.uk/v1/data?uri=/economy/inflationandpriceindices/timeseries/d7gq/mm23` |
| Verified | PPI output, manufactured products excl. duty (index). Note: MM22 twins (JVZ7, K646) stopped in 2020: pin dataset PPI | Pipeline | ONS | PPI | `GB7S` | M | ~4-5 weeks | 12-month % change of index | Oct 2026 = 151.9 | OGL v3 | `https://api.beta.ons.gov.uk/v1/data?uri=/economy/inflationandpriceindices/timeseries/gb7s/ppi` |
| Verified | PPI input, manufacturing excl. CCL (index) | Pipeline | ONS | PPI | `GHIP` | M | ~4-5 weeks | 12-month % change of index | Oct 2026 = 173.5 | OGL v3 | `https://api.beta.ons.gov.uk/v1/data?uri=/economy/inflationandpriceindices/timeseries/ghip/ppi` |
| Verified | Import price index, total trade (index). Note: GD74/MM22 twin stopped Jan 2025 | Pipeline | ONS | PPI | `GD74` | M | ~4-5 weeks | 12-month % change of index | Oct 2026 = 157.4 | OGL v3 | `https://api.beta.ons.gov.uk/v1/data?uri=/economy/inflationandpriceindices/timeseries/gd74/ppi` |
| Endpoint verified | Public's median expected inflation, next 12 months | Expectations | Bank of England / Ipsos | Inflation Attitudes Survey, long-run summary | `sheet LONG-RUN, 'Median' rows` | Q | ~3-5 weeks | level | file opened; latest median rows read (e.g. 3.2-3.5) | OGL (BoE legal page) | `https://www.bankofengland.co.uk/-/media/boe/files/inflation-attitudes-survey/long-run.xlsx` |
| Verified | Firms' expected own-price growth, next year (3-month average). Note: Monthly data from 2017: short baseline flag '2017-19' (36 months) | Expectations | Decision Maker Panel (BoE) | Monthly DMP data | `sheet 'Price growth', expected 3-month average` | M | ~1 week | level | Nov 2026 = 3.758% | DMP: 'freely available ... cited appropriately'; not OGL | `https://decisionmakerpanel.co.uk/wp-content/uploads/{YYYY}/{MM}/monthly-dmp-data-{month}-{year}.xlsx (resolve from https://www.decisionmakerpanel.co.uk/data/)` |
| Endpoint verified | Household Costs Indices, 12-month rate by income decile, tenure and retired households | Who it hits | ONS | HCI for UK household groups (reference tables) | `Tables 1-11 (to map)` | Q | ~8 weeks | level | edition Jul-Sep 2026, released 27 Nov 2026; next 25 Feb 2027 | OGL v3 | `ONS dataset /economy/inflationandpriceindices/datasets/householdcostsindicesforukhouseholdgroupsreferencetables (current edition: julytoseptember2026)` |

### Jobs

| Status | Measure | Group | Publisher | Dataset | Series ID | Freq | Typical lag | Transform for heat map | Latest seen (14 Dec 2026) | Licence | Endpoint |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Verified | Employment rate, 16-64 | Employment | ONS | LMS | `LF24` | M (rolling quarter, ONS dates it by the middle month) | ~7 weeks | level | Jul-Sep 2026 (ONS date: 2026 AUG) = 75.4% | OGL v3 | `https://api.beta.ons.gov.uk/v1/data?uri=/employmentandlabourmarket/peopleinwork/employmentandemployeetypes/timeseries/lf24/lms` |
| Verified | Payrolled employees (HMRC PAYE RTI) | Employment | ONS / HMRC | RTI seasonally adjusted (rtisa) | `sheet '1. Payrolled employees (UK)'` | M | ~2-3 weeks (flash) | 12-month % change | Oct 2026 = 30,247,443 | OGL v3 | `ONS dataset .../earningsandworkinghours/datasets/realtimeinformationstatisticsreferencetableseasonallyadjusted/current (file rtisa{mon}{yyyy}.xlsx, resolve each run)` |
| Verified | Unemployment rate, 16+ | Unemployment | ONS | LMS | `MGSX` | M (rolling quarter, ONS dates it by the middle month) | ~7 weeks | level | Jul-Sep 2026 (ONS date: 2026 AUG) = 4.6% | OGL v3 | `https://api.beta.ons.gov.uk/v1/data?uri=/employmentandlabourmarket/peoplenotinwork/unemployment/timeseries/mgsx/lms` |
| Verified | Unemployed, 16+ (thousands) | Unemployment (support) | ONS | LMS | `MGSC` | M (rolling quarter, ONS dates it by the middle month) | ~7 weeks | level; denominator of V/U | Jul-Sep 2026 (ONS date: 2026 AUG) = 1,684k | OGL v3 | `https://api.beta.ons.gov.uk/v1/data?uri=/employmentandlabourmarket/peoplenotinwork/unemployment/timeseries/mgsc/lms` |
| Verified | Claimant count, UK, SA (thousands). Note: BCJD/LMS twin stopped Jan 2017: pin dataset UNEM; experimental since UC | Unemployment | ONS / DWP | UNEM | `BCJD` | M | ~2-3 weeks | 12-month % change | Oct 2026 = 1,713.7k | OGL v3 | `https://api.beta.ons.gov.uk/v1/data?uri=/employmentandlabourmarket/peoplenotinwork/outofworkbenefits/timeseries/bcjd/unem` |
| Verified | Unemployment rate, 16-24 | Unemployment | ONS | LMS | `MGWY` | M (rolling quarter, ONS dates it by the middle month) | ~7 weeks | level | Jul-Sep 2026 (ONS date: 2026 AUG) = 15.1% | OGL v3 | `https://api.beta.ons.gov.uk/v1/data?uri=/employmentandlabourmarket/peoplenotinwork/unemployment/timeseries/mgwy/lms` |
| Verified | Economic inactivity rate, 16-64 | Inactivity | ONS | LMS | `LF2S` | M (rolling quarter, ONS dates it by the middle month) | ~7 weeks | level | Jul-Sep 2026 (ONS date: 2026 AUG) = 20.8% | OGL v3 | `https://api.beta.ons.gov.uk/v1/data?uri=/employmentandlabourmarket/peoplenotinwork/economicinactivity/timeseries/lf2s/lms` |
| Verified | Inactive because long-term sick, 16-64 (thousands) | Inactivity | ONS | LMS | `LF69` | M (rolling quarter, ONS dates it by the middle month) | ~7 weeks | 12-month change (thousands) | Jul-Sep 2026 (ONS date: 2026 AUG) = 2,681k | OGL v3 | `https://api.beta.ons.gov.uk/v1/data?uri=/employmentandlabourmarket/peoplenotinwork/economicinactivity/timeseries/lf69/lms` |
| Verified | Vacancies (thousands) | Tightness | ONS | LMS | `AP2Y` | M (rolling quarter, ONS dates it by the middle month) | ~2-3 weeks | level | Aug-Oct 2026 = 690k (ONS date: 2026 SEP) | OGL v3 | `https://api.beta.ons.gov.uk/v1/data?uri=/employmentandlabourmarket/peopleinwork/employmentandemployeetypes/timeseries/ap2y/lms` |
| Derived | Vacancies per unemployed person | Tightness | PolicyEngine from ONS | LMS | `AP2Y / MGSC` | M | ~7 weeks | ratio of AP2Y to MGSC for the same 3-month window, matched on the ONS period label (AP2Y dated SEP = Aug-Oct; MGSC dated AUG = Jul-Sep) | derived | OGL v3 | `derived` |
| Verified | Redundancy rate (per 1,000 employees) | Tightness | ONS | LMS | `BEIR` | M (rolling quarter, ONS dates it by the middle month) | ~7 weeks | level | Jul-Sep 2026 (ONS date: 2026 AUG) = 4.0 | OGL v3 | `https://api.beta.ons.gov.uk/v1/data?uri=/employmentandlabourmarket/peoplenotinwork/redundancies/timeseries/beir/lms` |

### Pay and incomes

| Status | Measure | Group | Publisher | Dataset | Series ID | Freq | Typical lag | Transform for heat map | Latest seen (14 Dec 2026) | Licence | Endpoint |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Verified | AWE total pay, 3-month average on a year earlier. Note: Triple lock earnings input = July value (May-Jul); previous versions at .../kac3/lms/previous/vN | Earnings | ONS | LMS | `KAC3` | M (3-month average, dated by end month) | ~7 weeks | level | Jul-Sep 2026 = 3.6% (May-Jul 2026 = 3.9%) | OGL v3 | `https://api.beta.ons.gov.uk/v1/data?uri=/employmentandlabourmarket/peopleinwork/earningsandworkinghours/timeseries/kac3/lms` |
| Verified | AWE regular pay, 3-month average on a year earlier | Earnings | ONS | LMS | `KAI9` | M | ~7 weeks | level | Jul-Sep 2026 = 3.5% | OGL v3 | `https://api.beta.ons.gov.uk/v1/data?uri=/employmentandlabourmarket/peopleinwork/earningsandworkinghours/timeseries/kai9/lms` |
| Verified | AWE private sector regular pay growth | Earnings | ONS | LMS | `KAJ4` | M | ~7 weeks | level | Jul-Sep 2026 = 3.1% | OGL v3 | `https://api.beta.ons.gov.uk/v1/data?uri=/employmentandlabourmarket/peopleinwork/earningsandworkinghours/timeseries/kaj4/lms` |
| Verified | AWE public sector regular pay growth | Earnings | ONS | LMS | `KAJ7` | M | ~7 weeks | level | Jul-Sep 2026 = 5.4% | OGL v3 | `https://api.beta.ons.gov.uk/v1/data?uri=/employmentandlabourmarket/peopleinwork/earningsandworkinghours/timeseries/kaj7/lms` |
| Endpoint verified | Median monthly pay, payrolled employees (RTI) | Earnings | ONS / HMRC | RTI seasonally adjusted (rtisa) | `sheet '2. Median pay (UK)'` | M | ~2-3 weeks (flash) | 12-month % change | sheet located, not read | OGL v3 | `same file as payrolled employees` |
| Verified | Real regular pay growth (AWE deflated by CPIH). Note: ONS deflates by CPIH; CPI-deflated version in dataset X09 | Real pay | ONS | LMS | `A2FA` | M | ~7 weeks | level | Jul-Sep 2026 = 0.2% | OGL v3 | `https://api.beta.ons.gov.uk/v1/data?uri=/employmentandlabourmarket/peopleinwork/earningsandworkinghours/timeseries/a2fa/lms` |
| Verified | Real total pay growth (AWE deflated by CPIH) | Real pay | ONS | LMS | `A3WW` | M | ~7 weeks | level | Jul-Sep 2026 = 0.3% | OGL v3 | `https://api.beta.ons.gov.uk/v1/data?uri=/employmentandlabourmarket/peopleinwork/earningsandworkinghours/timeseries/a3ww/lms` |
| **UNVERIFIED** | National Living Wage as a share of median hourly pay | Minimum wage | DBT / Low Pay Commission; ONS ASHE | LPC 'Data tables for the National Minimum Wage in 2026' | `-` | A | annual | level | not read | OGL v3 | `https://www.gov.uk/api/content/government/publications/the-national-minimum-wage-in-2026 (attachment found; not opened)` |
| Verified | Real household disposable income per head. Note: IHXY/UKEA twin stopped 2017 | Household income | ONS | UKEA | `CRXX` | Q | ~13 weeks | 4-quarter % change | 2026 Q2 = £6,577 | OGL v3 | `https://api.beta.ons.gov.uk/v1/data?uri=/economy/grossdomesticproductgdp/timeseries/crxx/ukea` |
| Verified | Household saving ratio. Note: NRJS/QNA stopped 2016 | Household income | ONS | UKEA | `DGD8` | Q | ~13 weeks | level | 2026 Q2 = 8.8% | OGL v3 | `https://api.beta.ons.gov.uk/v1/data?uri=/economy/grossdomesticproductgdp/timeseries/dgd8/ukea` |

### Growth and spending

| Status | Measure | Group | Publisher | Dataset | Series ID | Freq | Typical lag | Transform for heat map | Latest seen (14 Dec 2026) | Licence | Endpoint |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Verified | Monthly GDP (GVA), 3 months on previous 3 months | Output | ONS | MGDP | `ED3H` | M | ~6 weeks | level | Aug-Oct 2026 = 0.6% | OGL v3 | `https://api.beta.ons.gov.uk/v1/data?uri=/economy/grossdomesticproductgdp/timeseries/ed3h/mgdp` |
| Verified | Monthly GDP (GVA) index | Output | ONS | MGDP | `ECY2` | M | ~6 weeks | 12-month % change | Oct 2026 = 103.3 | OGL v3 | `https://api.beta.ons.gov.uk/v1/data?uri=/economy/grossdomesticproductgdp/timeseries/ecy2/mgdp` |
| Verified | Services output index | Output | ONS | MGDP | `ECYC` | M | ~6 weeks | 3-month on 3-month % change | Oct 2026 = 103.7 | OGL v3 | `https://api.beta.ons.gov.uk/v1/data?uri=/economy/grossdomesticproductgdp/timeseries/ecyc/mgdp` |
| Verified | Production output index | Output | ONS | MGDP | `ECY4` | M | ~6 weeks | 3-month on 3-month % change | Oct 2026 = 101.7 | OGL v3 | `https://api.beta.ons.gov.uk/v1/data?uri=/economy/grossdomesticproductgdp/timeseries/ecy4/mgdp` |
| Verified | Construction output index | Output | ONS | MGDP | `ECY9` | M | ~6 weeks | 3-month on 3-month % change | Oct 2026 = 100.6 | OGL v3 | `https://api.beta.ons.gov.uk/v1/data?uri=/economy/grossdomesticproductgdp/timeseries/ecy9/mgdp` |
| Verified | Real GDP, quarter on quarter | Output | ONS | PN2 | `IHYQ` | Q | ~6 weeks (first estimate) | level | 2026 Q3 = 0.7% | OGL v3 | `https://api.beta.ons.gov.uk/v1/data?uri=/economy/grossdomesticproductgdp/timeseries/ihyq/pn2` |
| Verified | Real GDP, chained volume (£m) | Output (support) | ONS | PN2 | `ABMI` | Q | ~6 weeks | level; forecast vintages chart v1.1 | 2026 Q3 = £749,999m | OGL v3 | `https://api.beta.ons.gov.uk/v1/data?uri=/economy/grossdomesticproductgdp/timeseries/abmi/pn2` |
| Verified | Real GDP, calendar-year growth | Output (support) | ONS | PN2 | `IHYP` | A | ~6 weeks after Q4 | outturn line in the forecast vintages chart | 2025 = 1.2% | OGL v3 | `https://api.beta.ons.gov.uk/v1/data?uri=/economy/grossdomesticproductgdp/timeseries/ihyp/pn2` |
| Verified | Real GDP per head, quarter on quarter | Output | ONS | PN2 | `N3Y7` | Q | ~6 weeks | level | 2026 Q3 = 0.7% | OGL v3 | `https://api.beta.ons.gov.uk/v1/data?uri=/economy/grossdomesticproductgdp/timeseries/n3y7/pn2` |
| Verified | Retail sales volume, all retailers incl. fuel (index). Note: Great Britain, not UK | Spending | ONS | DRSI | `J5EK` | M | ~3 weeks | 3-month on 3-month % change | Oct 2026 = 103.6 | OGL v3 | `https://api.beta.ons.gov.uk/v1/data?uri=/businessindustryandtrade/retailindustry/timeseries/j5ek/drsi` |
| Verified | Household consumption, chained volume | Spending | ONS | PN2 | `ABJR` | Q | ~6 weeks | 4-quarter % change | 2026 Q3 = £439,036m | OGL v3 | `https://api.beta.ons.gov.uk/v1/data?uri=/economy/nationalaccounts/satelliteaccounts/timeseries/abjr/pn2` |
| Verified | Business investment, chained volume | Business | ONS | PN2 | `NPEL` | Q | ~6 weeks | 4-quarter % change | 2026 Q3 = £83,897m | OGL v3 | `https://api.beta.ons.gov.uk/v1/data?uri=/economy/grossdomesticproductgdp/timeseries/npel/pn2` |
| Endpoint verified | Company insolvencies, England and Wales (monthly) | Business | Insolvency Service | Company insolvencies, {Month} {Year} | `xlsx data tables (to map)` | M | ~2-3 weeks | 12-month % change of 3-month sum | Oct 2026 release found (17 Nov 2026); file not opened | OGL v3 (gov.uk default; not re-checked) | `https://www.gov.uk/api/content/government/statistics/company-insolvencies-{month}-{year} -> attachment 'Data Tables in Excel (xlsx)'` |
| Endpoint verified | Company incorporations, UK | Business | Companies House | Incorporated companies in the UK, {quarter} | `CSV attachment (to map)` | Q | ~4 weeks | 4-quarter % change | Jul-Sep 2026 release found (29 Oct 2026); CSV not opened | OGL v3 (gov.uk default; not re-checked) | `https://www.gov.uk/api/content/government/statistics/incorporated-companies-in-the-uk-{quarter-slug} -> CSV attachment` |

### Money and housing

| Status | Measure | Group | Publisher | Dataset | Series ID | Freq | Typical lag | Transform for heat map | Latest seen (14 Dec 2026) | Licence | Endpoint |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Endpoint verified | Private rents (PIPR), UK, annual % change. Note: Index starts Jan 2015; annual change from Jan 2016, so the full 2016-19 baseline (48 months) is available | Housing | ONS | Price Index of Private Rents, monthly price statistics | `Table 1, Area code K02000001, 'Annual change'` | M | ~2-6 weeks | level | file opened; UK rows from Jan 2015 | OGL v3 | `ONS dataset /economy/inflationandpriceindices/datasets/priceindexofprivaterentsukmonthlypricestatistics (edition 18november2026)` |
| Verified | Bank Rate | Rates | Bank of England | IADB | `IUDBEDR (daily); IUMABEDR (monthly average)` | D/M | same day | level; heat map uses change on a year earlier (pp) | 11 Dec 2026 = 4.00% | OGL (BoE legal page) | `https://www.bankofengland.co.uk/boeapps/database/_iadb-fromshowcolumns.asp?csv.x=yes&Datefrom=01/Jan/2010&Dateto=now&SeriesCodes=IUDBEDR,IUMABEDR&CSVF=TN&UsingCodes=Y&VPD=Y&VFD=N` |
| Verified | 2-year gilt yield (nominal spot, month end) | Rates | Bank of England | Yield curves, GLC nominal month-end | `sheet '4. spot curve', 2-year column` | M | ~1 week | level | 30 Nov 2026 = 4.68% | OGL (BoE legal page; yield curves not named) | `https://www.bankofengland.co.uk/-/media/boe/files/statistics/yield-curves/glcnominalmonthedata.zip (+ latest-yield-curve-data.zip for the current month)` |
| Verified | 10-year gilt yield (nominal par, month end) | Rates | Bank of England | IADB | `IUMMNPY` | M | ~1 day | level | Nov 2026 = 5.15% | OGL (BoE legal page) | `https://www.bankofengland.co.uk/boeapps/database/_iadb-fromshowcolumns.asp?csv.x=yes&Datefrom=01/Jan/2010&Dateto=now&SeriesCodes=IUMMNPY&CSVF=TN&UsingCodes=Y&VPD=Y&VFD=N` |
| Verified | Quoted 2-year fixed mortgage rate, 75% LTV | Mortgages | Bank of England | IADB | `IUMBV34` | M | ~1-2 weeks | level | Nov 2026 = 5.30% | OGL (BoE legal page) | `https://www.bankofengland.co.uk/boeapps/database/_iadb-fromshowcolumns.asp?csv.x=yes&Datefrom=01/Jan/2010&Dateto=now&SeriesCodes=IUMBV34&CSVF=TN&UsingCodes=Y&VPD=Y&VFD=N` |
| Verified | Quoted 5-year fixed mortgage rate, 75% LTV | Mortgages | Bank of England | IADB | `IUMBV42` | M | ~1-2 weeks | level | Nov 2026 = 5.17% | OGL (BoE legal page) | `https://www.bankofengland.co.uk/boeapps/database/_iadb-fromshowcolumns.asp?csv.x=yes&Datefrom=01/Jan/2010&Dateto=now&SeriesCodes=IUMBV42&CSVF=TN&UsingCodes=Y&VPD=Y&VFD=N` |
| Verified | Average interest rate, loans secured on dwellings. Note: Check at build whether this is the stock or new-business rate | Mortgages | Bank of England | IADB | `CFMHSDE` | M | ~4 weeks | level | Oct 2026 = 4.05% | OGL (BoE legal page) | `https://www.bankofengland.co.uk/boeapps/database/_iadb-fromshowcolumns.asp?csv.x=yes&Datefrom=01/Jan/2010&Dateto=now&SeriesCodes=CFMHSDE&CSVF=TN&UsingCodes=Y&VPD=Y&VFD=N` |
| Verified | Mortgage approvals for house purchase | Mortgages | Bank of England | IADB | `LPMVTVX` | M | ~4 weeks | level | Oct 2026 = 54,419 | OGL (BoE legal page) | `https://www.bankofengland.co.uk/boeapps/database/_iadb-fromshowcolumns.asp?csv.x=yes&Datefrom=01/Jan/2010&Dateto=now&SeriesCodes=LPMVTVX&CSVF=TN&UsingCodes=Y&VPD=Y&VFD=N` |
| Endpoint verified | Mortgage balances in arrears (share of loans) | Mortgages | Bank of England / FCA | MLAR long-run summary | `'Summary 1' arrears sub-table (to map)` | Q | ~10 weeks | level | file opened; arrears rows not read | OGL (BoE legal page) | `https://www.bankofengland.co.uk/-/media/boe/files/statistics/mortgage-lenders-and-administrators/mlar-longrun-summary.xlsx` |
| Verified | Net consumer credit lending (£m, SA) | Credit and saving | Bank of England | IADB | `LPMB4TC (12-month growth); LPMB3PS (flow); LPMBI2O (stock)` | M | ~4 weeks | Level of the Bank's 12-month growth rate | Oct 2026 = £1,917m; stock £262,587m; growth 9.8% | OGL (BoE legal page) | `https://www.bankofengland.co.uk/boeapps/database/_iadb-fromshowcolumns.asp?csv.x=yes&Datefrom=01/Jan/2010&Dateto=now&SeriesCodes=LPMB4TC,LPMB3PS,LPMBI2O&CSVF=TN&UsingCodes=Y&VPD=Y&VFD=N` |
| Verified | Quoted instant-access and 1-year fixed savings rates | Credit and saving | Bank of England | IADB | `IUMB6VJ; IUMWTFA` | M | ~1-2 weeks | level | Nov 2026 = 2.08% and 4.47% | OGL (BoE legal page) | `https://www.bankofengland.co.uk/boeapps/database/_iadb-fromshowcolumns.asp?csv.x=yes&Datefrom=01/Jan/2010&Dateto=now&SeriesCodes=IUMB6VJ,IUMWTFA&CSVF=TN&UsingCodes=Y&VPD=Y&VFD=N` |
| Verified | UK House Price Index, average price, UK | Housing | HM Land Registry / ONS | UK HPI | `region united-kingdom` | M | ~7-9 weeks | 12-month % change | Sep 2026 = £272,642 | OGL v3 (publisher standard; not re-checked) | `https://landregistry.data.gov.uk/data/ukhpi/region/united-kingdom/month/{YYYY-MM}.json (full file: https://publicdata.landregistry.gov.uk/market-trend-data/house-price-index-data/UK-HPI-full-file-{YYYY-MM}.csv)` |
| Derived | Average house price relative to annualised average earnings. Note: Not the ONS housing affordability statistic (annual, workplace-based); say so in the subtitle | Housing | PolicyEngine from HMLR and ONS | UK HPI; AWE KAB9 | `HPI / (KAB9 x 52)` | M | ~9 weeks | ratio | derived | OGL v3 | `derived` |
| Endpoint verified | Housing starts, England (quarterly, SA). Note: England only | Housing | MHCLG | Live Table 222 | `all tenures, starts (to map)` | Q | ~12 weeks | 4-quarter % change | attachment found (24 Sep 2026); file not opened | OGL v3 (gov.uk default; not re-checked) | `https://www.gov.uk/api/content/government/statistical-data-sets/live-tables-on-house-building -> 'Table 222' attachment (.ods)` |

### Public finances

| Status | Measure | Group | Publisher | Dataset | Series ID | Freq | Typical lag | Transform for heat map | Latest seen (14 Dec 2026) | Licence | Endpoint |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Verified | Nominal GDP, current prices, SA (£m) | Support | ONS | PN2 | `YBHA` | Q | ~6 weeks | denominator for rolling borrowing as % of GDP | 2026 Q3 = £798,239m | OGL v3 | `https://api.beta.ons.gov.uk/v1/data?uri=/economy/grossdomesticproductgdp/timeseries/ybha/pn2` |
| Verified | Public sector net borrowing ex banks (£m, monthly). Note: Positive = borrowing. J5II carries the opposite sign: schema check asserts DZLS = -J5II | Borrowing | ONS | PUSF | `DZLS` | M | ~3 weeks | financial-year-to-date sum; heat map: 12-month rolling sum as % of rolling nominal GDP | Oct 2026 = £17,036m | OGL v3 | `https://api.beta.ons.gov.uk/v1/data?uri=/economy/governmentpublicsectorandtaxes/publicsectorfinance/timeseries/dzls/pusf` |
| Verified | Public sector net debt ex banks and Bank of England, % GDP | Debt | ONS | PUSF | `CPOA` | M | ~3 weeks | level | Oct 2026 = 91.7% | OGL v3 | `https://api.beta.ons.gov.uk/v1/data?uri=/economy/governmentpublicsectorandtaxes/publicsectorfinance/timeseries/cpoa/pusf` |
| Verified | Public sector net debt ex banks, % GDP | Debt | ONS | PUSF | `HF6X` | M | ~3 weeks | level | Oct 2026 = 95.8% | OGL v3 | `https://api.beta.ons.gov.uk/v1/data?uri=/economy/governmentpublicsectorandtaxes/publicsectorfinance/timeseries/hf6x/pusf` |
| Verified | Public sector net financial liabilities, % GDP | Debt | ONS | PUSF | `CPOE` | M | ~3 weeks | level | Oct 2026 = 84.5% | OGL v3 | `https://api.beta.ons.gov.uk/v1/data?uri=/economy/governmentpublicsectorandtaxes/publicsectorfinance/timeseries/cpoe/pusf` |
| Verified | Central government net interest payable (£m, monthly) | Debt | ONS | PUSF | `NMFX` | M | ~3 weeks | financial-year-to-date sum vs same period last year | Oct 2026 = £11,150m | OGL v3 | `https://api.beta.ons.gov.uk/v1/data?uri=/economy/governmentpublicsectorandtaxes/publicsectorfinance/timeseries/nmfx/pusf` |
| Endpoint verified | HMRC receipts: income tax (PAYE + SA), NICs, VAT (£m, monthly, cash). Note: Monthly table starts April 2017 (checked in the Nov 2026 file): rolling 12-month sums start March 2018, only 22 months inside 2016-19, so these rows are printed but not coloured (No pre-2020 baseline). The coloured receipts row is JW2O | Receipts | HMRC | HMRC tax receipts and NICs for the UK (monthly bulletin) | `NS_Table.ods, sheet 'Receipts_Monthly' (columns to map)` | M | ~3 weeks | rolling 12-month sum by tax, % change on a year earlier (uncoloured: short history) | Oct 2026 row present; first row April 2017 | OGL v3 (gov.uk default; not re-checked) | `https://www.gov.uk/api/content/government/statistics/hmrc-tax-and-nics-receipts-for-the-uk -> attachment NS_Table.ods` |
| Verified | Public sector current receipts excl. public sector banks (£m, monthly, NSA). Note: Carries the heat-map colour for receipts; the HMRC rows by tax have too short a history for the 2016-19 baseline | Receipts | ONS | PUSF | `JW2O` | M | ~3 weeks | rolling 12-month sum as % of rolling nominal GDP | Oct 2026 = £103,155m (series from Apr 1997) | OGL v3 | `https://api.beta.ons.gov.uk/v1/data?uri=/economy/governmentpublicsectorandtaxes/publicsectorfinance/timeseries/jw2o/pusf` |
| Endpoint verified | OBR EFO detailed forecast tables: economy (latest vintage) | Against the forecast | OBR | EFO October 2026, detailed forecast tables: economy | `Tables 1.1-1.20` | 2 a year | at each fiscal event | forecast values by quarter / calendar year | Oct 2026 workbook opened (template copy) | OGL v3 (stated in the EFO) | `manual vendoring: obr.uk blocks automated fetches (Cloudflare 403); copy at data_inputs/obr/ with sha256 (the template already holds efo-october-2026-detailed-forecast-tables-economy.xlsx)` |
| **UNVERIFIED** | OBR EFO detailed forecast tables: aggregates (PSNB, PSND, receipts) | Against the forecast | OBR | EFO October 2026, detailed forecast tables: aggregates | `-` | 2 a year | at each fiscal event | fiscal-year forecast | not opened | OGL v3 (stated in the EFO) | `manual: https://obr.uk/download/october-2026-economic-and-fiscal-outlook-detailed-forecast-tables-aggregates/ (URL from the CRAN obr package; not fetched)` |
| **UNVERIFIED** | OBR in-year monthly profile for PSNB and receipts. Note: Fallback: compare PSNB year-to-date with the full-year OBR forecast scaled by last year's year-to-date share | Against the forecast | OBR | Monthly profiles (in-year fiscal) | `-` | 2 a year | - | cumulative monthly forecast | not read | OGL v3 (assumed from EFO) | `not found (obr.uk unreachable by script)` |

### Households

| Status | Measure | Group | Publisher | Dataset | Series ID | Freq | Typical lag | Transform for heat map | Latest seen (14 Dec 2026) | Licence | Endpoint |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Verified | DWP benefit and pension rates 2027 to 2028 | Uprating | DWP | Benefit and pension rates: 2027 to 2028 (11 Nov 2026) | `HTML attachment` | A | Nov each year | check values against policyengine-uk | new State Pension £241.30 -> £250.70 a week | OGL v3 (gov.uk) | `https://www.gov.uk/government/publications/benefit-and-pension-rates-2027-to-2028/proposed-benefit-and-pension-rates-2027-to-2028` |

### Cross-cutting

| Status | Measure | Group | Publisher | Dataset | Series ID | Freq | Typical lag | Transform for heat map | Latest seen (14 Dec 2026) | Licence | Endpoint |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Endpoint verified | OBR historical official forecasts database | Forecast vintages | OBR | Historical official forecasts database (Spring 2026 copy) | `sheets UKGDP, CPI, Unemplrate, £PSNB (skip '(2)' duplicates)` | updated after each fiscal event | - | vintage x year matrix | vintages to March 2026; outturn row 'as available at last forecast' | OGL v3 (stated in the EFO; HFD page not readable) | `manual vendoring: https://obr.uk/download/historical-official-forecasts-database/ (Cloudflare 403 to scripts); content verified from local copy ~/uk-triple-lock/data/raw/Historical_official_forecasts_database_Spring_2026.xlsx` |
| Verified | ONS release calendar (upcoming) | Context | ONS | Release calendar API | `-` | D | - | list | CPI 16 Dec 2026; LMS 15 Dec 2026; QNA and PSF 22 Dec 2026 | OGL v3 | `https://api.beta.ons.gov.uk/v1/search/releases?release-type=type-upcoming&fromDate={today}&toDate={+45d}&limit=200` |

Counts: 81 series. Verified 64, endpoint verified 11, derived 2, UNVERIFIED 4.

## 10. Data pipeline

### Pattern

The pattern is precomputed: a scheduled Python pipeline writes typed JSON, the repo commits that JSON, and static pages read it. Every v1 figure is either published data, refreshed on release days, or a PolicyEngine calculation whose inputs change at most once a month. No reader input needs a live calculation, so v1 has no backend. This pattern also makes every figure reproducible from the repo, and the git history of `public/data/` records what the page showed on each day.

### Jobs

| Job | Runs on | When | Writes |
|---|---|---|---|
| `refresh-data` (fetch, build, households, every check, then a commit to `main`) | GitHub Actions | Every day at 07:20 UK time. On weekdays also at 07:05, 07:30, 09:00 and 12:00 (after ONS's 07:00 releases) and 09:35, 10:00 and 13:00 (after 09:30 and 12:00 releases), but only when a release due by then is not yet in the dashboard. Plus manual runs. GitHub cron runs in UTC, so each slot has a GMT and a BST entry | `public/data/series/*.json`, `dials.json`, `heatmap/<tab>.json`, `vintages/*.json`, `calendar.json`, `manifest.json`, `all-data.xlsx`, `all-data.csv.zip` |
| `households` | GitHub Actions, inside `refresh-data` | Every refresh run (the output changes only when a CPI (D7G7) or earnings (KAC3) observation, the date or the policyengine bundle changes) | `households.json` |
| `fiscal-drag` | Modal batch function (8 CPU, 64 GB, scales to zero; nothing calls it from the page) | Manual, on a new OBR vintage in `data_inputs/obr/`, or on a policyengine bundle bump | `fiscal_drag.json` |

### Automatic updates: checked in the job, committed straight to `main` (decided 17 December 2026)

The dashboard updates itself every day and after each release it tracks. There is no pull request and no GitHub App: the `refresh-data` workflow runs every check itself and pushes the data to `main` with the default `GITHUB_TOKEN` (`contents: write`). Vercel's Git integration deploys each push. This replaces the PR and auto-merge flow decided on 14 December.

1. **When it runs.** Every day at 07:20 UK time. On weekdays also shortly after each release time: 07:05, 07:30, 09:00 and 12:00 for ONS's 07:00 releases, and 09:35, 10:00 and 13:00 for the 09:30 and 12:00 releases from the Bank of England and gov.uk. Cron cannot read the calendar, so a first, cheap gate step (`country_diagnostic_data.due`, standard library only) lets a release-slot run continue only if `calendar.json` lists a release today, at or before now, that the dashboard does not yet hold. The daily slot runs once a day, at its first firing after 07:00 UK. Manual runs always continue.
2. **What it does.** Fetch and build, then the households job, then every check in the same job:

   | Check | Fails when |
   |---|---|
   | `data-only` | The run changed anything outside `public/data/` |
   | `schema` | Any file in `public/data/` does not validate against `schemas/` |
   | `sanity-bounds` | A value breaks its hard bound; or a soft flag fires (\|z\| above 6, a month-on-month jump above 5 baseline SDs, a revision above the thresholds, a consistency or sign check) and is not acknowledged |
   | `stale-data` | A series moves backwards (its `data_through` is earlier than on `main`), or a stale source lacks its "Not updated since" flag. Also: a release more than 24 hours old that the dashboard does not hold (see 5) |
   | ruff, pytest | `ruff check`, `ruff format --check` or pytest fails |
   | ESLint, vitest, tsc, `next build` | `bun run lint`, `bun run test`, `tsc --noEmit` or `bun run build` fails |

3. **On success** it commits to `main` if committed files changed, with a message naming what moved, for example "Data refresh: CPI October → November 2026". `manifest.checked` moves on every successful run, but a run whose only change is that stamp (and release statuses) commits only if it is the first of the day: at most one quiet "Data check" commit a day.
4. **On failure** nothing is pushed. The run opens or updates one issue, "Data refresh blocked", lists the failing checks and assigns Vahid; GitHub emails him. A later passing run closes it.
5. **A release that does not arrive.** A release still missing from the dashboard 24 hours after its time fails `stale-data` in the refresh job (`--strict`; on PRs it is a warning, so CI does not go red with the clock) but blocks nothing, so one late publisher cannot hold back the rest. The run opens or updates the issue "Data not updated after release", naming the release, and closes it once every release is in. Bank Rate decisions are exempt: Bank Rate is a monthly series, so a decision shows only when its month is published. A stale source still opens or updates the "Stale data sources" issue.
6. **Safety.** One run at a time (concurrency group `data-refresh`), a 60-minute timeout, and no force-push. If `main` moved during the run, the job takes the new commits only if they touch `public/data/` alone, rebases and retries the push once. Otherwise it stops without pushing, and the next run starts from the new `main`.

Pushes made with `GITHUB_TOKEN` do not start other workflows, so `ci.yml` does not run on these commits; the refresh job has already run the same checks. `ci.yml` still runs on every code PR and push.

**Repository setting: a separate step that needs Vahid's go-ahead.** If `main` has branch protection or a ruleset that requires pull requests or status checks, it must let GitHub Actions (the `github-actions[bot]` identity) push to `main`, or the push is rejected. The plan does not change any GitHub setting.

Python is 3.13 with uv. The package `country_diagnostic_data` depends on `policyengine[uk]`, pinned through `uv.lock`, as in the template.

### Fetching rules

- **ONS.** Try `api.beta.ons.gov.uk/v1/data?uri=` first, then the website's `/data` JSON, then the website's CSV generator. Send at most one request a second, with exponential backoff on 429 and 5xx responses; ONS returned HTTP 429 while I was checking sources.
- **Pin the dataset.** The fetcher refuses a series whose `description.datasetId` differs from the configuration. This guards against the stale twins listed in section 9.
- **Month-stamped files** (RTI, PIPR, HCI, HMRC, insolvencies, incorporations, house building). Resolve the current filename on every run from the ONS dataset's `/current/data` JSON (`downloads[].file`) or the gov.uk content API (`details.attachments[]`). Never hard-code a filename.
- **Bank of England.** One Interactive Database call carries all its codes. Yield curve files come as ZIPs.
- **OBR.** Hand-downloaded at each fiscal event into `data_inputs/obr/`, with sha256 hashes recorded in `data_inputs/obr/MANIFEST.json`.
- **First-published values.** For the triple lock and uprating inputs, read ONS's `versions` list and `/previous/vN` endpoints.
- **Untested from GitHub's runners.** I checked every endpoint from this Mac, none from a GitHub Actions runner. Build step 2 is a smoke-fetch workflow for this reason.

### JSON schemas

The schemas live in `schemas/*.schema.json` (JSON Schema 2020-12). Python checks them with `jsonschema` and vitest checks them again.

**Series** (`public/data/series/<id>.json`):

```json
{
  "id": "cpi", "country": "uk",
  "label": "CPI, 12-month rate", "short_label": "CPI",
  "unit": "percent", "decimals": 1, "frequency": "M",
  "source": { "publisher": "ONS", "dataset": "MM23", "series_id": "D7G7",
              "url": "https://api.beta.ons.gov.uk/v1/data?uri=/economy/inflationandpriceindices/timeseries/d7g7/mm23",
              "licence": "OGL-UK-3.0" },
  "release": { "last_release": "2026-11-18", "next_release": "2026-12-16" },
  "transform": "level",
  "observations": [ { "period": "2026-10", "value": 3.6, "first_published": 3.6 } ],
  "data_through": "2026-10",
  "fetched_at": "2026-12-14T07:21:05Z",
  "content_hash": "sha256:..."
}
```

Periods are `YYYY-MM`, `YYYY-Qn`, `YYYY` or `YYYY-YY` (fiscal years). Each observation also keeps the publisher's period label (for example `"label": "2026 JUL-SEP"` for MGSX dated August 2026), and each series states its `period_convention` (point, end month of a 3-month average, middle month of a rolling quarter, quarter, calendar year or fiscal year). Observations are sorted and unique. `first_published` is required for the series the triple lock and uprating trackers use. The JSON carries no country-specific fields, so a US or Canada version reuses the schema.

**Heat map** (`public/data/heatmap/<tab>.json`):

```json
{
  "tab": "prices",
  "baseline": { "start": "2016-01", "end": "2019-12" },
  "columns": ["2025-11", "...", "2026-10"],
  "groups": [ { "id": "headline", "label": "Headline", "rows": [ {
      "series": "cpi", "label": "CPI, 12-month rate", "unit": "percent", "transform": "level",
      "latest":   { "period": "2026-10", "value": 3.6, "z": 2.0 },
      "baseline": { "mean": 1.91, "sd": 0.86, "n": 48, "short": false, "sd_floor": null },
      "cells":    [ { "period": "2025-11", "value": 3.2, "z": 1.5 } ],
      "flags":    []
  } ] } ]
}
```

The CPI figures in the heat-map example are real: October 2026 CPI against its 2016-19 mean and sample SD. The November 2025 cell value is illustrative. The pipeline computes every published number.

**Dials, forecast vintages and manifest.** `plan.yaml` (`schemas:`) lists their fields. The manifest carries `updated`, `checked`, `data_through` by tab, the policyengine and policyengine-uk versions, and each source's last release, next release and status.

### How "Updated" and "Data through" are set

- **Updated**: the time of the last pipeline run that changed any committed data file. The band shows "Updated 16 Dec 2026". The methods tab also shows "Checked": the last successful run, changed or not (committed at most once a day when nothing else changed).
- **Latest release and next release**: `manifest.latest_release` is the most recent release the dashboard now holds, and `manifest.next_release` the next one due, both from `calendar.json` `releases[]`.
- **Data through (series)**: the last period with a published value.
- **Data through (card)**: the latest period across the card's series. If the series differ, the card names the earliest too: "Data through October 2026; labour market August to October 2026".
- **Data through (band)**: the most common value among each tab's heat-map rows, shown per tab.

### Validation checks

| Check | Rule | On failure |
|---|---|---|
| Schema | Every output validates against its schema | Run fails |
| Hard bounds | Per series, e.g. CPI 12-month rate between −5 and 30 | Run fails |
| Soft bounds | \|z\| above 6, or a month-on-month jump above 5 baseline SDs | `sanity-bounds` fails: the refresh does not push and opens or updates the "Data refresh blocked" issue |
| Revisions | A change above 0.3 points (rates) or 1% (levels) to an observation more than 3 months old | Listed in the run summary; `sanity-bounds` fails |
| Staleness | No new observation 2 working days after the expected release (ONS `nextRelease` or the release calendar), or a last period older than 100 days (monthly) or 200 days (quarterly) | The card shows "Not updated since <date>"; the run opens or updates one GitHub issue |
| Sign | DZLS = −J5II for every month | `sanity-bounds` fails |
| Consistency | D7G7 matches the 12-month change in D7BT within 0.1 points; KAC3 matches the 3-month average growth computed from KAB9 within the published rounding (0.05 for KAC3 plus £1.50 on each 3-month KAB9 sum, about 0.19 points) | `sanity-bounds` fails |
| Triple lock | The computed April 2027 State Pension equals DWP's £250.70 | Test fails |
| Dataset pin | `description.datasetId` matches the configuration | Run fails for that series |
| OBR files | A file in `data_inputs/obr/` matches its recorded sha256 | Test fails |

## 11. Design and neutrality

- **Colour marks distance from the 2016-19 average, not good or bad.** No red, green or amber appears on the heat map, and none of the template's gain or loss tokens (`--c-gain`, `--c-loss`, the map and ramp colours) is used on this dashboard.

### Heat-map colours (decided 14 December 2026)

Teal marks values below the 2016-19 average and grey-purple marks values above it. Each cell's step comes from its z-score: under 0.5 SD either side is "near"; 0.5 to 1.5 SD is step 1; 1.5 to 2.5 SD is step 2; 2.5 SD or more is step 3.

| Token (new, in `globals.css` `:root` and the `chartTheme.js` mirror) | Hex | Source | CIELAB L* | Cell text | Text contrast |
|---|---|---|---|---|---|
| `--c-dev-below-3` | #285E61 | ui-kit `--color-teal-700` (also the template's `--c-highlight`) | 36.6 | white | 7.3:1 |
| `--c-dev-below-2` | #319795 | ui-kit `--color-teal-500` (`--chart-1`, `--pe-teal-500`) | 57.0 | `--pe-gray-900` #111827 | 5.1:1 |
| `--c-dev-below-1` | #81E6D9 | ui-kit `--color-teal-200` | 85.1 | #111827 | 12.0:1 |
| `--c-dev-near` | #F3F4F6 | template `--pe-gray-100` (`--c-muted-fill`) | 96.2 | #111827 | 16.1:1 |
| `--c-dev-above-1` | #D4D1F3 | new | 85.0 | #111827 | 12.0:1 |
| `--c-dev-above-2` | #8784B2 | new | 56.9 | #111827 | 5.1:1 |
| `--c-dev-above-3` | #545279 | new | 36.6 | white | 7.3:1 |

- **Why the grey-purple steps are new.** Neither ui-kit nor the template has a purple token. I built the three steps in CIELAB with hue 295° and low chroma (18 to 26), so they read as grey-purple. Each one matches the lightness of the teal step at the same distance, so 2 SD above looks exactly as strong as 2 SD below. The teal steps reuse ui-kit's brand teal (`--color-teal-*`). The template's own `--pe-teal-200` is a different colour (#99F6E4) and is not used here.
- **Text.** Cells at step 3 use white text; all others use `--pe-gray-900`. Every pair clears WCAG AA's 4.5:1, and a vitest test checks it. `--pe-gray-800` (#1F2937) gives only 4.2:1 on the step-2 cells, so it is not used for cell text.
- **Cells with no value.** They are white with a dash, not the near-average grey. The template's `--c-no-data` (#F1F5F9) is almost the same as `--c-dev-near` (CIEDE2000 1.5), so it is not used here.
- **Colour-vision check.** I simulated each colour (Machado et al. 2009, full severity) and measured CIEDE2000 differences:

  | Vision | Next steps along the scale | Same step below vs above |
  |---|---|---|
  | Typical | 14.6 to 23.6 | 24.6 to 29.1 |
  | Protanopia | 5.9 (near vs teal step 1) to 21.5 | 11.2 to 14.6 |
  | Deuteranopia | 9.1 to 22.1 | 7.1 to 7.8 |
  | Tritanopia | 7.6 (near vs grey-purple step 1) to 24.4 | 16.0 to 22.2 |

  Steps along the scale stay apart for every type, because lightness changes with every step. The weak spot is direction for deuteranopes: teal and grey-purple at the same step differ by about 7.5, which is visible side by side but not at a glance. Three cues therefore carry direction without colour:
  - every cell prints its value, and the "2016-19 average" column sits beside it;
  - the tooltip and the cell's `aria-label` give the signed distance ("2.0 SD above the 2016-19 average");
  - Advanced options has a "Show distance in SD" switch that prints "+2.0" or "−1.1" in each cell in place of the value.
- **Legend.** A single row of the seven swatches reads, left to right: "3 SD or more below", "2 SD below", "1 SD below", "Within 0.5 SD", "1 SD above", "2 SD above", "3 SD or more above". Under it, "Below the 2016-19 average" sits at the teal end and "Above the 2016-19 average" at the grey-purple end. The sentence under the legend reads: "Shading shows how far each value sits from its 2016-19 average, in standard deviations. Teal is below the average and grey-purple above it. Neither colour means good or bad." The same sentence is the hidden legend for screen readers.
- **Where the colours live.** The seven roles go in the `globals.css` `:root` block and its `chartTheme.js` mirror (`DEVIATION_RAMP`), so the template's colour guard keeps working. The teal steps also mean "below average" nowhere else on the page, because the gain/loss tokens are dropped.
- **Dials use a neutral needle.** Nothing on a dial turns a colour because a value is high or low.
- **Chart types.** No dumbbells or other types whose marks overlap when a change is tiny; the template's OBR dumbbell is dropped for that reason.
- **Copy** follows PolicyEngine's writing guide:
  - sentence case, active voice, numbers instead of adjectives;
  - one computed headline sentence above every chart, with the main caveat in a visible subtitle;
  - moves below a per-series threshold (for example 0.15 points for rates) read "little changed", never "rises from 3.51% to 3.52%";
  - no "the economy is overheating" and no "the OBR got it wrong".
- **Review.** The neutrality-reviewer agent reviews all copy before launch.
- **Layout.** The template's breakpoints apply. Dials go from four in a row, to two by two, to one column. On a phone the heat map keeps the Measure and Latest columns fixed and scrolls the 12 months sideways.

## 12. Accessibility

- **Heat map**: `role="grid"`; arrow keys, Home and End move a roving focus. Each cell has an `aria-label` such as "CPI, 12-month rate, October 2026: 3.6 per cent, 2.0 standard deviations above the 2016-19 average". A visually hidden paragraph explains the legend. Every cell prints its value, so no reader needs the colour.
- **Dials**: `role="img"` with a text equivalent. The value and every reference mark also appear as text.
- **Charts**: every chart has a table view and a text download.
- **Kept from the template**: the keyboard focus ring, reduced-motion handling and the show/hide-lines keyboard behaviour.
- **Contrast**: a test checks every deviation step against its text colour.

## 13. Testing

**Pipeline (pytest)**:

- each parser against recorded fixtures (ONS JSON, Bank of England CSV, Land Registry JSON, gov.uk content API, the xlsx and ods sources, the OBR database);
- transforms;
- baseline mean, SD, short-history rule, SD floor and clamp;
- staleness with a frozen clock;
- the triple lock, with the April 2027 inputs (3.9, 3.5, 2.5) giving 3.9% and £241.30 to £250.70;
- the example family against DWP's 2027-28 rates;
- the forecast vintages parser (skips "(2)" sheets, counts vintages, reads the outturn row);
- dataset pinning.

**Frontend (vitest, from the template)**:

- every tab renders from fixture data;
- heat map keyboard navigation, labels, sort, and Reset to baseline;
- a dial value outside its scale;
- the "little changed" threshold;
- every card offers CSV, PNG, SVG and text;
- the colour guard and contrast tests;
- "Updated" and "Data through" appear on the band and every card.

**Build**: `bun run build` passes; the template's built-site smoke script, adapted to `/uk/economy`; the `audit-multizone` skill against the built zone.

**Review agents before launch**: the dashboard design and architecture validators, and the neutrality reviewer.

## 14. Deployment and embedding

- **Hosting.** Vercel, scope `policy-engine`, served under policyengine.org as a path-mounted multizone. `basePath` is `/uk/economy`. The page renders as static HTML on the server, so it needs no `assetPrefix`.
- **Host rewrite.** In `policyengine-app-v2/website/next.config.ts`, under `beforeFiles`: `/uk/economy` and `/uk/economy/:path*` point at the zone's production `*.vercel.app` URL. Read that URL after the first deploy; Vercel assigns the suffix.
- **Listing.** Register in `apps.json` with slug `economy`, tags `uk`, `economy`, `data`. Whether it appears in the Research listing is open question 9.
- **Canonical URL**: `https://policyengine.org/uk/economy`.
- **Cache headers.** `manifest.json` is served with `no-cache`; the other data files get a short max-age.
- **No backend.** Drop the template's Cloud Run deployment (Dockerfile, Cloud Build files, deploy-api workflow). The fiscal drag Modal job is the only compute outside GitHub and Vercel.
- **Future countries.** Either one deployment per country (`/us/economy`, `/ca/economy`, chosen by a `COUNTRY` setting at build), or one root-served zone with `assetPrefix` serving all three. Decide when the US version starts.
- **Approval.** Deploying, the host-rewrite PR and the `apps.json` change all need Vahid's go-ahead.

## 15. Decisions (14 December 2026)

Vahid settled four questions on 14 December 2026, two more (items 5 and 6) later the same day, and item 7 on 17 December 2026.

1. **Name and address.** The dashboard is called "UK economy tracker" and lives at `policyengine.org/uk/economy`, with `basePath` `/uk/economy`. The repo stays `PolicyEngine/country-diagnostic`.
2. **Heat-map baseline: 2016-19.** This matches EconHeatmap and leaves out 2015's near-zero inflation. Series that start inside the window are flagged with their real window; series without 24 monthly or 8 quarterly observations in it stay uncoloured (section 5).
3. **Heat-map colours: teal below the 2016-19 average, grey-purple above.** The scale uses no amber, red or green, so no cell reads as a gain or a loss. The steps, contrast and colour-blind checks are in section 11.
4. **Data-refresh PRs merge automatically when every required check passes.** A failed check notifies instead of merging (section 10). Turning on auto-merge and the branch rules in the GitHub repo settings is a separate step that needs Vahid's go-ahead. *Replaced by decision 7.*
5. **Heat-map colours: faded blue below the 2016-19 average, faded red above.** Cells near the average are near-white. The legend keeps "Neither colour means good or bad". This replaces the teal and grey-purple scale in decision 3, and in sections 5 and 11 and plan.yaml `design.deviation_palette` wherever those still describe it. The frontend sets the new tokens.
6. **GDP forecast vintages show the level of real GDP by default.** Each forecast's path is implied from its growth rates. The growth view stays available. The data is in `public/data/vintages/gdp_level.json`, built from ONS ABMI, with growth still in `gdp.json`. The method is in that file's `method_note` and in item 19 under "Changes during build".
7. **Updates commit straight to `main` after in-job checks; no PR (17 December 2026).** The refresh job runs every check itself and pushes with `GITHUB_TOKEN`; there is no data-refresh PR, no auto-merge and no GitHub App. It runs every day and shortly after each tracked release, and it opens an issue when a check fails or a release is not in the dashboard 24 hours on (section 10). This replaces decision 4.

### Changes during build

The data layer departs from the plan in these ways. The coordinator accepted each one on 14 December 2026.

1. **The \|z\| above 6 flag.** A value beyond 6 blocks the refresh only if none of the previous 12 values was also beyond 6. Some extremes persist and are real: 10-year gilt yields, receipts and debt interest have stayed far from their 2016-19 norm for months. Under the original rule they would block every refresh. The other soft flags are unchanged (section 10).
2. **Debt interest.** The heat-map row is the 12-month total as a share of GDP, not the financial-year-to-date figure. A year-to-date total restarts every April, so its distance from the baseline would follow the calendar rather than the economy. The year-to-date total is still published as its own series (`debt_interest_fytd`).
3. **Hard bounds from 2010.** The hard bounds apply only to periods from 2010 onward. Some genuine older history breaks them (nominal GDP in 2002 is one example), and refreshes never revise those periods.
4. **No DMP in the all-data downloads.** The Decision Maker Panel series are left out of the Excel and CSV downloads until their licence is confirmed. The page still shows them.
5. **The Python package lives in `pipeline/`.** The plan put it in `src/country_diagnostic_data/`. It moved to `pipeline/country_diagnostic_data/` so that it does not share `src/` with the Next.js app.
6. **Triple lock earnings come from the October release.** The earnings input is the May to July figure as published in October, which is the "second-published" figure. DWP uses this figure, not the first print from September. With it, the rule reproduces DWP's rise in all 11 years that can be checked. For 2012 to 2016 the first figures cannot be recovered, so those years are not compared.
7. **The stale-data check on code PRs.** A source that is stale today while its file still says "ok" fails the `stale-data` check only when the branch changes `public/data`, as a data-refresh PR does. On a code PR it is a warning, so a late source never blocks code changes. A series whose `data_through` moves backwards always fails.
8. **The shape of `fiscal_drag.json`.** The file matches the page's reader (`readFiscalDrag` in `src/utils/dataContract.js`):
   - `thresholds[]` holds `{year, personal_allowance, higher_rate, earnings_index}`. Each value is indexed to 2021-22 = 100, and earnings are the financial-year average of AWE total pay (KAB9). The £ values sit alongside.
   - `extra{}` holds `{taxpayers, higher_rate_taxpayers}` for the current tax year.
   - The counterfactual raises the personal allowance and the basic-rate band by each previous September's CPI, rounded up to £10 (Income Tax Act 2007 s.57) and £100 (s.21). Scottish bands stay as legislated.
   - Higher-rate taxpayers are those whose top band is higher or additional.
   - The job is still undeployed. Until it runs, the file is the pending placeholder.
9. **The example family's housing cap.** The cap shown is Universal Credit's own Local Housing Allowance (PolicyEngine's `uc_LHA_cap`). For Leeds, 2 bedrooms, it is £775.00 a month, which is £9,300 a year. The cap first shown, £9,274.72, was Housing Benefit's weekly rate (£178.36 × 52), which UC does not use. The housing element was right; the comparison was wrong.
10. **Coverage.** Of the 81 sources, 72 become series and 5 feed in as inputs: the OBR EFO economy and aggregates tables, the OBR historical forecasts database, DWP rates and the release calendar. The other 4 are left out:
    - `ofgem_cap`, `nlw_bite` and `obr_monthly_profile`, because no verified source was found;
    - `incorporations`, because each file holds only six months.

    House prices by group go to their own file, `hci_groups.json`, rather than a `breakdown` field on the series file. The OBR comparison has no earnings row: the EFO's average earnings growth column does not match ONS outturn (KAC3), so the two are not like for like.

11. **A separate outturn note for each forecast vintages file.** Section 6's subtitle was written for GDP. Each file now explains its own outturn:
    - GDP (IHYP): revised.
    - CPI (annual average of D7BT): not revised. The 11 September first prints the pipeline holds all match today's figures.
    - Unemployment (MGSX, LFS): calendar-quarter averages of the rolling three-month series. Past values are revised when the LFS is reweighted.
    - PSNB (DZLS): summed over each financial year from the latest release. Revised for several years.
12. **More household data for the page, so it no longer parses text.** `benefit_uprating.uprating_by_year[]` gives the rise actually applied each April next to the September CPI that drove it:
    - Rows run from April 2012 to April 2027 and cover the UC standard allowance (single, 25 or over), the UC child element, and the basic and new State Pensions.
    - The temporary £20 a week UC uplift is taken out.
    - Each row names its source and, where it applies, the legislation.

    `example_family.lha` gains numeric monthly rent, cap and uncovered rent, plus the LHA freeze caveat as data (text, title, URL).
13. **The release calendar.** An offline rebuild used to write the calendar with no ONS dates and still report `ons_status: "ok"`. Now:
    - Offline runs read the cached ONS response.
    - A failed or empty fetch says so in `ons_status` and keeps the previous calendar's ONS dates that are still ahead.
    - `sanity-bounds` fails if CPI, the labour market, GDP or public finances has no upcoming ONS release.
    - `calendar.json` also lists the hand-entered publishers in `hand_entered[]`, with an explicit "no date announced" note for the OBR.
14. **CI check names.** The frontend CI job is now named `build`, so the required check exists. `build` runs ESLint, vitest and `next build`; `tests` runs ruff and pytest. The plan said `tests` ran vitest; that was wrong.

15. **Plan wording corrected to match what was built.**
    - Section 4: "Contributions to CPI" is now "CPI by component". The card plots each component's own 12-month rate, not its contribution to the headline rate.
    - Section 7b: the triple lock earnings input is "May–July earnings growth as published in ONS's October release", which matches item 6. `households.json` `triple_lock.projection.inputs_due.earnings` now gives October, not September.
16. **Every series file has `typical_lag`.** It comes from plan.yaml `data_sources[].typical_lag` through the registry. The page uses it where a source has no `release.last_release`; 16 series lacked one, mostly Bank of England.
17. **The `hand_entered[]` notes in `calendar.json` are split in two.** `note` is shown on the page. `maintainer_note` is for whoever keeps `pipeline/config/release_dates.yaml`.
18. **Frontend changes made during the build.** The grey design tokens are now #8d939d, which gives 3:1 contrast against the background. ajv is a devDependency, used by the schema test (`src/schemas.test.js`) that checks every `public/data` file against `schemas/`.

19. **`vintages/gdp_level.json` (decision 6).**
    - **Outturn:** ONS ABMI (PN2: real GDP, chained volume measures, £ million, currently in 2024 prices), shown in £ bn and as an index with 2019 = 100. It is added to the registry as `gdp_level_annual`.
    - **Each vintage's path:** today's ABMI level for the year before the first forecast year, compounded by that vintage's calendar-year growth rates. The first forecast year is the vintage's own year for forecasts made from March onwards, and the previous year for forecasts made in January or February. Growth rates come from the historical forecasts database, and from the EFO tables for October 2026.
    - **Caveat:** the OBR forecast against the data available at the time, which has since been revised. So a path shows the growth each forecast expected, not the level it expected.
    - **`obr_level_check`:** compares the implied paths with the OBR's own Table 1.1 real GDP levels for March and October 2026.
      - In £ bn the gap is a steady +4.2% (March) and +4.4% (October). That is almost entirely the price base: ABMI is in 2024 prices, while the OBR's tables appear to use 2023 prices.
      - As an index (each source on its own 2019 = 100) the gap is -0.13 to -0.14 points for March 2026, because ONS has since revised 2019–25 growth slightly down. For October 2026 it is below 0.01 points.

20. **Release tracking (decision 7).** `calendar.json` has `today` (the build's date) and `releases[]` covering the last 21 days and the next 45 (`from` and `to` give the window, so `from` is no longer today). Each release has `id`, `label`, `title`, `publisher`, `date`, `time` (UK, HH:MM, or null when the publisher gives none), `tabs`, `series` (the series ids it updates), `provisional`, `source`, `status`, `reflected_at`, `reflected_by` and `alert_after_hours`.
    - **Sources:** the ONS release calendar API (upcoming and published), gov.uk statistics announcements for HMRC tax receipts, Insolvency Service company insolvencies and MHCLG housing supply (past ones are carried over, since gov.uk drops an announcement once it is published), and the hand-entered Bank of England MPC dates (12:00) and OBR forecast in `release_dates.yaml`. The Bank of England's statistical release calendar has no machine-readable form, so its IADB series are caught by the daily run.
    - **Status:** `upcoming` (its time is ahead), `in_dashboard` (one of its series now carries it: a `last_release` on or after the release date, or, for sources with no release date, data that changed after the release time; Bank Rate when the series covers the decision's month; the OBR when the forecast vintages hold that month) or `awaiting`. `reflected_at` is when the data changed to include it, kept once set.
    - **manifest.json** keeps `checked` and `updated` and adds `latest_release` `{label, publisher, date, series}` and `next_release` `{label, publisher, date, time}`.
21. **A starting point for each forecast line.** Each vintage in `vintages/{gdp,cpi,unemployment,psnb}.json` has `base` `{period, value, source}`: the forecaster's own estimate for the year (or financial year) before its first forecast period, from the same database row or EFO table, or null when that row has none. The first forecast period follows item 19: the vintage's own year from March onwards, else the year before.
22. **The KAC3 consistency check allows for rounding.** KAB9 is published to the nearest £1 and KAC3 to 0.1, so a 3-month growth rate recomputed from KAB9 can differ from KAC3 by up to about 0.19 points. The fixed 0.1 tolerance flagged September 2026 (3.7 against 3.60) in the 15 December release, which would have blocked the refresh.

## 16. Open questions

1. **Pay dial deflator**: CPIH (ONS's headline, A2FA; proposed) or CPI (ONS dataset X09)?
2. **Growth dial**: monthly GDP 3 months on 3 months (ED3H, as ONS headlines it)?
3. **OBR files**: obr.uk blocks scripts, so a person downloads the historical forecasts database and the EFO tables at each fiscal event. Who does this? Can Vahid fetch the latest database now (a post-October 2026 version may exist) and the October 2026 EFO aggregates tables?
4. **DMP licence**: the Decision Maker Panel's terms are "freely available ... cited appropriately", not the OGL. May the All data downloads include its series?
5. **Fiscal drag counterfactual**: thresholds uprated by CPI from 2021-22, when the freeze began?
6. **Example family**: is a couple with two children aged 5 and 8, one earner on £20,000, renting privately for £950 a month in Leeds, the right family?
7. **Ofgem cap and NLW bite**: neither has a confirmed machine-readable source. Hand-maintained tables in v1.1, or drop them?
8. **Tab count**: eight tabs exceed the planner's four-tab cap. Does the agreed structure stand?
9. **Research listing**: should the dashboard appear in policyengine.org's Research listing?

## 17. Build sequence

1. **Copy the template shell and strip the budget-specific parts so it builds and shows empty tabs.** Done when `bun run build` and vitest pass, the eight tabs render empty cards, and the header, band, sticky tabs and footer match the template.
2. **Source registry and smoke-fetch workflow.** Write `config/series.yaml` from section 9, then run a manual GitHub Actions workflow that fetches every endpoint once and reports the status codes. Re-plan any source the runner cannot reach.
3. **Python package, Prices and Jobs first.** ONS and Bank of England fetchers, normaliser, series JSON, schemas and validation.
4. **Heat map component and baseline logic** on Prices and Jobs.
5. **Dials and KPI tiles**, with "Updated" and "Data through" wired through.
6. **Remaining fetchers and heat maps for tabs 3-6**: Land Registry, the gov.uk content API sources, HMRC, DMP, the Inflation Attitudes Survey, MLAR, RTI, PIPR and HCI.
7. **History chart cards** on every tab, and the All data downloads.
8. **Forecast vintages chart**, from the hand-downloaded OBR database and the October 2026 EFO tables.
9. **Benefit uprating and triple lock**, with policyengine-uk household runs in GitHub Actions.
10. **Fiscal drag on Modal.**
11. **Next releases strip and the OBR comparison table.**
12. **Sources and methods tab**, then a copy review with the neutrality-reviewer agent.
13. **Scheduled refresh**: daily and release-day runs, every check in the job, a commit straight to `main` on success, the "Data refresh blocked", "Data not updated after release" and staleness issues (decision 7). Letting GitHub Actions push to `main`, if a branch rule forbids it, needs Vahid's go-ahead.
14. **Vercel deploy**, then the host-rewrite PR in policyengine-app-v2 and the `apps.json` entry, with Vahid's go-ahead.

## 18. What I dropped from the standard planner, and why

| Planner default | Decision | Reason |
|---|---|---|
| At most four tabs | Eight tabs: seven agreed topics plus Sources and methods | Each topic tab holds one heat map and a few charts, so readers navigate by topic |
| Policy explanation page | Dropped | No reform. The Sources and methods tab explains what each series measures |
| Validation and calibration page (rings) | Dropped | Nothing is calibrated against an external score. Automated data checks in the pipeline (section 10) do the work, and the methods tab reports them |
| Household presets and the household calculator | Replaced by one fixed example family, computed offline | v1 has no live backend; the example shows how uprating reaches one household |
| Budgetary impact first; key-results band | Replaced by the four dials | The dials are the landing summary |
| Standard impact charts (decile, waterfall, winners and losers) | Not used in v1 | No reform. The v2 income nowcast by decile would reuse the template's decile chart |
| `component_ref` to app-v2 | Points at template files | The template already matches app-v2's look, and the coordinator chose it |
| ui-kit 0.4.0 and recharts `niceTicks` | Template's ui-kit 0.12 with `PolicyEngineShell`; recharts 2.15 with the template's axis helpers | The template is the newer working build |
