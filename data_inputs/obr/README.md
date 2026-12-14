# OBR files (downloaded by hand)

obr.uk sits behind a Cloudflare browser check, so scripts cannot download its
files (a fetch on 14 December 2026 returned HTTP 403). **Download these by hand
at each fiscal event** (each Economic and fiscal outlook, usually spring and
autumn) in a normal browser, put them in this folder, and record each file's
sha256 in `MANIFEST.json`:

```sh
shasum -a 256 data_inputs/obr/*.xlsx
```

`pipeline/tests/test_obr_files.py` fails if a file here does not match its
recorded hash, so a file can't change silently.

| Role | What to download | From |
|---|---|---|
| `historical_forecasts_database` | Historical official forecasts database (the latest update) | https://obr.uk/download/historical-official-forecasts-database/ |
| `efo_economy` | Latest EFO detailed forecast tables: economy | the EFO page, "Detailed forecast tables" |
| `efo_aggregates` | Latest EFO detailed forecast tables: aggregates (Table 6.5, net borrowing) | the EFO page, "Detailed forecast tables" |

After adding a new EFO:

1. Change the `role` of the old economy and aggregates files (or delete them)
   so that exactly one file has each role, and add the new files with their
   `vintage` (`YYYY-MM`) and hash.
2. Run `make data` and check `public/data/vintages/*.json`: the new vintage
   is added from the EFO tables until the database itself includes it.

Licence: Open Government Licence v3.0, as stated in the EFO. Provenance of
each file is in `MANIFEST.json`.
