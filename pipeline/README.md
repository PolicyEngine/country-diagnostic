# UK economy tracker: data pipeline

Python package `country_diagnostic_data` (source in `pipeline/`). It fetches
public statistics, builds `public/data/`, and runs the checks the scheduled
refresh (`.github/workflows/refresh-data.yml`) passes before it commits the data
straight to `main`. The page reads only the committed files in
`public/data/`; nothing is fetched in the browser.

```sh
uv sync --locked --extra households   # households extra: policyengine[uk]
make data          # fetch + build public/data, then households.json
make data-check    # schema, sanity-bounds, stale-data
make test-python   # ruff + pytest (fixtures only, no network)
```

## Commands

| Command | What it does |
|---|---|
| `country-diagnostic-data fetch` | Download every source into `pipeline/.cache/` (not committed) and print a status table |
| `country-diagnostic-data build` | Fetch (a cache younger than 3 hours is reused) and write `public/data/` |
| `country-diagnostic-data households` | Benefit uprating and triple lock (`policyengine[uk]`) -> `households.json` |
| `country-diagnostic-data validate` | `--check schema`, `sanity-bounds`, `stale-data`, `data-only` |
| `country-diagnostic-data refresh-commit` | What a refresh changed (`kind`: data, checked or none) and its commit message, for the refresh workflow (`--country us` for the US) |
| `PYTHONPATH=pipeline python3 -m country_diagnostic_data.due "<cron>"` | Whether a scheduled refresh slot should run, and for which country (standard library only; the workflow's gate) |
| `country-diagnostic-data us-build` | US: fetch every source and write `public/data/us/`. Run it before the next two |
| `country-diagnostic-data build --country us` | US: CBO's budget files (`vintages/deficit*.json`, `cbo_baseline_changes.json`) and the manifest's `public_finances` block |
| `country-diagnostic-data us-households` | US: `households.json` and `frozen_thresholds.json`. Without `policyengine-us` (or `PE_US_PYTHON`) the committed PolicyEngine amounts stay |
| `country-diagnostic-data reviews` | Hand-entered release dates and amounts due for another look, and whether CBO's repos have moved (`review-due.yml`, Mondays) |
| `country-diagnostic-data us-validate` | The US checks. `stale-data` also fails if a file lost data it had on the base ref |

`--offline` uses the cache only; `--only cpi,unemp_rate` limits a run;
`--today YYYY-MM-DD` freezes the clock.

## Where things are

- `pipeline/config/series.yaml`: the series registry, one entry per series,
  with the plan id it serves. Every one of plan.yaml's 81 sources is either a
  series here or listed under `excluded:` with the reason.
- `pipeline/config/release_dates.yaml`: Bank of England MPC dates (and OBR
  dates once announced), each with its source page. ONS dates come from the
  ONS release calendar API on each run.
- `pipeline/config/households.yaml`: DWP 2027-28 rates, the Universal Credit
  Act 2025 uplifts, the April 2022 triple-lock exception, the example family and
  the other example households (with the published rates they use).
- `pipeline/config/acknowledged_flags.yaml`: review flags a person has checked.
- `data_inputs/obr/`: OBR workbooks, downloaded by hand (see its README).
- `schemas/`: JSON Schema (2020-12) for every file in `public/data/`.

## Rules worth knowing

- **ONS series are pinned to a dataset.** The fetcher refuses a series whose
  `description.datasetId` differs from the registry (stale twins exist, such as
  BCJD in LMS).
- **Periods** keep the publisher's own label. Labour Force Survey values are
  dated by ONS by the middle month of their 3 months (`2026-08` labelled
  `2026 JUL-SEP`); in the heat map they sit under the window's last month.
- **Baseline**: 2016-01 to 2019-12 by default; 2015-19 and 2010-19 are written
  too (`baselines` on each heat-map row). Sample SD (ddof 1), at least 24
  monthly or 8 quarterly transformed observations, else the row is printed but
  not coloured ("No pre-2020 baseline"). A series starting inside the window
  is flagged "Short baseline: YYYY-19".
- **First-published values** of September CPI (D7G7) and May-July earnings
  growth (KAC3, dated July) are looked up in ONS's `previous/vN` snapshots and
  stored in the series files, so later runs do not look them up again. ONS
  keeps snapshots from December 2015; earlier periods use the current value.
- **Files change only when the data change**: each JSON file carries a
  `content_hash` that leaves out run timestamps; the Excel and CSV downloads
  are byte-for-byte reproducible. `manifest.updated` moves only when data moved.
- **Review flags** (in `manifest.flags`) block the refresh until acknowledged:
  a latest |z| above 6 when none of the previous 12 observations was, a jump
  above 5 baseline SDs of monthly changes, a revision above 0.3 pp (rates) or
  1% (levels) to an observation more than 3 months old, and the D7G7/D7BT and
  KAC3/KAB9 consistency checks. Hard bounds apply to values from 2010 on.

## The US refresh

The same workflow refreshes both countries (PLAN-US.md section 11). `due.py`
holds one table of cron lines, each with its country; `test_us_refresh.py`
checks that it matches the workflow's list and that each slot keeps its local
time through the weeks when only one country has changed its clocks.

- It runs without any key or contact address. `CENSUS_API_KEY` (a secret) adds
  retail sales, `BLS_API_KEY` (a secret) lifts the BLS limit from 25 queries a
  day to 500, and `CONTACT_EMAIL` (a variable) goes into the User-Agent. Only
  the US fetch step sees them.
- A US source that fails keeps its committed data, is marked `failed` and is
  listed in the "US stale data sources" issue. It does not stop the run.
- `fetched_at` in a US series file is when its observations last changed, which
  is how the calendar decides that a release is in the dashboard.

- To refresh the PolicyEngine amounts on the Households tab, install the US model
  apart from this environment (`policyengine` pins an older `policyengine-us`,
  hence the two steps) and point the command at it. Update
  `config/us/published_amounts.yaml` first if the IRS, SSA or USDA has published.

  ```
  uv venv --python 3.13 /tmp/pe-us && uv pip install --python /tmp/pe-us/bin/python policyengine-us==2.238.11 pydantic
  uv pip install --python /tmp/pe-us/bin/python --no-deps policyengine==6.28.3
  PE_US_PYTHON=/tmp/pe-us/bin/python uv run country-diagnostic-data us-households
  ```

## Fiscal drag (not run)

`modal_fiscal_drag.py` is the Modal job for the fiscal-drag card. It is not
deployed or run; `fiscal_drag.json` says `"status": "pending"` until it is.
