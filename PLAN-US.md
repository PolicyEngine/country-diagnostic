# US economy tracker: plan for review

Repo: `PolicyEngine/country-diagnostic`. Proposed address: `policyengine.org/us/economy`, with a UK/US switch on both pages. The machine-readable version is `plan-us.yaml` in the same folder.

This is a plan only. I changed no existing file and committed nothing. Updated on 17 December 2026 with Vahid's decisions (section 14): one deployment for both countries, PCE and CPI-U on the Prices dial, keys and a contact address, CBO vintages with an SPF toggle, and the UK's straight-to-main updates. I checked every data source on 17 December 2026 from this Mac. The indicator tables in section 9 give each one's status and the value I saw. I checked nothing from a GitHub Actions runner.

## Contents

1. What the US page is
2. Routing and the UK/US switch
3. What has to change in the shared frame
4. Tabs
5. The heat map and its baseline
6. The four dials
7. Forecast vintages
8. Households tab
9. Indicator tables
10. Public finances against CBO
11. Release calendar and refresh schedule
12. Build order after the UK pass lands
13. Risks
14. Decisions
15. Other open questions

## 1. What the US page is

The US page uses the same frame as the UK tracker:

- the same eight tabs;
- the same four dials;
- heat maps that measure distance from the 2016-19 average in standard deviations, faded blue below and faded red above;
- the same chart cards and downloads;
- a Households tab that turns the latest price data into next year's benefit and tax amounts.

The 2016-19 window matches EconHeatmap, the US dashboard the UK page took the idea from.

The US differs in a few ways that shape the plan:

- **Five sources instead of two.** The UK reads almost everything from ONS and the Bank of England. The US splits across BLS (prices, jobs, pay), BEA (GDP, PCE, income), the Census Bureau (retail, housing), the Federal Reserve (rates, credit) and Treasury (the budget).
- **The inflation target is on a different index.** The Fed's 2% goal is defined on the PCE price index, not CPI.
- **CBO plays the OBR's role.** It publishes its past projections on GitHub, so most forecast vintages can update without anyone downloading files by hand.
- **Most tax amounts rise with inflation every year.** The US analogue of UK fiscal drag is the handful of thresholds that are never indexed, such as the $25,000 and $32,000 thresholds above which Social Security benefits become taxable, which date from 1984.

## 2. Routing and the UK/US switch

**Decided (Vahid, 17 December 2026): one deployment serves both pages.** The existing `country-diagnostic` Vercel project serves `/uk/economy` and `/us/economy`. There is no second project.

### How one app serves both paths

The app becomes a root-served multizone app:

- no `basePath`;
- `assetPrefix: '/_zones/country-diagnostic'`;
- one route per country under `src/app/[country]/`.

policyengine.org already proxies two zones built this way. `household-api-docs` is one deployment that serves `/us/api`, `/uk/api`, `/us/python` and `/uk/python` with `assetPrefix '/_zones/household-api-docs'`. `property-tax-relief` uses `/_zones/property-tax-relief` the same way.

**In the zone (`next.config.ts`):**

- Remove `basePath` and the `NEXT_PUBLIC_BASE_PATH` setting.
- Add `assetPrefix: '/_zones/country-diagnostic'`. Only the script and style bundles (`/_next/static/...`) move under the prefix. Pages, public files and the icon do not.
- Add two `beforeFiles` rewrites:
  - `/:country(uk|us)/economy/data/:path*` to `/data/:country/:path*`;
  - `/:country(uk|us)/economy/assets/:path*` to `/assets/:path*` (the chart logo).

**Routes:**

- `src/app/[country]/layout.tsx` is the root layout. It reads the country from the address and picks `src/countries/<country>/`. That sets the `lang` (en-GB or en-US), `PolicyEngineShell country`, the site menu, the footer and Google Analytics. It also gives the page a `CountryProvider`.
- `src/app/[country]/economy/page.tsx` is today's page. It reads `public/data/<country>/` from disk at build. `generateStaticParams` lists the enabled countries: only `uk` until the US launches. `dynamicParams = false`, so any other country returns 404.
- `src/app/icon.svg` moves to `src/app/[country]/economy/icon.svg`. It then stays at `/uk/economy/icon.svg`. A root icon would sit at `/icon.svg`, which policyengine.org does not proxy. That is Next's expected behaviour for an icon inside a route folder; confirm it on the preview, where the address list includes the icon.

**The country comes from the address, not the build.** One build serves both countries, so components read it from `useCountry()`:

- `useCountry()` gives the country, its base path `/<country>/economy`, its tabs and dials, and its number and currency formats.
- Four modules define a base path once, from `NEXT_PUBLIC_BASE_PATH`. Each gets `/<country>/economy` from the address instead:
  - `useDataFile.js` and `MethodsContent.jsx` read `useCountry().base`;
  - `page.tsx` is a server component, so it takes the country from the route's `params`;
  - `chartLogo.jsx` is a constant used by the chart export code, so it becomes a function of the base path, which the export code passes in.
- `useDataFile` caches by full address, not file name.
- The nine modules that import `views.js` take the tabs and dials from the context.

**Data on disk:**

| | File | Address |
|---|---|---|
| UK today | `public/data/manifest.json` | `/uk/economy/data/manifest.json` |
| UK after | `public/data/uk/manifest.json` (moved with `git mv`, bytes unchanged) | `/uk/economy/data/manifest.json` (unchanged) |
| US | `public/data/us/manifest.json` | `/us/economy/data/manifest.json` |

I chose `public/data/<country>/` over `public/<country>/economy/data/`. The second needs no rewrite, but it would change every `public/data` line in the refresh workflow: `git add public/data`, the data-only check and the gate's sparse checkout. With `public/data/<country>/`, those lines still cover both countries.

**`vercel.json`:**

- The two UK cache rules stay: the manifest is never cached, and other files are cached for five minutes.
- The same two rules are added for `/us/economy/data` at the US launch.
- Vercel matches header rules on the requested address, before the rewrite. The address test below checks each data file's `Cache-Control` all the same.

### How policyengine.org serves both paths

**Host state on 17 December 2026.** I read the upstream `policyengine-app-v2` main branch with `gh`. Neither `website/src/data/appZoneRoutes.ts` nor `website/next.config.ts` has an economy entry, and `www.policyengine.org/uk/economy` returns 404. The UK page is live only at `country-diagnostic.vercel.app/uk/economy`. The UK host change in PLAN.md has not been opened yet.

The host builds its `beforeFiles` rewrites from `appZoneRoutes.ts`. Three entries are needed:

| List | Source | Destination | When |
|---|---|---|---|
| `appZoneRoutes` | `/uk/economy` (the deep `/:path*` route is added automatically) | `https://country-diagnostic.vercel.app/uk/economy` | Phase 1 |
| `appZoneAssetRoutes` | `/_zones/country-diagnostic/:path*` | `https://country-diagnostic.vercel.app/_zones/country-diagnostic/:path*` | Phase 1 |
| `appZoneRoutes` | `/us/economy` | `https://country-diagnostic.vercel.app/us/economy` | US launch |

Two `apps.json` entries go with them: the UK one as in PLAN.md (slug `economy`) and a US one with `countryId: us` at the launch. Every host change needs Vahid's go-ahead.

### What changes for the live UK zone

**Stays the same:**

- the page address `/uk/economy`, and every `?tab=`, `?sub=` and `#anchor` address;
- every data address `/uk/economy/data/<file>`, with the same bytes and cache headers;
- the logo and icon addresses;
- the title, description, canonical address (`https://policyengine.org/uk/economy`), `lang`, site menu and Analytics tag;
- the UK refresh schedule, checks, issues and commit rule.

**Changes:**

- **Script and style addresses** move from `/uk/economy/_next/static/...` to `/_zones/country-diagnostic/_next/static/...`.
  - The zone itself serves that path, so `country-diagnostic.vercel.app/uk/economy` keeps working on its own.
  - policyengine.org needs the `/_zones` host route.
- **Source layout:** `page.tsx`, `layout.tsx` and `icon.svg` move under `src/app/[country]/`. `public/data/*` moves to `public/data/uk/*`, and `pipeline/config/*` to `pipeline/config/uk/*`.
- **Preview:** the root-served preview mode goes. `bun run dev` serves `localhost:3000/uk/economy`, plus `/us/economy` once it is enabled.
- **At the US launch only, and intended:** the UK | US switch in the UK title band, and `hreflang` links in the UK page head.

### Migration with no downtime

1. **Host first.** With Vahid's go-ahead, add the `/_zones/country-diagnostic` route, plus `/uk/economy` if it is not there yet, and let policyengine.org deploy. The new route is harmless before the zone uses it.
   - If a basePath-style UK host route lands before this work, this step adds only the `/_zones` line.
2. **Zone change on a branch.** Its Vercel preview serves `<preview>.vercel.app/uk/economy`. Run the tests below against it. The reference is a preview of `main` at the same data commit, or production with the refresh paused, so that a refresh commit in between cannot cause false differences. A preview behind Vercel Authentication is reached with `vercel curl`.
3. **Optional host proof.** A host branch whose two routes point at the zone preview must pass the same tests. It is not merged.
4. **Pause the scheduled refresh.** Turn off the workflow for the hour, so that a data commit cannot cross the move to `public/data/uk/`.
5. **Merge.** Vercel switches production in one step: requests before the switch get the old build, and requests after get the new one. Rerun the tests against `country-diagnostic.vercel.app` and, if its route exists, policyengine.org. Then turn the refresh back on.
6. **Roll back if needed.** Use Vercel's Instant Rollback to the previous deployment. It works with no host change: the `/uk/economy` route is the same for both builds, and the old build never uses `/_zones`. Keep that option for a week.
7. **Tabs open during the switch.** A page loaded from the old build that fetches a new script afterwards asks for an old `/uk/economy/_next/...` address and needs a reload.
   - Turn on Vercel Skew Protection if the team plan includes it.
   - Otherwise accept the reload. The page holds no form input to lose.

### Tests that the UK is unchanged

- **Data bytes.** `git diff -M100% --name-status -- public/data` shows only 100% renames from `public/data/` to `public/data/uk/`. A fixture build writes byte-identical files to the new folder.
- **Address list.** A script (`scripts/uk-url-inventory.mjs`) lists every UK address:
  - the page with each of the eight tabs and every sub-tab;
  - every file in `manifest.json`, and the all-data files;
  - the logo and the icon.

  For two base addresses (the reference and the preview), it compares the status code, `Content-Type` and `Cache-Control`. For data and assets it also compares the sha256 of the body. Any difference fails the test.
- **Rendered page.** Playwright loads each tab on both base addresses and compares three things:
  - the visible text;
  - every `<head>` tag (title, description, canonical, `lang`, icon, Analytics);
  - a screenshot per tab.

  Script addresses are compared only after both prefixes are replaced with one token. Raw HTML is not compared, because build ids and bundle names change.
- **Assets load.** Neither base address logs a 404 in the browser. A `/_zones/country-diagnostic/_next/static/` file returns 200 on `vercel.app` and, after step 1, on policyengine.org.
- **Existing suites:** vitest (tab smoke test, sub-tabs, analytics), the pipeline tests, the validate checks and `bun run build`.
- **Multizone audit:** the `audit-multizone` skill on the zone.

### The switch

- **Placement:** a two-option "UK | US" control in the teal title band, right of the title. It shows only when both countries are enabled.
- **Links:** plain `<a>` links, not `next/link`, because each country has its own `lang` and site header. A full page load also keeps Analytics page views simple. Both pages are in one deployment, so the switch works on `vercel.app`, on previews and locally.
- **`?tab=`:** both countries use the same eight tab values (`prices`, `jobs`, `pay`, `growth`, `money_housing`, `public_finances`, `households`, `methods`), so it carries over unchanged.
- **`?sub=`:** it carries over only if the other country has that sub-tab. Otherwise it is mapped or dropped:
  - Public finances: `overview` and `against_forecast` exist in both.
  - Households, UK to US: `benefit_uprating` becomes `benefit_indexing`, `triple_lock` becomes `social_security`, and `fiscal_drag` becomes `frozen_thresholds`. US to UK maps back the same way.
  - An unknown value opens the first sub-tab.
- **SEO:** each page names the other with `hreflang` (en-GB and en-US) and keeps its own canonical address.
- **Analytics:** one `country_switch` event, recording the from and to countries.

## 3. What has to change in the shared frame

"Same data contract" is not free. The UK code assumes the UK in these places, and each needs a refactor before the US can render. These files belong to the agents working now, so this work starts after they land, as phase 1 of the build order (section 12). The tests in section 2 check that the UK is unchanged afterwards.

- **Schemas:**
  - `series` and `manifest` have `country: const "uk"`, which becomes an enum of uk and us.
  - `vintages` allows only `percent` and `gbp_bn` as units (add `usd_bn`) and only UK variable names (add `deficit` and `pce`).
  - Fiscal years: the UK writes `2026-27`. US periods use `FY2027`, as CBO does: the year from 1 October 2026 to 30 September 2027, named by the year it ends.
  - The UK households file is UK-shaped, so the US gets its own `households` and `frozen_thresholds` schemas.
  - The frequency list gains weekly, daily and irregular. Weekly and daily sources are stored as completed-month averages or month-end values, so they change the data once a month, not daily. The raw frequency is kept in the source details. The exception is the FOMC target range, stored as a dated step that changes on decision days. No card promises a same-day weekly figure, such as the mortgage rate or jobless claims.
  - `dials` gains an optional `secondary` marker (the US Prices dial's CPI-U), `calendar` an optional `timezone`, and the manifest a `skipped_no_key` source status. None appears in the UK files, which stay valid unchanged.
- **Pipeline:**
  - `cli.py` takes `--country`. `paths.py` reads `pipeline/config/<country>/` and writes `public/data/<country>/`.
  - The tab and group lists move from `registry.py` into each country's `series.yaml`.
  - `build.py` hard-codes `"country": "uk"` twice and reads only the policyengine-uk version.
  - The OBR logic becomes a forecaster plug-in, so `obr.py` and a new `cbo.py` sit side by side.
- **New transform for public finances:**
  - BEA publishes quarterly GDP "at annual rates". So a 12-month GDP is the mean of the last four quarterly values, not their sum. The UK's YBHA is a quarterly total, so the UK sums.
  - Getting this wrong would cut every US deficit and debt ratio to a quarter of its true size.
  - The plan adds `rolling_12m_sum_pct_gdp_saar` for flows and `debt_pct_gdp_saar` for the month-end debt stock, both over that 12-month GDP. It also adds `change_1m`, for the payroll bars.
- **Frontend:**
  - The country comes from the address, not the build (section 2). `VIEWS` and `DIALS` become per-country modules under `src/countries/`, and the nine modules that import them read them through `useCountry()`.
  - `src/app/[country]/economy/page.tsx` reads `manifest.json` and the series files from `public/data/<country>` on disk at build, and builds the all-data links as `/<country>/economy/data/<file>`.
  - Per country:
    - the page title, canonical URL and `lang`;
    - `PolicyEngineShell country`, the site navigation, footer and home links;
    - the currency formatter (USD, en-US, sign before symbol: −$31);
    - fiscal-year labels;
    - the forecaster's name;
    - the glossary.
  - Two components carry UK-only wording: the public finance cards (PSNB) and the forecast vintages chart's hard-coded OBR source line.

## 4. Tabs

| Tab | Sub-tabs | Heat-map groups | Chart cards |
|---|---|---|---|
| Prices | none | Headline; Underlying; Essentials; Pipeline; Expectations; Who it hits | CPI and PCE inflation with the 2% goal (marked as applying to PCE); CPI by component; who it hits (CPI-U, CPI-W, chained CPI-U, four regions); inflation expectations (Michigan, New York Fed); forecast vintages for CPI-U |
| Jobs | none | Employment; Unemployment; Participation; Tightness | Unemployment rate and U-6; payroll change each month with its 3-month average; job openings per unemployed person and the quits rate; prime-age employment and participation; forecast vintages for unemployment |
| Pay and incomes | none | Earnings; Real pay; Productivity; Household income | Nominal and real average hourly earnings; Employment Cost Index; real disposable income per person and the saving rate; the federal minimum wage ($7.25 since July 2009) after inflation |
| Growth and spending | none | Output; Spending; Business | Real GDP and GDI; real consumer spending and retail sales; business applications and investment; forecast vintages for real GDP (level by default, as the UK decided) |
| Money and housing | none | Rates; Mortgages; Credit; Housing | Federal funds rate with 2-year and 10-year Treasury yields; 30-year and 15-year mortgage rates; FHFA house prices and CPI rents; consumer credit and bank lending |
| Public finances | Overview; Against the forecast | Deficit; Debt; Interest; Receipts | Deficit so far this fiscal year against the same months last year; debt held by the public as a share of GDP; interest costs; receipts by source, including customs duties. Against the forecast: the deficit against CBO's full-year projection, forecast vintages for the deficit, outturn against CBO |
| Households | Social Security COLA; Benefits and tax indexing; Frozen thresholds | none | Section 8 |
| Sources and methods | none | none | Generated from the registry, as on the UK page |

## 5. The heat map and its baseline

The rule is the UK's:

- **Score:** z = (value − 2016-19 mean) / 2016-19 SD, computed on each row's transformed series.
- **Colour:** seven faded blue-to-red steps, clamped at 3 SD. Every cell prints its value.
- **Minimum history:** 24 monthly or 8 quarterly observations inside the window.

Figures I computed from the live data on 17 December 2026:

| Measure | 2016-19 mean | SD | Latest | Distance |
|---|---|---|---|---|
| CPI-U, 12-month change | 1.91 | 0.54 | 3.7% (Nov 2026) | 3.3 SD above |
| PCE prices, 12-month change | 1.56 | 0.44 | 3.8% (Oct 2026) | 5.2 SD above |
| Core PCE, 12-month change | 1.69 | 0.17 | 3.3% (Oct 2026) | 9.1 SD raw; 6.3 SD with a 0.25-point floor |
| Unemployment rate | 4.20 | 0.49 | 4.0% (Nov 2026) | 0.4 SD below (near) |
| Real GDP, q/q annualised | 2.67 | 1.07 | 4.3% (2026 Q3) | 1.5 SD above |
| Real average hourly earnings, 12-month change | 0.93 | 0.57 | −0.7% (Nov 2026) | 2.9 SD below |

US inflation barely moved in 2016-19, so the inflation rows need the same SD floor (0.25 points) that the UK uses for Bank Rate. Policy and market rates are scored on their change on a year earlier, as on the UK page.

Short histories:

- SOFR starts in April 2018, which gives 21 months inside the window. It is left out.
- The heat map uses the Fed Board's monthly federal funds rate (H.15, from 1954). The NY Fed's daily EFFR, which its API serves back to January 2015 with the target range, feeds the card and checks H.15.

**The October 2025 gap.** The October-November 2025 federal shutdown means BLS never collected October 2025 data for CPI or the household survey. In the BLS API:

- CPI-U, core CPI, every CPI component and region, CPI-W and real average hourly earnings show October 2025 as "-", with the footnote "Data unavailable due to the 2025 lapse in appropriations";
- chained CPI-U, import prices and every household-survey (LNS) series have no October 2025 row at all;
- PPI has its October 2025 value.

The keyless API returns no annual averages, so whether BLS published 2025 annual averages is unchecked; the keyed API returns them if they exist.

For the heat map, three consequences:

- **October 2026 12-month change:** it cannot be computed from the index. That cell shows a dash and the note "No October 2025 figure (federal shutdown)". If BLS publishes a 12-month change for October 2026 itself, the pipeline uses BLS's figure and says so.
- **3-month averages:** any that span October 2025 use the two available months and carry a flag.
- **Baselines:** unaffected, because the gap is outside 2016-19.

For the Households tab:

- **Social Security COLA and SNAP:** unaffected. Their inputs are July to September and June.
- **Poverty guidelines:** the 2027 projection divides the 2026 average CPI-U by the 2025 average. The 2025 base uses BLS's published annual average if one exists; otherwise it uses the mean of the 11 published months, and the card says so.
- **IRS adjustments:** the 2027 amounts rest on chained CPI-U from September 2025 to August 2026, which includes the missing month. The card shows the IRS's published 2027 values, as held in policyengine-us. The tracker's own recomputation uses the 11 published months and is labelled approximate. The 2028 window has no gap.

A future shutdown would stop BLS, BEA and Census releases again. The staleness check therefore needs a hand-set "not published (shutdown)" state, so it does not open an issue for every source.

## 6. The four dials

| Dial | Series | Scale | Reference marks | Visible subtitle |
|---|---|---|---|---|
| Prices | Needle: PCE price index, 12-month change (BEA DPCERG). Second marker: CPI-U, 12-month change (CUUR0000SA0) | 0 to 10% | 2% FOMC goal (PCE); 2016-19 band (PCE); FOMC Summary of Economic Projections (SEP) median for this year; CBO projection | "Personal consumption expenditures price index (needle) and CPI-U (marker), change on a year earlier" |
| Jobs | Unemployment rate (LNS14000000) | 2 to 10% | 2016-19 band; CBO's noncyclical rate of unemployment; FOMC SEP median | "Current Population Survey, seasonally adjusted; no official target" |
| Pay | Real average hourly earnings, 12-month change (CES0500000013) | −4 to +6% | Zero line; 2016-19 band | "Average hourly earnings, all private employees, deflated by CPI-U" |
| Growth | Real GDP, quarter on quarter at an annual rate (A191RL) | −4 to +8% | Zero line; 2016-19 band; CBO projection; CBO potential growth; FOMC SEP median | "Gross domestic product, quarter on previous quarter at an annual rate" |

**Prices shows both PCE and CPI-U (decided by Vahid, 17 December 2026).**

- **Needle and large number: PCE.** The FOMC defines its 2% goal on PCE inflation. So the needle matches the UK dial, which shows the measure the Bank of England targets. The 2% mark reads "2% goal (PCE)".
- **Second marker: CPI-U.** A hollow triangle on the outside of the arc, in the same ink and with no needle. It gets no target mark.
- **Two dates.** Under the large number, a smaller second line gives CPI-U. With today's data, the dial reads "PCE 3.8% (Oct 2026)" and "CPI-U 3.7% (Nov 2026)". PCE comes about two weeks after CPI, so the two months usually differ, and each figure carries its own.
- **No toggle in v1.** Each of the four dials keeps one fixed reading, and the marker already shows CPI-U. A toggle can come later if readers ask for one.
- **Heat map.** Both are rows in the Prices "Headline" group: CPI-U first, because it comes first, then PCE.
- **How it works** explains why both are shown:
  - PCE is the measure the Fed targets.
  - CPI-U is better known, comes first and is not revised. It also drives Social Security, tax brackets and TIPS.
  - In 2016-19, CPI-U inflation averaged 1.91% and PCE 1.56%. So CPI-U tends to run about 0.35 points above PCE.
- **Text alternative:** "PCE inflation 3.8% in October 2026, 2% goal; CPI-U inflation 3.7% in November 2026."
- **October 2025 gap.** BEA has an October 2025 PCE value, but BLS has no CPI-U value for that month. For October 2026, the CPI-U marker shows the latest month that has a 12-month change, with its own date.
- **Data contract.** `dials.json` gains an optional `secondary` object (series, label, value, period, source). The UK file has none, so it stays valid unchanged.

**Other dials:**

- **Pay: real average hourly earnings.** It is official, monthly and free to fetch, and it is the closest match to the UK's real AWE. The Atlanta Fed Wage Growth Tracker follows the same people over time, so it avoids composition effects. But it is nominal, and its file could not be fetched by script. It waits for v1.1.
- **Growth: annualised quarter-on-quarter real GDP.** This is the US headline figure. GDPNow is a model nowcast, not an official statistic, so at most it becomes a marked tick in v1.1.
- **Reference-mark labels.** The FOMC projections are fourth quarter on fourth quarter, and the marks say so. The FOMC tables are HTML pages on federalreserve.gov, and that site answered scripts. The fallback is a value entered by hand after each of the four meetings a year that carry projections.

## 7. Forecast vintages

**Decided (Vahid, 17 December 2026): CBO, the US counterpart of the OBR, by default, with the Survey of Professional Forecasters as a toggle.**

| Variable | Vintages | Where | Automated? |
|---|---|---|---|
| Federal deficit ($bn and % of GDP, fiscal years) | 117 CBO baselines, February 1982 to February 2026 | `US-CBO/eval-projections`, `input_data/baselines.csv` (with `actuals.csv`, `actual_GDP.csv`); last updated 14 December 2026 | Yes (GitHub, no key) |
| Real GDP (level, default), CPI-U inflation, unemployment | February 2024, June 2024, January 2025, September 2025, February 2026 | `US-CBO/cbo-data`, `data/economic/economic_projections/{calendar,fiscal,quarterly}_YYYY-MM.csv` (public domain under 17 USC 105, per its licence file). February 2026 for 2026 and 2027: real GDP growth 2.4% and 1.9%, CPI-U 2.9% and 2.5%, unemployment 4.6% and 4.5% | Yes |
| The same, before 2024 | Unknown until the file is opened | Supplemental data to "CBO's Economic Forecasting Record" on cbo.gov. I listed both CBO data repos in full: neither holds earlier economic vintages | No: cbo.gov returns 403 to scripts, as obr.uk does. Someone downloads it by hand into `data_inputs/cbo/` with a sha256. Status: UNVERIFIED |

**The toggle: the Survey of Professional Forecasters** (Philadelphia Fed, `medianLevel.xlsx`).

- **Status:** verified, no key needed.
- **Coverage:** quarterly vintages from 1968 Q4 to 2026 Q4. Real GDP (as a level) and unemployment run from 1968, CPI from 1981, PCE from 2007.
- **Role:** a "CBO | Professional forecasters" toggle above the chart in v1, with CBO selected and the choice kept in the address (`?forecaster=spf`). It covers real GDP, CPI-U, unemployment and PCE. The deficit is CBO-only, so the toggle is hidden there.
- **If the pre-2024 CBO economic history cannot be obtained,** CBO's economic lines start in 2024, and the SPF toggle carries the longer history.

FOMC projections are not a vintages line: they are published as an HTML table per meeting, which I did not fetch. They serve as dial marks.

The outturn lines, design (dashed past vintages, solid teal latest, vintage slider) and factual headline rule follow the UK chart. Example headline: "Across the N CBO baselines since 2010, the projected deficit for the following fiscal year differed from the outturn by $X billion on average, excluding 2020 and 2021". The numbers are computed at build. The copy never says "wrong".

## 8. Households tab

### a. Social Security COLA (the triple lock's counterpart)

**Rule.** Each December, Social Security and SSI benefits rise by the cost-of-living adjustment (COLA). Payments at the new rate start in January. The COLA is:

- the percentage rise in the average CPI-W for July to September;
- over the same quarter's average in the last year a COLA took effect;
- rounded to the nearest 0.1% (Social Security Act section 215(i)).

Like the triple lock, it is a rule on published inputs, so the card shows each input as it arrives and uses the UK's four states: inputs pending, input known, announced, in force.

**This year.** The CPI-W averaged 317.265 in July to September 2025 and 328.746 in July to September 2026, so the COLA is 3.6%. The BLS API and policyengine-us (`gov.ssa.uprating`) give the same two averages.

SSA's own announcement could not be read by script (ssa.gov returns 403), so someone checks it by hand before the card says "announced".

**Next year.** The inputs are July to September 2027. Until then the card shows the latest 3-month average labelled "latest readings, not the inputs", plus the COLA it implies.

**Cards:**

- a KPI tile: the COLA, its inputs, and the SSI federal rate and the average retired-worker benefit before and after, from policyengine-us parameters;
- history: the Q3 CPI-W change and the COLA each year from 2012 to 2027 (policyengine-us `gov.ssa.cola_history` and BLS);
- a caveat line: the Medicare Part B premium, set separately, can absorb part of the rise for some people.

### b. Benefits and tax indexing

| Item | Rule | Values seen | Computed with |
|---|---|---|---|
| SNAP maximum allotments | Reset each 1 October from the cost of the Thrifty Food Plan in June. The One Big Beautiful Bill Act (2025) changed how the plan may be re-evaluated, so check the annual-adjustment wording against 7 USC 2012(u) before build | policyengine-us, 48 states and DC, 4 people: $994 (FY2026) to $1,023 (FY2027), +2.9% | policyengine-us parameter (table) |
| HHS poverty guidelines | Updated each January by the change in calendar-year average CPI-U | 2026: $15,960 for one person; $33,000 for four (ASPE API and policyengine-us agree) | Table from the ASPE API. The 2027 projection is computed once December CPI is out (13 January 2027) |
| IRS inflation adjustments: brackets, standard deduction, EITC, CTC | Amounts rise with chained CPI-U: the 12 months to 31 August of the previous year, over the base year (26 USC 1(f) since 2017). The IRS publishes a Revenue Procedure each October or November | policyengine-us: CTC $2,200 (2025-26) to $2,300 (2027), indexed and rounded down to $100. Standard deduction 2026: $16,100 single, $32,200 joint. Check 2027 values against the Revenue Procedure before quoting | policyengine-us parameters. The rule is recomputed from chained CPI-U as a check |

A chart shows chained CPI-U against CPI-U since 2017: how much more slowly thresholds now rise under the chained index.

**Example family (decided by Vahid, 17 December 2026: the Columbus family as proposed).** It mirrors the UK family (one low earner, two school-age children, renting):

- a married couple with children aged 5 and 8;
- one earner on $30,000 a year (about $14.40 an hour full time);
- renting for $1,200 a month in Columbus, Ohio.

Amounts for 2026 and 2027 come from `pe.us.calculate_household`: federal income tax, EITC, CTC, payroll tax, state income tax, SNAP and net income. It runs in GitHub Actions, because a household calculation needs no microdata. This plan gives no dollar figures for the family: they come from a real run.

### c. Frozen thresholds (the fiscal drag counterpart)

Most federal tax amounts rise with inflation. A few are fixed in dollars, so they catch more people every year:

- **Taxation of Social Security benefits:** $25,000 and $32,000 of combined income (single and joint) since 1984, and $34,000 and $44,000 since 1994. Never indexed (26 USC 86).
- **Net investment income tax:** $200,000 and $250,000 since 2013. policyengine-us holds a single value from 2013.
- **Additional Medicare tax:** the same $200,000 and $250,000 since 2013.
- **The $3,000 limit on deducting capital losses** against ordinary income (to confirm in policyengine-us).

**Cards:**

- each threshold's real value since it was set, against prices and earnings;
- extra taxpayers: tax units paying tax on their Social Security benefits, and tax units paying the net investment income tax. Each count is the number under frozen thresholds minus the number if each threshold had risen with CPI-U since it was set. Vahid decided this counterfactual on 17 December 2026: each threshold rises with CPI-U from the year it was set.

**Compute.** `pe.us.managed_microsimulation()` on the certified US dataset (`populace_us_2024`, about 57,000 households, public). That is small enough that it may fit a GitHub runner; check in build step 2.7, and fall back to Modal as for the UK job. It runs when a new policyengine bundle or tax year arrives, not daily.

**Subtitle:** "PolicyEngine estimates from survey data calibrated to official totals; IRS and SSA counts differ."

## 9. Indicator tables

### How the sources are reached

| Publisher | Route | Key? | Checked 17 Dec 2026 |
|---|---|---|---|
| BLS | API, batched POST | Optional free key | v1 without a key worked: 4 POSTs and 1 GET covering the registry's 47 BLS series |
| BEA | NIPA flat files (`apps.bea.gov/national/Release/TXT/NipaDataM.txt`, `NipaDataQ.txt`, `SeriesRegister.txt`) | None | Downloaded, 37 MB and 36 MB. The BEA API needs a free key, but v1 does not need it |
| Census | `api.census.gov` (retail sales, housing starts, new home sales) | Free key | Answered "Missing Key". Business Formation Statistics CSV and the release calendar page need no key and worked |
| Federal Reserve Board | Data Download Program, one zip per release (`Output.aspx?rel=G19&filetype=zip`) | None | G.19 and H.8 zips downloaded and parsed (consumer credit, card rate, bank loans); one H.15 CSV read (10-year yield 4.84% on 15 Dec 2026) |
| NY Fed | `markets.newyorkfed.org/api` (EFFR, SOFR); SCE workbook | None | EFFR 4.14%, target range 4.00-4.25% on 16 Dec 2026 |
| Treasury | `api.fiscaldata.treasury.gov` (Monthly Treasury Statement tables, Debt to the Penny, interest expense, average interest rates) | None | All answered with November 2026 rows |
| FHFA, Freddie Mac, U Michigan, Philadelphia Fed, CBO (GitHub), HHS ASPE | CSV, xlsx or JSON files | None | All answered |
| FRED | Not used | — | `fredgraph.csv` timed out twice. Many FRED series carry third-party copyright, and every series here has a primary source |
| Blocked to scripts | www.bls.gov, cbo.gov, ssa.gov, oui.doleta.gov (claims) | — | 403. The Atlanta Fed's data files returned 404 at two documented paths (the site has moved) |

**Keys and identity (decided by Vahid, 17 December 2026):**

- **`CENSUS_API_KEY`** (repo secret). Vahid registers the free key himself; no agent registers it.
  - It unlocks retail sales, housing starts and new home sales.
  - Without it, the pipeline skips those three series cleanly. It sends no request and nothing fails. Their manifest status is `skipped_no_key`.
  - The stale-data check and the 24-hour "not updated after release" alert both ignore them. Their Census releases are marked "not tracked (no key)", so the release gate does not wait for them. The page shows each row as "Not yet available".
  - Adding the secret later needs no code change: the next run fetches the full history.
- **`CONTACT_EMAIL`** (repo variable, not a secret: it is a public PolicyEngine address that Vahid sets in the repo settings).
  - Every request to every source, UK and US, sends `PolicyEngine country-diagnostic (+https://policyengine.org; <address>)` as its User-Agent.
  - No address is written into code, configuration or this plan.
  - Without the variable, the User-Agent omits the contact. On 18 December 2026 every source, BLS's release pages and flat files included, answered this Mac without it. GitHub's runners have not been tried.
  - BLS asks automated clients to identify themselves, so the contact may unlock www.bls.gov (the release calendar and research series such as R-CPI-E). Step 2.2 checks this. The Labor Department's claims file sits behind Akamai and may still refuse.
- **`BLS_API_KEY`** (optional repo secret).
  - **With it:** BLS v2, one request a run for all 47 series, 20 years, plus series metadata.
  - **Without it:** v1, fetching only the last two years and appending to the committed history. The full backfill from 2015 takes 4 requests, run once by hand.
  - **Choice:** the fetcher picks v2 or v1 automatically. A rejected key falls back to v1 with a warning in the run summary.
- **Handling:** secrets reach only the fetch step. The fetcher strips `key=` from every address it logs or writes into the source details and downloads.

**BLS limits.** BLS publishes these limits:

- v1, no key: 25 queries a day, 25 series and 10 years per query;
- v2, free key: 500 queries a day, 50 series and 20 years per query.

I could not re-read BLS's own page (403). The registry had 47 BLS series when this was written; section 11 ("Load") has the figures for the 118 it has now. Firings with no release due stop at the gate before fetching anything. On a normal day the US runs two to four times. The worst case is seven runs: on a late-release day each of the three release slots fires in both UTC hours, and the daily check runs too. Manual runs come on top. That gives at most:

- **v2 key:** 1 query a run, 7 a day;
- **No key, last two years:** 2 a run, 14 a day, under the limit of 25;
- **No key, full history from 2015:** 4 a run, up to 28 a day, over the limit. So the full history is fetched once, as a backfill, and never on a schedule.

**Licences.**

- **Public domain:** BLS, BEA, Census, Treasury, FHFA, CBO and Federal Reserve Board data are US government works.
- **Reuse allowed with attribution:** the New York Fed's SCE workbook carries a licence sheet allowing reuse and redistribution, with attribution and no implied endorsement.
- **Not shown for want of a licence:** University of Michigan and Freddie Mac (terms read 27 December 2026; `excluded` in `pipeline/config/us/series.yaml`).
- **Terms not read:** Philadelphia Fed and Atlanta Fed. Until they are read, those series appear on the page but not in the all-data downloads, as with the UK's Decision Maker Panel.

Status key: **Verified**, I fetched it and saw the series and its latest value. **Endpoint verified**, the file or API answered and the column or line is mapped at build. **Derived**, PolicyEngine computes it. **needs_key**, the endpoint needs a free key. **UNVERIFIED**, no endpoint confirmed by script.

### Prices

| Status | Measure | Group | Publisher | Series ID | Freq | Transform | Typical lag | 2016-19 baseline | Latest seen (17 Dec 2026) | Licence | Endpoint |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Verified | CPI-U, all items, 12-month change. Note: No October 2025 value (shutdown) | Headline | BLS | `CUUR0000SA0` | M | pct_change_12m (not seasonally adjusted, as BLS headlines it) | ~2 weeks | yes (mean 1.91, SD 0.54, n 48) | Nov 2026 = 336.040 (3.7% on a year earlier) | US government work, public domain | `BLS API v2, series CUUR0000SA0` |
| Verified | CPI-U, all items, seasonally adjusted index | - | BLS | `CUSR0000SA0` | M | level; 3-month annualised change in the chart card | ~2 weeks | support series | Nov 2026 = 337.196 | public domain | `BLS API v2` |
| Verified | PCE price index, 12-month change (dial: prices) | Headline | BEA | `DPCERG` | M | pct_change_12m | ~4 weeks | yes (mean 1.56, SD 0.44) | Oct 2026 = 132.703 (3.8%) | public domain | `https://apps.bea.gov/national/Release/TXT/NipaDataM.txt (SeriesCode DPCERG)` |
| Verified | PCE excluding food and energy, 12-month change | Underlying | BEA | `DPCCRG` | M | pct_change_12m; SD floor 0.25 | ~4 weeks | yes (mean 1.69, SD 0.17: floor applies) | Oct 2026 = 131.312 (3.3%) | public domain | `NipaDataM.txt (DPCCRG)` |
| Verified | CPI-U excluding food and energy | Underlying | BLS | `CUUR0000SA0L1E` | M | pct_change_12m | ~2 weeks | yes | Nov 2026 = 339.968 (2.9%) | public domain | `BLS API v2` |
| Verified | CPI-U services less energy services | Underlying | BLS | `CUUR0000SASLE` | M | pct_change_12m | ~2 weeks | yes | Nov 2026 = 450.945 | public domain | `BLS API v2` |
| Verified | CPI-U commodities less food and energy | Underlying | BLS | `CUUR0000SACL1E` | M | pct_change_12m | ~2 weeks | yes | Nov 2026 = 167.851 | public domain | `BLS API v2` |
| Verified | CPI-U shelter | Underlying | BLS | `CUUR0000SAH1` | M | pct_change_12m | ~2 weeks | yes | Nov 2026 = 433.960 | public domain | `BLS API v2` |
| Verified | CPI-U food at home | Essentials | BLS | `CUUR0000SAF11` | M | pct_change_12m | ~2 weeks | yes | Nov 2026 = 323.570 (3.1%) | public domain | `BLS API v2` |
| Verified | CPI-U food away from home | Essentials | BLS | `CUUR0000SEFV` | M | pct_change_12m | ~2 weeks | yes | Nov 2026 = 402.163 | public domain | `BLS API v2` |
| Verified | CPI-U energy | Essentials | BLS | `CUUR0000SA0E` | M | pct_change_12m | ~2 weeks | yes | Nov 2026 = 318.512 (13.9%) | public domain | `BLS API v2` |
| Verified | CPI-U gasoline (all types) | Essentials | BLS | `CUUR0000SETB01` | M | pct_change_12m | ~2 weeks | yes | Nov 2026 = 337.531 | public domain | `BLS API v2` |
| Verified | CPI-U electricity | Essentials | BLS | `CUUR0000SEHF01` | M | pct_change_12m | ~2 weeks | yes | Nov 2026 = 305.957 | public domain | `BLS API v2` |
| Verified | CPI-U rent of primary residence. Note: Also plotted on Money and housing | Essentials | BLS | `CUUR0000SEHA` | M | pct_change_12m | ~2 weeks | yes | Nov 2026 = 452.596 (3.0%) | public domain | `BLS API v2` |
| Verified | CPI-U medical care | Essentials | BLS | `CUUR0000SAM` | M | pct_change_12m | ~2 weeks | yes | Nov 2026 = 594.674 | public domain | `BLS API v2` |
| Verified | CPI-U used cars and trucks | Essentials | BLS | `CUUR0000SETA02` | M | pct_change_12m | ~2 weeks | yes | Nov 2026 = 177.193 | public domain | `BLS API v2` |
| Verified | PPI final demand (seasonally adjusted) | Pipeline | BLS | `WPSFD4` | M | pct_change_12m | ~2 weeks | yes | Nov 2026 = 159.731 | public domain | `BLS API v2` |
| Verified | PPI final demand less foods, energy and trade services | Pipeline | BLS | `WPUFD49116` | M | pct_change_12m | ~2 weeks | yes | Nov 2026 = 145.073 (4.9%) | public domain | `BLS API v2` |
| Verified | Import price index, all commodities | Pipeline | BLS | `EIUIR` | M | pct_change_12m | ~2 weeks | yes | Nov 2026 = 154.9 | public domain | `BLS API v2` |
| Verified | Expected inflation, next 12 months (median, University of Michigan) | Expectations | University of Michigan Surveys of Consumers | `PX_MD` | M | level | same month (preliminary mid-month, final end of month) | yes (from 1978) | not kept | Not shown: the University of Michigan's data agreement needs a licence for a website or dashboard (read 27 December 2026) | `https://www.sca.isr.umich.edu/files/tbmpx1px5.csv` |
| Verified | Expected inflation, 5 to 10 years (median, University of Michigan) | Expectations | University of Michigan Surveys of Consumers | `PX5_MD` | M | level | same month | yes | not kept | as umich_1y | `https://www.sca.isr.umich.edu/files/tbmpx1px5.csv` |
| Endpoint verified | Expected inflation, 1 year ahead (median, New York Fed SCE) | Expectations | Federal Reserve Bank of New York | `sheet 'Inflation expectations', median 1-year ahead` | M | level | ~2 weeks | yes (from June 2013) | workbook opened (1.3 MB); columns mapped at build | FRBNY SCE licence (sheet 'License'): royalty-free reuse and redistribution; attribution and disclaimer required; no FRBNY logo; no implied endorsement | `https://www.newyorkfed.org/medialibrary/interactives/sce/sce/downloads/data/frbny-sce-data.xlsx` |
| Endpoint verified | Expected inflation, 3 years ahead (median, New York Fed SCE) | Expectations | Federal Reserve Bank of New York | `sheet 'Inflation expectations', median 3-year ahead` | M | level | ~2 weeks | yes | as sce_1y | as sce_1y | `same workbook` |
| Derived | 5-year breakeven inflation (Treasury minus TIPS yield) | Expectations | PolicyEngine from Federal Reserve H.15 | `RIFLGFCY05_N.M minus RIFLGFCY05_XII_N.M (mnemonics to confirm in the zip)` | M | level | ~1 day | yes | H.15 10-year CSV read; 5-year and TIPS columns not read | public domain (Federal Reserve Board) | `https://www.federalreserve.gov/datadownload/Output.aspx?rel=H15&filetype=zip` |
| Verified | CPI-W (urban wage earners), 12-month change. Note: Social Security COLA input (Q3 average) | Who it hits | BLS | `CWUR0000SA0` | M | pct_change_12m | ~2 weeks | yes | Nov 2026 = 328.896 (3.6%) | public domain | `BLS API v2` |
| Verified | Chained CPI-U, 12-month change. Note: IRS indexing input | Who it hits | BLS | `SUUR0000SA0` | M | pct_change_12m | ~2 weeks (preliminary; final 10-12 months later) | yes | Nov 2026 = 186.308 (3.5%) | public domain | `BLS API v2` |
| Verified | CPI-U Northeast | Who it hits | BLS | `CUUR0100SA0` | M | pct_change_12m | ~2 weeks | yes | Nov 2026 = 352.733 | public domain | `BLS API v2` |
| Verified | CPI-U Midwest | Who it hits | BLS | `CUUR0200SA0` | M | pct_change_12m | ~2 weeks | yes | Nov 2026 = 313.276 | public domain | `BLS API v2` |
| Verified | CPI-U South | Who it hits | BLS | `CUUR0300SA0` | M | pct_change_12m | ~2 weeks | yes | Nov 2026 = 323.672 | public domain | `BLS API v2` |
| Verified | CPI-U West | Who it hits | BLS | `CUUR0400SA0` | M | pct_change_12m | ~2 weeks | yes | Nov 2026 = 355.670 | public domain | `BLS API v2` |
| **UNVERIFIED** | R-CPI-E, research index for Americans 62 and older. Note: v1.1; answers the common 'CPI-W understates older people's inflation' question on the COLA card | Who it hits | BLS | `-` | M | pct_change_12m | ~2 weeks | yes | not read | public domain | `www.bls.gov research file (403 to scripts)` |

### Jobs

| Status | Measure | Group | Publisher | Series ID | Freq | Transform | Typical lag | 2016-19 baseline | Latest seen (17 Dec 2026) | Licence | Endpoint |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Verified | Nonfarm payroll employment. Note: Annual benchmark revision each February | Employment | BLS | `CES0000000001` | M | pct_change_12m (heat map); change_1m and its 3-month average (card) | ~1 week (first Friday) | yes | Nov 2026 = 159,209k (-6k on the month; 3-month average +47k) | public domain | `BLS API v2` |
| Verified | Employment-population ratio, 25-54 | Employment | BLS | `LNS12300060` | M | level | ~1 week | yes | Nov 2026 = 80.7 | public domain | `BLS API v2` |
| Verified | Unemployment rate, 16+ (dial: jobs) | Unemployment | BLS | `LNS14000000` | M | level | ~1 week | yes (mean 4.20, SD 0.49) | Nov 2026 = 4.0 | public domain | `BLS API v2` |
| Verified | U-6: unemployed, marginally attached and part-time for economic reasons | Unemployment | BLS | `LNS13327709` | M | level | ~1 week | yes | Nov 2026 = 7.5 | public domain | `BLS API v2` |
| Verified | Unemployment rate, 16-24 | Unemployment | BLS | `LNS14024887` | M | level | ~1 week | yes | Nov 2026 = 9.3 | public domain | `BLS API v2` |
| Verified | Unemployment rate, Black or African American | Unemployment | BLS | `LNS14000006` | M | level | ~1 week | yes | Nov 2026 = 6.4 | public domain | `BLS API v2` |
| Verified | Unemployed 27 weeks or more, share of unemployed | Unemployment | BLS | `LNS13025703` | M | level | ~1 week | yes | Nov 2026 = 28.0 | public domain | `BLS API v2` |
| Verified | Unemployed, 16+ (thousands) | - | BLS | `LNS13000000` | M | level; denominator of openings per unemployed person | ~1 week | support series | Nov 2026 = 6,868k | public domain | `BLS API v2` |
| **UNVERIFIED** | Initial unemployment insurance claims (4-week average). Note: Retry from a GitHub runner with an identifying User-Agent; otherwise leave out in v1 | Unemployment | Department of Labor, ETA | `-` | W | pct_change_12m of 4-week average | 5 days (Thursday) | yes | not read | public domain | `https://oui.doleta.gov/unemploy/csv/ar539.csv (403 Access Denied to this script)` |
| Verified | Labor force participation rate, 16+ | Participation | BLS | `LNS11300000` | M | level | ~1 week | yes | Nov 2026 = 61.8 | public domain | `BLS API v2` |
| Verified | Labor force participation rate, 25-54 | Participation | BLS | `LNS11300060` | M | level | ~1 week | yes | Nov 2026 = 83.5 | public domain | `BLS API v2` |
| Verified | Part-time for economic reasons (thousands) | Participation | BLS | `LNS12032194` | M | pct_change_12m | ~1 week | yes | Nov 2026 = 4,456k | public domain | `BLS API v2` |
| Verified | Job openings (thousands) | Tightness | BLS | `JTS000000000000000JOL` | M | pct_change_12m | ~5 weeks | yes | Oct 2026 = 7,739k | public domain | `BLS API v2` |
| Verified | Job openings rate | Tightness | BLS | `JTS000000000000000JOR` | M | level | ~5 weeks | yes | Oct 2026 = 4.6 | public domain | `BLS API v2` |
| Verified | Quits rate | Tightness | BLS | `JTS000000000000000QUR` | M | level | ~5 weeks | yes | Oct 2026 = 2.1 | public domain | `BLS API v2` |
| Verified | Layoffs and discharges rate | Tightness | BLS | `JTS000000000000000LDR` | M | level | ~5 weeks | yes | Oct 2026 = 1.0 | public domain | `BLS API v2` |
| Derived | Job openings per unemployed person | Tightness | PolicyEngine from BLS | `JTS000000000000000JOL / LNS13000000` | M | ratio, same month | ~5 weeks | yes | Oct 2026 = 1.09 | public domain | `derived` |

### Pay and incomes

| Status | Measure | Group | Publisher | Series ID | Freq | Transform | Typical lag | 2016-19 baseline | Latest seen (17 Dec 2026) | Licence | Endpoint |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Verified | Average hourly earnings, all private employees | Earnings | BLS | `CES0500000003` | M | pct_change_12m | ~1 week | yes | Nov 2026 = $38.10 (3.0%) | public domain | `BLS API v2` |
| Verified | Average hourly earnings, production and nonsupervisory employees | Earnings | BLS | `CES0500000008` | M | pct_change_12m | ~1 week | yes | Nov 2026 = $32.86 | public domain | `BLS API v2` |
| Verified | Employment Cost Index, wages and salaries, private industry | Earnings | BLS | `CIU2020000000000I` | Q | pct_change_4q | ~4 weeks | yes | 2026 Q3 = 180.575 (3.1%) | public domain | `BLS API v2` |
| Verified | Employment Cost Index, total compensation, civilian workers | Earnings | BLS | `CIU1010000000000I` | Q | pct_change_4q | ~4 weeks | yes | 2026 Q3 = 178.738 | public domain | `BLS API v2` |
| **UNVERIFIED** | Atlanta Fed Wage Growth Tracker (3-month moving average of median wage growth). Note: v1.1 | Earnings | Federal Reserve Bank of Atlanta | `-` | M | level | ~2 weeks after CPS | yes | not read | Atlanta Fed terms not read | `atlantafed.org/research-and-data/data/wage-growth-tracker (xlsx link to resolve; two documented file paths returned 404)` |
| Verified | Median usual weekly earnings, full-time wage and salary workers | Earnings | BLS | `LEU0252881500` | Q | pct_change_4q | ~3 weeks | yes | 2026 Q3 = $1,232 | public domain | `BLS API v2` |
| Verified | Real average hourly earnings, all private employees (1982-84 dollars) (dial: pay). Note: No October 2025 value | Real pay | BLS | `CES0500000013` | M | pct_change_12m | ~2 weeks (with CPI) | yes (mean 0.93, SD 0.57) | Nov 2026 = $11.30 (-0.7%) | public domain | `BLS API v2` |
| Verified | Median usual weekly earnings, 1982-84 dollars | Real pay | BLS | `LEU0252881600` | Q | pct_change_4q | ~3 weeks | yes | 2026 Q3 = $367 | public domain | `BLS API v2` |
| Verified | Nonfarm business labor productivity, quarter on quarter at an annual rate | Productivity | BLS | `PRS85006092` | Q | level | ~5 weeks | yes | 2026 Q3 = 4.9 | public domain | `BLS API v2` |
| Verified | Nonfarm business unit labor costs, quarter on quarter at an annual rate | Productivity | BLS | `PRS85006112` | Q | level | ~5 weeks | yes | 2026 Q3 = -2.0 | public domain | `BLS API v2` |
| Verified | Real disposable personal income per person (chained 2017 dollars) | Household income | BEA | `A229RX` | M | pct_change_12m | ~4 weeks | yes | Oct 2026 = $53,790 (1.4%) | public domain | `NipaDataM.txt (A229RX)` |
| Verified | Personal saving rate | Household income | BEA | `A072RC` | M | level | ~4 weeks | yes | Oct 2026 = 4.1 | public domain | `NipaDataM.txt (A072RC)` |
| Derived | Federal minimum wage in today's dollars | - | PolicyEngine from policyengine-us and BLS | `7.25 / CUUR0000SA0` | M | real value; chart card only (no heat-map row: a frozen nominal level falls by construction) | ~2 weeks | n/a | $7.25 since 24 July 2009 (parameter path to confirm in policyengine-us) | public domain | `derived` |

### Growth and spending

| Status | Measure | Group | Publisher | Series ID | Freq | Transform | Typical lag | 2016-19 baseline | Latest seen (17 Dec 2026) | Licence | Endpoint |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Verified | Real GDP, quarter on quarter at an annual rate (dial: growth) | Output | BEA | `A191RL` | Q | level | ~4 weeks (advance), revised at 8 and 12 weeks | yes (mean 2.67, SD 1.07) | 2026 Q3 = 4.3 | public domain | `NipaDataQ.txt (A191RL)` |
| Verified | Real GDP, chained 2017 dollars | Output | BEA | `A191RX` | Q | pct_change_4q (heat map); level for the vintages chart | ~4 weeks | yes | 2026 Q3 = $24,665.2bn (2.3% on a year earlier) | public domain | `NipaDataQ.txt (A191RX)` |
| Verified | Real gross domestic income | Output | BEA | `A261RX` | Q | pct_change_4q | ~8 weeks | yes | 2026 Q3 = $24,793.7bn | public domain | `NipaDataQ.txt (A261RX)` |
| Verified | Real GDP per person | Output | BEA | `A939RX` | Q | pct_change_4q | ~4 weeks | yes | 2026 Q3 = $71,909 | public domain | `NipaDataQ.txt (A939RX)` |
| **UNVERIFIED** | Industrial production, total index | Output | Federal Reserve Board | `IP.B50001.S (mnemonic to confirm)` | M | pct_change_3m_on_3m | ~2 weeks | yes | G.17 zip not fetched (G.19 and H.8 zips were) | public domain (Federal Reserve Board) | `https://www.federalreserve.gov/datadownload/Output.aspx?rel=G17&filetype=zip` |
| Verified | Real personal consumption expenditures (monthly) | Spending | BEA | `DPCERX` | M | pct_change_3m_on_3m | ~4 weeks | yes | Oct 2026 = $17,003.0bn | public domain | `NipaDataM.txt (DPCERX)` |
| **needs_key** | Retail and food services sales (advance, seasonally adjusted) | Spending | Census Bureau | `category 44X72, data type SM` | M | pct_change_3m_on_3m (nominal; the card also shows it deflated by CPI-U goods) | ~2 weeks | yes | API answered 'Missing Key' | public domain | `https://api.census.gov/data/timeseries/eits/marts?get=cell_value,data_type_code,category_code,seasonally_adj,time_slot_id&time=from+2015&key=$CENSUS_API_KEY` |
| Endpoint verified | Real nonresidential fixed investment, quarter on quarter at an annual rate | Business | BEA | `A008RL` | Q | level | ~4 weeks | yes | code in SeriesRegister; value not read | public domain | `NipaDataQ.txt (A008RL)` |
| Endpoint verified | Real residential investment, quarter on quarter at an annual rate | Business | BEA | `A011RL` | Q | level | ~4 weeks | yes | code in SeriesRegister; value not read | public domain | `NipaDataQ.txt (A011RL)` |
| Verified | Business applications (seasonally adjusted) | Business | Census Bureau | `sa=A, naics_sector=TOTAL, series=BA_BA` | M | pct_change_12m | ~2 weeks | yes (from 2004) | Nov 2026 = 513,508 | public domain | `https://www.census.gov/econ/bfs/csv/bfs_monthly.csv` |
| Verified | High-propensity business applications (seasonally adjusted) | Business | Census Bureau | `sa=A, naics_sector=TOTAL, series=BA_HBA` | M | pct_change_12m | ~2 weeks | yes | Nov 2026 = 143,993 | public domain | `same file` |
| **UNVERIFIED** | Atlanta Fed GDPNow, current quarter | - | Federal Reserve Bank of Atlanta | `-` | irregular (6-7 updates a month) | level; a marked tick on the Growth dial in v1.1, no heat-map row (a model nowcast, not an outturn) | - | n/a | not read | Atlanta Fed terms not read | `atlantafed.org GDPNow workbook (path to resolve; the site moved)` |
| Verified | CBO economic projections (calendar, fiscal and quarterly) | Against the forecast | CBO | `real_gdp, cpiu_pct_change, unemployment_rate, pce_price_index_pct_change, noncyclical_rate_of_unemployment, potential GDP` | 2-3 a year | vintage x year matrix | - | n/a | vintages 2024-02, 2024-06, 2025-01, 2025-09, 2026-02. February 2026, calendar years 2026 and 2027: real GDP growth 2.4%, 1.9%; CPI-U 2.9%, 2.5%; PCE prices 2.7%, 2.4%; unemployment 4.6%, 4.5%; noncyclical unemployment 4.4% | public domain (17 USC 105), stated in the repo's LICENSE.md | `https://raw.githubusercontent.com/US-CBO/cbo-data/main/data/economic/economic_projections/calendar_2026-02.csv` |
| **UNVERIFIED** | CBO economic forecasts before 2024 (Economic Forecasting Record supplemental data) | Against the forecast | CBO | `-` | - | vintage x year matrix | - | n/a | not read. Neither US-CBO/cbo-data (full tree listed: economic_projections from 2024-02; historical_economic holds actuals; potential_gdp has 2019 vintages only) nor US-CBO/cbo-data-baseline-detail (program baselines) holds earlier economic vintages. The file's coverage and update pattern are unknown until it is opened | public domain | `cbo.gov (403 to scripts): download by hand into data_inputs/cbo/ with a sha256, as for the OBR files` |
| Verified | Survey of Professional Forecasters, median forecasts | Against the forecast | Federal Reserve Bank of Philadelphia | `sheets RGDP (level), CPI, CORECPI, PCE, COREPCE, UNEMP` | Q | vintage x quarter matrix | - | n/a | 234 survey rows, 1968 Q4 to 2026 Q4 (RGDP, UNEMP from 1968; CPI from 1981; PCE from 2007) | Philadelphia Fed terms not read | `https://www.philadelphiafed.org/-/media/frbp/assets/surveys-and-data/survey-of-professional-forecasters/historical-data/medianlevel.xlsx` |

### Money and housing

| Status | Measure | Group | Publisher | Series ID | Freq | Transform | Typical lag | 2016-19 baseline | Latest seen (17 Dec 2026) | Licence | Endpoint |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Endpoint verified | Effective federal funds rate (monthly average) | Rates | Federal Reserve Board | `RIFSPFF_N.M (mnemonic to confirm)` | M | level; heat map uses change_12m with SD floor 0.25 | ~1 day | yes (from 1954) | H.15 package CSV answered (10-year column) | public domain | `https://www.federalreserve.gov/datadownload/Output.aspx?rel=H15&filetype=zip` |
| Verified | FOMC target range and daily EFFR | - | Federal Reserve Bank of New York | `EFFR (targetRateFrom, targetRateTo)` | D | level; target range on the card and dial; daily EFFR as a cross-check on H.15 | next business day | yes (search.json returned 503 daily rows for 2015-16, first 2 Jan 2015, with the target range) | 16 Dec 2026: EFFR 4.14%, target range 4.00-4.25% | NY Fed terms of use (not read) | `https://markets.newyorkfed.org/api/rates/unsecured/effr/search.json?startDate=2015-01-01&endDate={today}` |
| Endpoint verified | 2-year Treasury yield (constant maturity, monthly average) | Rates | Federal Reserve Board | `RIFLGFCY02_N.M (mnemonic to confirm)` | M | level; change_12m in the heat map, SD floor 0.25 | ~1 day | yes | package reachable | public domain | `H.15 zip` |
| Verified | 10-year Treasury yield (constant maturity) | Rates | Federal Reserve Board | `RIFLGFCY10_N.B (daily); RIFLGFCY10_N.M (monthly)` | M | level; change_12m in the heat map | ~1 day | yes | 15 Dec 2026 = 4.84 | public domain | `H.15 zip` |
| Endpoint verified | 30-year fixed mortgage rate (weekly survey, monthly average) | Mortgages | Freddie Mac | `column 30-yr FRM` | W | level; change_12m in the heat map | same week (Thursday noon ET) | yes | workbook downloaded (219 KB); not parsed | Not shown: Freddie Mac's site terms bar republishing its data and automated collection without written consent (read 27 December 2026) | `https://www.freddiemac.com/pmms/docs/historicalweeklydata.xlsx` |
| Endpoint verified | 15-year fixed mortgage rate | Mortgages | Freddie Mac | `column 15-yr FRM` | W | level | same week | yes | as mort_30y | as mort_30y | `same workbook` |
| **UNVERIFIED** | Delinquency rate, residential real estate loans, all banks | Mortgages | Federal Reserve Board | `to map` | Q | level | ~8 weeks | yes | not fetched | public domain | `Output.aspx?rel=CHGDEL&filetype=zip` |
| Verified | Consumer credit outstanding (seasonally adjusted) | Credit | Federal Reserve Board | `DTCTL.M (total, SA)` | M | pct_change_12m | ~5 weeks | yes | Oct 2026 = $5,224.4bn | public domain | `https://www.federalreserve.gov/datadownload/Output.aspx?rel=G19&filetype=zip (G19_data.xml)` |
| Verified | Interest rate on credit card plans, accounts assessed interest | Credit | Federal Reserve Board | `RIFSPBCICCI_N.M` | Q | level | ~5 weeks (published in the second month of each quarter) | yes | Aug 2026 = 22.36% | public domain | `G.19 zip` |
| Verified | Loans and leases in bank credit, all commercial banks | Credit | Federal Reserve Board | `B1020NCBAM (SA, monthly)` | M | pct_change_12m | ~1 week | yes | Nov 2026 = $14,276.9bn | public domain | `https://www.federalreserve.gov/datadownload/Output.aspx?rel=H8&filetype=zip (H8_data.xml)` |
| Verified | FHFA house price index, purchase-only, United States (seasonally adjusted) | Housing | FHFA | `traditional, purchase-only, monthly, USA` | M | pct_change_12m | ~8 weeks | yes | Sep 2026 = 444.44 (SA) | public domain (FHFA) | `https://www.fhfa.gov/hpi/download/monthly/hpi_master.csv` |
| **needs_key** | Housing starts, total (seasonally adjusted annual rate) | Housing | Census Bureau | `to map` | M | pct_change_12m of 3-month average | ~2.5 weeks | yes | not fetched | public domain | `api.census.gov/data/timeseries/eits/resconst (key)` |
| **needs_key** | New single-family home sales (seasonally adjusted annual rate) | Housing | Census Bureau | `to map` | M | pct_change_12m of 3-month average | ~4 weeks | yes | not fetched | public domain | `api.census.gov/data/timeseries/eits/ressales (key)` |

### Public finances

| Status | Measure | Group | Publisher | Series ID | Freq | Transform | Typical lag | 2016-19 baseline | Latest seen (17 Dec 2026) | Licence | Endpoint |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Endpoint verified | Nominal GDP (seasonally adjusted at annual rates) | - | BEA | `A191RC` | Q | denominator: 12-month GDP = mean of the last four quarterly SAAR values | ~4 weeks | support series | code in SeriesRegister; value not read | public domain | `NipaDataQ.txt (A191RC)` |
| Endpoint verified | Federal deficit, monthly (Monthly Treasury Statement) | Deficit | Treasury, Bureau of the Fiscal Service | `current_month_dfct_sur_amt` | M | fytd_sum (card); heat map rolling_12m_sum_pct_gdp_saar | 8th business day of the next month, 2 pm ET | yes | table dated 30 Nov 2026 answered. Rows mix fiscal years, so months are mapped by record_fiscal_year and parent_id at build, and the sign convention is checked then. The API's first record is 31 Mar 2015 (FY2015 months from October 2014), enough for the 2016-19 baseline; earlier outturn comes from CBO actuals | public domain | `https://api.fiscaldata.treasury.gov/services/api/fiscal_service/v1/accounting/mts/mts_table_1` |
| Endpoint verified | Federal receipts, monthly | Receipts | Treasury | `current_month_gross_rcpt_amt` | M | rolling_12m_sum_pct_gdp_saar | 8th business day | yes | as deficit | public domain | `mts_table_1` |
| Endpoint verified | Federal outlays, monthly | Deficit | Treasury | `current_month_gross_outly_amt` | M | rolling_12m_sum_pct_gdp_saar | 8th business day | yes | as deficit | public domain | `mts_table_1` |
| Derived | Deficit so far this fiscal year | Deficit | PolicyEngine from Treasury | `sum from October` | M | fytd_sum against the same months last year | 8th business day | n/a (card only) | derived | public domain | `derived` |
| Endpoint verified | Individual income tax receipts | Receipts | Treasury | `line to map` | M | rolling_12m_sum_pct_gdp_saar | 8th business day | yes | table answered (record 30 Nov 2026) | public domain | `https://api.fiscaldata.treasury.gov/services/api/fiscal_service/v1/accounting/mts/mts_table_4` |
| Endpoint verified | Corporation income tax receipts | Receipts | Treasury | `line to map` | M | rolling_12m_sum_pct_gdp_saar | 8th business day | yes | as rcpt_individual | public domain | `mts_table_4` |
| Endpoint verified | Customs duties | Receipts | Treasury | `line to map` | M | rolling_12m_sum_pct_gdp_saar | 8th business day | yes | as rcpt_individual | public domain | `mts_table_4` |
| Verified | Debt held by the public, share of GDP | Debt | Treasury | `debt_held_public_amt (month-end)` | D | debt_pct_gdp_saar: month-end stock / 12-month nominal GDP (mean of four SAAR quarters) | next business day | yes (from 1 Apr 1993, verified) | 15 Dec 2026 = $33,092.3bn (total public debt $40,888.8bn) | public domain | `https://api.fiscaldata.treasury.gov/services/api/fiscal_service/v2/accounting/od/debt_to_penny` |
| Verified | Interest expense on Treasury securities held by the public. Note: Gross interest on public issues, not CBO's net interest; the card says so | Interest | Treasury | `month_expense_amt, public issues` | M | rolling_12m_sum_pct_gdp_saar | ~2 weeks | yes | Nov 2026 rows read (accrued interest on notes $45.0bn in the month) | public domain | `https://api.fiscaldata.treasury.gov/services/api/fiscal_service/v2/accounting/od/interest_expense` |
| **UNVERIFIED** | Net interest outlays (budget function 900). Note: Matches CBO's net interest definition; preferred if the line maps | Interest | Treasury | `line to map` | M | rolling_12m_sum_pct_gdp_saar | 8th business day | yes | table 9 not fetched | public domain | `mts_table_9` |
| Verified | Average interest rate on marketable Treasury debt | Interest | Treasury | `security_type_desc = Marketable, Total Marketable` | M | level; change_12m in the heat map | ~1 week | yes | Nov 2026: total marketable 3.625% (bills 4.101%) | public domain | `https://api.fiscaldata.treasury.gov/services/api/fiscal_service/v2/accounting/od/avg_interest_rates` |
| Verified | CBO baseline projections of deficit, debt, revenues and outlays, every baseline since 1982 | Against the forecast | CBO | `component=deficit, category=Total` | 2-3 a year | vintage x fiscal-year matrix | - | n/a | 117 baseline dates, Feb 1982 to Feb 2026; Feb 2026 deficit FY2026 $1,859.2bn, FY2027 $1,883.3bn; last commit 14 Dec 2026 | US government work (CBO); repo licence file to read at build | `https://raw.githubusercontent.com/US-CBO/eval-projections/main/input_data/baselines.csv` |

### Households inputs

| Status | Measure | Group | Publisher | Series ID | Freq | Transform | Typical lag | 2016-19 baseline | Latest seen (17 Dec 2026) | Licence | Endpoint |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Derived | CPI-W third-quarter averages behind each COLA | Social Security | PolicyEngine from BLS; checked against policyengine-us | `Q3 mean` | A | COLA = Q3 mean / previous COLA year's Q3 mean - 1, rounded to 0.1% | with September CPI (mid-October) | n/a | Q3 2025 = 317.265; Q3 2026 = 328.746 (BLS API and policyengine-us agree): 2027 COLA = 3.6% | public domain | `derived` |
| Verified | HHS poverty guidelines | Benefits and tax indexing | HHS ASPE | `/{year}/us/{household size}` | A | level | January | n/a | 2026, 4 people, 48 states and DC = $33,000 (policyengine-us first person $15,960) | public domain | `https://aspe.hhs.gov/topics/poverty-economic-mobility/poverty-guidelines/api/2026/us/4` |

### Release calendars

| Status | Measure | Group | Publisher | Series ID | Freq | Transform | Typical lag | 2016-19 baseline | Latest seen (17 Dec 2026) | Licence | Endpoint |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Verified | Census economic indicator calendar | Calendar | Census Bureau | `ids like A202701150830 (date and ET time)` | D | list | - | n/a | Retail sales (December) 15 Jan 2027 8:30 AM; housing starts 20 Jan 2027 8:30 AM | public domain | `https://www.census.gov/economic-indicators/calendar-listview.html` |
| Verified | FOMC meeting calendar | Calendar | Federal Reserve Board | `-` | A | list | - | n/a | 2027 meetings listed (first: 26-27 January); asterisked meetings carry a Summary of Economic Projections | public domain | `https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm` |
| Endpoint verified | BEA release schedule | Calendar | BEA | `-` | A | list | - | n/a | schedule page answered (200); rows not parsed | public domain | `https://www.bea.gov/news/schedule/full` |
| **UNVERIFIED** | BLS release schedule. Note: Fallback: hand-entered 2027 dates in pipeline/config/us/release_dates.yaml | Calendar | BLS | `-` | A | list | - | n/a | not read | public domain | `https://www.bls.gov/schedule/news_release/bls.ics (403 without a contact User-Agent)` |

Counts: 108 sources. Verified 75, endpoint verified 16, derived 5, needs a free key 3, UNVERIFIED 9.

## 10. Public finances against CBO

`public/data/us/forecast_comparison.json` has the same shape as the UK's `obr_comparison.json`, with CBO as the forecaster. Its rows:

- CPI-U inflation, unemployment and real GDP growth against CBO's projection for the year (`cbo-data` economic projections);
- the deficit so far this fiscal year against CBO's full-year projection (`cbo-data` `ten_year_budget/annual_fy_2026-02.csv`) and against the same months last year.

CBO's Monthly Budget Review is a PDF on cbo.gov, which blocks scripts, so there is no machine-readable monthly CBO path. As on the UK card, a part-year is not presented as a share of the full year.

The heat map scores receipts, outlays, the deficit and interest as rolling 12-month sums over 12-month GDP. 12-month GDP is the mean of four quarterly values at annual rates, not their sum (section 3).

## 11. Release calendar and refresh schedule

**Next-release rows sit in each tab**, as decided for the UK ("Only in each part"). Sources:

| Publisher | Releases | Time (ET) | Machine-readable source | Status |
|---|---|---|---|---|
| BLS | CPI, jobs report, JOLTS, PPI, Real Earnings, ECI, productivity | 8:30 (JOLTS 10:00) | `bls.ics` returns 403 without a contact in the User-Agent. Fallback: the year's dates entered by hand | UNVERIFIED |
| BEA | GDP, personal income and outlays (PCE) | 8:30 | `bea.gov/news/schedule/full` (HTML; answered) | Endpoint verified |
| Census | Retail sales, housing starts, new home sales, business applications | 8:30 or 10:00 | `census.gov/economic-indicators/calendar-listview.html`. Each row's id encodes date and time, e.g. `A202701150830` = retail sales, 15 Jan 2027, 8:30 | Verified |
| Federal Reserve | FOMC statement 2:00 pm (projections at four meetings); H.15 daily about 4:15 pm; H.8 Fridays 4:15 pm; G.19 fifth business day 3:00 pm; G.17 mid-month 9:15 am | various | `fomccalendars.htm` (answered; lists the 2027 meetings); fixed rules for the rest | Verified |
| Treasury | Monthly Treasury Statement: 8th business day, 2:00 pm; Debt to the Penny daily | 14:00 | Rule. Fiscal Data's calendar API path returned 404 | Derived |
| Others | Michigan (preliminary 2nd Friday, final last Friday, 10:00); NY Fed SCE (about the 2nd week, 11:00); FHFA (last Tuesday, 9:00); Freddie Mac (Thursday, noon); DOL claims (Thursday 8:30) | various | Rules entered by hand | Derived |
| Entered by hand | SSA COLA (October, with September CPI); IRS Revenue Procedure (October-November); USDA SNAP (August notice, effective 1 October); HHS poverty guidelines (January); CBO Budget and Economic Outlook (January-February) | — | `pipeline/config/us/release_dates.yaml`, with "no date announced" notes as for the OBR | Derived |

### How the data updates (decided by Vahid, 17 December 2026)

*Built on 18 December 2026 (branch `us-refresh`). This section describes the built version.*

**The US uses the UK's mechanism, in the same workflow.** That workflow is `refresh-data.yml`, under PLAN.md decision 7 of 17 December 2026. It runs in two jobs.

1. **The gate.** `pipeline/country_diagnostic_data/due.py` uses the standard library only. For each scheduled firing, it decides whether a refresh is due.
2. **The refresh.** It fetches, builds and runs every check in the job: data-only, schema, sanity bounds and stale data. If all pass, it commits straight to `main` with `GITHUB_TOKEN`. There is no pull request, no auto-merge and no GitHub App. Vercel redeploys on the push.

On failure:

- A failed check pushes nothing and opens or updates the "Data refresh blocked" issue.
- A release still missing 24 hours after it came out opens "Data not updated after release".
- A run whose only change is the "checked" stamp commits only if it is the first run of the day.

Both countries share the concurrency group `data-refresh`, so two runs never push at once. The gate is inside the group too, so it never decides from files that a running refresh is about to change.

**Cron.** GitHub runs cron in UTC. Following the UK, each local run time has one cron entry that lists both UTC hours, one for winter and one for summer. The gate drops the firing that is out of season or not needed. US Eastern time is UTC−5 from early November to mid-March and UTC−4 otherwise. Minutes avoid :00, when GitHub delays schedules most.

| US run (ET) | Catches | Cron (UTC) |
|---|---|---|
| 06:40 every day (daily check) | A full US fetch once a day: late or unscheduled releases, revisions, and the daily and weekly sources (H.15, H.8, Debt to the Penny, Freddie Mac, jobless claims). These enter as completed-month values and are not tracked releases. The FOMC target range comes from the New York Fed's daily effective-rate file, so a change shows once the first rate under the new range is published, one or two business days after the decision | `40 10,11 * * *` |
| 08:45 weekdays | 8:30 releases from BLS, BEA and Census | `45 12,13 * * 1-5` |
| 10:20 weekdays | JOLTS and Census at 10:00, Michigan, FHFA, industrial production | `20 14,15 * * 1-5` |
| 14:20 weekdays | Monthly Treasury Statement and FOMC statement (2:00 pm), SCE. G.19 (3:00 pm) is caught by the second firing at 15:20 in summer, or by the next morning's daily check in winter | `20 18,19 * * 1-5` |

The eight UK entries stay as they are: `20 6,7 * * *` (the daily check), and `5 6,7`, `30 6,7`, `0 8,9`, `35 8,9`, `0 9,10`, `0 11,12` and `0 12,13` on weekdays. No US entry repeats a UK one, so the firing's schedule string tells the gate which country it is for.

**What changes in the workflow and gate:**

- **Slot table.** `due.py` maps each cron string to a country, a time zone and a kind (daily or release). The UK rows reproduce today's logic, so the UK's gate tests keep passing.
- **Per-country files.** Release slots read `public/data/<country>/calendar.json`. Times in that file are in its own time zone: Europe/London for the UK (the default when none is given) and America/New_York for the US. The "first of the day" rule reads that country's manifest and uses its local date.
- **Manual runs** gain a country choice (uk, us or both). The default is uk.
- **One job per country.** The gate returns the list of countries due. The refresh job runs once for each: one for a scheduled run, or the UK and then the US for a manual run with "both". The second starts from the `main` that the first left.
- **US commands.** A US run calls `us-build`, then `build --country us` (CBO's files), then `us-households`, and checks with `us-validate`. `us-build` comes first because it writes the manifest that the CBO build adds its `public_finances` block to. Only `refresh-commit` takes `--country`.
- **Secrets and variables** reach only the fetch step: `CENSUS_API_KEY` and `BLS_API_KEY` (secrets), and `CONTACT_EMAIL` (a variable).
- **Unchanged lines:** `git add public/data` and the data-only check (nothing outside `public/data/` may change) already cover `public/data/us/`.
- **Commits and issues:**
  - US commits say "Data update (US): …", or "Data check (US) <date>: no new data". The UK message is unchanged.
  - The US opens its own issues: "US data refresh blocked" and "US data not updated after release", and "US stale data sources". The UK titles are unchanged. Issues are matched on their whole title, because a search for "Data refresh blocked" also finds the US one.
- **What counts as new US data.** A US file whose values are the same as on `main` is not new data, even if its run stamp or its release dates moved. Such a run commits only as the first of the day. A source that starts or stops failing does count, so the page can say so.
- **Releases that are not tracked** never start a run or raise the 24-hour alert: retail sales while `CENSUS_API_KEY` is missing, and the dates entered by hand. Business formation is tracked, because its file needs no key. BEA's "GDP by county" and "by state" releases are left out of the calendar: they move no national series.

**What a failed source does.** It blocks nothing. Its series keep their committed values with the status `failed` ("Latest fetch failed; showing the last values fetched" on the page), and the run lists them in "US stale data sources". The same holds for:

- **CBO and SPF forecasts:** the committed forecast files and the dials' CBO markers stay. If GitHub's API refuses to list CBO's files, the run uses the forecasts already held.
- **A release calendar:** its releases stay from the last calendar, and the check warns instead of failing.
- **The Households tab's BLS price files, and the poverty guidelines:** the committed file or rows stay. GitHub's runners have no `policyengine-us`, so every run there keeps the committed PolicyEngine amounts. Someone refreshes them by hand with `PE_US_PYTHON` set.

**Published amounts.** `pipeline/config/us/published_amounts.yaml` holds the figures the IRS, SSA and USDA have published, read by hand, each with its source. They win over `policyengine-us` on every run, with or without the model, and `us-validate` warns where the two differ. An amount not listed falls back to the model and is marked as not published. SNAP's source is Pennsylvania's agency, because USDA's pages refuse scripts. The example family's rows must add up to its net income, so a benefit missing from the list fails the check.

The family and the model's amounts come from `policyengine-us` 2.238.11, the first version used here that has the published 2027 amounts, under `policyengine` 6.28.3. That release pins `policyengine-us` 2.2.3, so the pair is installed by hand (`pipeline/README.md`).

An observation's `label` is a period's name or empty, never a note: the page prints it as the period. Notes go in the series' `notes`.

A release counts as "in the dashboard" only when the observations changed after it came out, so a failed fetch never marks one as held. `us-validate` stops the push if a series, a heat-map row, a dial, a forecast file or a Households table loses data it had on `main`.

**What one country's failure does to the other:**

- A US run that fails a check pushes nothing and touches no UK file.
- One deployment builds both pages, so a commit for either country redeploys both. If a build fails, the previous production deployment stays live. The checks run before every push, so bad data should not reach a build.
- GitHub keeps only one waiting run per concurrency group and cancels an older waiting run when a newer one queues. The UK and US slots are spaced so that three runs rarely meet. A cancelled release run is retried at the next slot, or flagged by the 24-hour alert.

**Load.** The registry now has 118 BLS series, so each run makes 5 BLS queries without a key, or 3 with one. On a normal day the gate lets one to four US runs through: 5 to 20 queries, under the keyless limit of 25. On a late-release day it can let seven through: 35 queries without a key, over the limit, or 21 with one, far under 500. BLS counts keyless queries by network address, and GitHub's runners share theirs, so the quota can run out sooner. When it does, the series already answered are kept (the headline ones are asked for first) and the rest show their last values. BEA's two flat files (about 72 MB) are downloaded on every run: the runners keep no cache.

## 12. Build order after the UK pass lands

Nothing below starts until the UK pass now in progress is on `main`. That pass covers the agents editing `src/`, `pipeline/`, `.github/`, `public/data/`, `schemas/`, `PLAN.md` and `plan.yaml`. The order is: the shared refactor first, with the UK unchanged; then the US backend; then the frontend switch.

### Phase 1: shared refactor, UK byte-identical (6.5 days, one at a time)

Nothing changes for UK readers in this phase. The UK data must be byte-identical (renames only), and the page identical except its script and style addresses (section 2, "Tests that the UK is unchanged").

| Step | What | Days |
|---|---|---|
| 1a | **Pipeline.** `--country`, default `uk`. `git mv` `pipeline/config/*` to `pipeline/config/uk/` and `public/data/*` to `public/data/uk/`. Tab and group lists move into `series.yaml`. Schema enums and optional fields (`dials.secondary`, `calendar.timezone`, `skipped_no_key`). The forecaster plug-in. The User-Agent from `CONTACT_EMAIL`. A slot table in `due.py` with only the UK rows. The workflow passes `--country uk` and the new sparse-checkout paths | 2 |
| 1b | **Frontend.** Drop `basePath`; add `assetPrefix` and the two zone rewrites. `src/app/[country]/` layout and page, with only `uk` enabled. Move the icon. Add `CountryProvider` and `useCountry()`, which supply the base path, tabs, dials and formats. Add `src/countries/uk/` | 3 |
| 1c | **Test harness.** The UK address-list script and the Playwright comparison, run against production and the preview | 1 |
| 1d | **Ship.** Host route for `/_zones/country-diagnostic`, plus `/uk/economy` if missing (Vahid's go-ahead). Then merge 1a and 1b with the refresh paused, verify, and keep Instant Rollback ready (section 2) | 0.5 |

### Phase 2: US backend (17 days; the US page is not served yet)

| Step | What | Days |
|---|---|---|
| 2.1 | US registry (`pipeline/config/us/series.yaml`) from `plan-us.yaml`; US schemas for households and frozen thresholds | 1 |
| 2.2 | A manual smoke-fetch workflow on GitHub's runners with `CONTACT_EMAIL` set. It tries every endpoint, including www.bls.gov and the Labor Department with the contact User-Agent. Re-plan whatever the runners cannot reach | 0.5 |
| 2.3 | **Fetchers.** BLS: v2 with `BLS_API_KEY`, otherwise v1 with the two-year window. BEA flat files, Fed zips, the NY Fed API, Treasury, FHFA and Census business applications. The Census API behind `CENSUS_API_KEY`, skipped cleanly without it. Michigan, the SCE and Freddie Mac | 4 |
| 2.4 | US series files, heat maps and dials, including the Prices dial's CPI-U marker; the October 2025 gap; standard-deviation floors; the annual-rate GDP transforms | 2 |
| 2.5 | **Forecast vintages.** `cbo.py` (both CBO repos) as the default, `spf.py` for the toggle, and the hand-downloaded CBO history if it can be obtained | 2.5 |
| 2.6 | **Households.** COLA tracker, indexing cards, and the Columbus example family | 3 |
| 2.7 | Frozen-thresholds microsimulation, against thresholds raised with CPI-U since each was set | 2 |
| 2.8 | **US release calendar** in Eastern time: parsers for Census, BEA and the FOMC, and the BLS calendar if the contact unlocks it (otherwise the hand list). Add the US rows in `due.py`, the four US cron entries and the US issue titles. From here, US data commits to `main` in `public/data/us/` | 2 |

Steps 2.3-2.4, 2.5 and 2.6-2.7 can run as three agents in parallel.

### Phase 3: frontend switch and US launch (8 days)

| Step | What | Days |
|---|---|---|
| 3.1 | `src/countries/us/`: tabs, dials, glossary, menu and formats. Chart cards for tabs 1-6 (new: payroll bars, minimum wage, receipts by source). The dial's second marker, the forecaster toggle and the US Households cards | 4 |
| 3.2 | Enable `us` in the route list and add its two cache rules in `vercel.json`. Add the UK \| US switch in both title bands, `hreflang` and the `country_switch` event. On the preview, the UK address list must still pass; the switch and `hreflang` are the only expected UK differences | 1.5 |
| 3.3 | Sources and methods, copy review by the neutrality reviewer, and the design, architecture and multizone validators | 2 |
| 3.4 | **Launch,** each item with Vahid's go-ahead: merge 3.2, then add the `/us/economy` host route and the US `apps.json` entry | 0.5 |

**Total: about 31.5 working days for one person** (phase 1, 6.5; phase 2, 17; phase 3, 8). With three agents in parallel in phase 2, it takes about 13-15 calendar days. The earlier estimate of 25 days rose because one deployment means the country comes from the address. Every module that used the build-time base path or the UK tab list must read it from the page instead, and the SPF toggle moved into v1.

## 13. Risks

- **The October 2025 gap** and any future shutdown (section 5).
- **Access.** www.bls.gov, cbo.gov, ssa.gov and the Labor Department's claims file blocked anonymous scripts from this Mac, and FRED timed out. GitHub's runners and the contact User-Agent may fare better or worse; step 2.2 finds out.
- **Census key.** Until Vahid adds `CENSUS_API_KEY`, retail sales, housing starts and new home sales show "Not yet available". They are skipped cleanly and open no issue.
- **Shared deployment.** A commit for either country redeploys both pages. A failed build blocks both until fixed, while the previous deployment stays live. The checks run before every push, so bad data should not reach a build.
- **Early exposure.** From step 2.8, each US data commit redeploys the live UK page, because one deployment builds both. The US data files can be fetched on `country-diagnostic.vercel.app` before the launch, though the US page itself returns 404 until step 3.2.
- **Phase 1 touches the live UK zone.** Its basePath goes and its scripts move under `/_zones/country-diagnostic`. Mitigations: the address list, the rendered-page comparison, the host route first, and Instant Rollback.
- **Shared concurrency group.** GitHub keeps one waiting run per group, so a third queued run cancels an older waiting one. The next slot or the 24-hour alert catches a miss.
- **Licences.** Four publishers' terms are unread (section 9). The SPF toggle is now in v1, so the Philadelphia Fed's terms must be read before launch.
- **Revisions.** BEA's annual update each September, the payroll benchmark each February, CPI seasonal factors each February, and chained CPI-U final values 10-12 months after first print. The UK's revision thresholds apply.
- **Small baseline standard deviations.** These give extreme scores (core PCE: 0.17). The floor and the 3 SD colour clamp handle the colour, and the UK's rule already tolerates extremes that persist.
- **Two fiscal-year conventions.** FY2027 and 2026-27 appear in shared components, which must label each clearly.

## 14. Decisions

**Decided by Vahid, 17 December 2026:**

1. **Routing:** one deployment, the existing `country-diagnostic` project, serves `/uk/economy` and `/us/economy` as a root-served multizone app (section 2).
2. **Prices dial:** a PCE needle against the 2% goal and a CPI-U marker, each with its own date; both are in the heat map (section 6).
3. **Keys:**
   - Vahid registers a free Census key, stored as the secret `CENSUS_API_KEY`. Without it, the pipeline skips the three Census API series cleanly.
   - The contact address comes from the repo variable `CONTACT_EMAIL` and is never hard-coded.
   - `BLS_API_KEY` is an optional secret. Without it, BLS falls back to the two-year window (section 9).
4. **Forecast vintages:** CBO by default, with the Survey of Professional Forecasters as a toggle in v1 (section 7).
5. **Updates:** the UK's mechanism (checks in the job, then a commit straight to `main`), in the same workflow and concurrency group (section 11).

6. **Example family:** the Columbus family as proposed: a married couple with children aged 5 and 8, one earner on $30,000 a year, renting for $1,200 a month in Columbus, Ohio (section 8).
7. **Frozen-thresholds counterfactual:** each threshold rises with CPI-U from the year it was set: Social Security taxation from 1984 and 1994, and the NIIT and Additional Medicare tax from 2013 (section 8).

No decision for Vahid is left open; the smaller questions are below.

## 15. Other open questions

- **Growth dial:** quarter on quarter at an annual rate (recommended) or the 4-quarter change?
- **Pay dial:** real average hourly earnings (recommended), or the Atlanta Fed tracker once its file resolves?
- **Downloads:** may Philadelphia Fed series go in the all-data downloads before their terms are read?
- **Launch order:** ship the US only after the UK page is stable in production?
- **Listing:** should the US page appear in policyengine.org's US Research listing?

