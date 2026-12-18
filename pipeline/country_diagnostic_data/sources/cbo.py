"""The Congressional Budget Office's own data, read from its GitHub repos at
pinned commits (PLAN-US.md sections 7, 9 and 10).

- ``US-CBO/eval-projections`` ``input_data/``: every baseline's budget
  projections since 1982 (``baselines.csv``) and the outturn
  (``actuals.csv``), for the forecast vintages charts.
- ``US-CBO/cbo-data`` ``data/``: the latest baselines in detail (ten-year
  budget, revenue detail, economic projections), for the card on what changed
  between the last two baselines.

The reading follows the CBO baseline tracker by Max Ghenis and Pavel
Makarchuk (github.com/PolicyEngine/cbo-baseline-tracker, scripts/cbo_data.py):
a pinned commit, long-format rows, and a hard stop when a dataset or variable
is missing, so nothing partial is written.

Both repos are US Government works, in the public domain within the United
States (17 U.S.C. 105; each repo's LICENSE.md).
"""

from __future__ import annotations

import csv
import hashlib
import io

from ..http import Fetcher, FetchError

# Pinned commits: a new CBO baseline arrives by moving these (and the
# baseline datasets in us_build.py), so the page never changes under a
# moving branch. Checked on 18 December 2026: each is its repo's latest.
CBO_DATA_REPO = "US-CBO/cbo-data"
CBO_DATA_COMMIT = "c22d416f24055a05cbdf0b49dde4b99f66be66e2"
EVAL_PROJECTIONS_REPO = "US-CBO/eval-projections"
EVAL_PROJECTIONS_COMMIT = "4e60aeb13d48d40519b82a9a5a62b8f2f279c1fb"

RAW = "https://raw.githubusercontent.com"

# A file read at a pinned commit never changes: the cache can keep it
PINNED_MAX_AGE = 365 * 24 * 3600


class CboDataError(FetchError):
    """A CBO file, baseline or variable the build needs is missing."""


def cbo_data_url(dataset: str) -> str:
    """``budget/ten_year_budget/annual_fy_2026-02`` -> its raw CSV address."""
    return f"{RAW}/{CBO_DATA_REPO}/{CBO_DATA_COMMIT}/data/{dataset}.csv"


def eval_projections_url(name: str) -> str:
    """``baselines.csv`` -> its raw address under input_data/."""
    return f"{RAW}/{EVAL_PROJECTIONS_REPO}/{EVAL_PROJECTIONS_COMMIT}/input_data/{name}"


def sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def _rows(data: bytes) -> list[dict[str, str]]:
    return list(csv.DictReader(io.StringIO(data.decode("utf-8-sig"))))


class CboSource:
    """Reads and caches the CBO files one build needs, recording each file's
    address and sha256 for the data files' ``source_files``."""

    def __init__(self, fetcher: Fetcher):
        self.fetcher = fetcher
        self.files: dict[str, dict] = {}
        self._parsed: dict[str, list[dict[str, str]]] = {}

    def _get(self, url: str, name: str) -> list[dict[str, str]]:
        if url not in self._parsed:
            try:
                data = self.fetcher.get_bytes(url, max_age=PINNED_MAX_AGE)
            except FetchError as error:
                raise CboDataError(f"{name}: {error}") from error
            if data.lstrip()[:1] == b"<" or not data.strip():
                raise CboDataError(f"{name}: not a CSV ({url})")
            self.files[url] = {"name": name, "url": url, "sha256": sha256(data)}
            self._parsed[url] = _rows(data)
        return self._parsed[url]

    # --- cbo-data -----------------------------------------------------------

    def dataset(self, dataset: str) -> list[dict[str, str]]:
        """Every row of a long-format cbo-data dataset (date, variable, value, ...)."""
        rows = self._get(cbo_data_url(dataset), f"{CBO_DATA_REPO} data/{dataset}.csv")
        if not rows or not {"date", "variable", "value"} <= set(rows[0]):
            raise CboDataError(f"{dataset}: not a long-format CBO dataset")
        return rows

    def series(self, dataset: str, variable: str) -> dict[str, dict]:
        """``{year: {"value": float, "estimate_type": str | None}}`` for one
        variable, the year from the date ("FY2026", "CY2026" or "2026").
        Stops if the dataset has no value for the variable."""
        out: dict[str, dict] = {}
        for row in self.dataset(dataset):
            if row["variable"] != variable or not (row.get("value") or "").strip():
                continue
            year = row["date"].strip()[-4:]
            if not year.isdigit():
                raise CboDataError(
                    f"{dataset} {variable}: unexpected date {row['date']!r}"
                )
            out[year] = {
                "value": float(row["value"]),
                "estimate_type": (row.get("estimate_type") or "").strip() or None,
            }
        if not out:
            raise CboDataError(f"{dataset} has no values for {variable}")
        return dict(sorted(out.items()))

    # --- eval-projections ---------------------------------------------------

    def baselines(self) -> list[dict[str, str]]:
        rows = self._get(
            eval_projections_url("baselines.csv"),
            f"{EVAL_PROJECTIONS_REPO} input_data/baselines.csv",
        )
        need = {"component", "category", "subcategory", "baseline_date"}
        if not rows or not need | {"projected_fiscal_year", "value"} <= set(rows[0]):
            raise CboDataError("baselines.csv: unexpected columns")
        return rows

    def actuals(self) -> list[dict[str, str]]:
        rows = self._get(
            eval_projections_url("actuals.csv"),
            f"{EVAL_PROJECTIONS_REPO} input_data/actuals.csv",
        )
        if not rows or not {"component", "fiscal_year", "actual_value"} <= set(rows[0]):
            raise CboDataError("actuals.csv: unexpected columns")
        return rows

    def baseline_rows(
        self, component: str, category: str = "Total", subcategory: str = "Total"
    ) -> dict[str, dict[str, dict]]:
        """``{baseline_date: {fiscal_year: {"value", "year_number"}}}`` for one
        line of eval-projections' baselines."""
        out: dict[str, dict[str, dict]] = {}
        for row in self.baselines():
            if (row["component"], row["category"], row["subcategory"]) != (
                component,
                category,
                subcategory,
            ):
                continue
            if not (row.get("value") or "").strip():
                continue
            out.setdefault(row["baseline_date"], {})[row["projected_fiscal_year"]] = {
                "value": float(row["value"]),
                "year_number": int(row["projected_year_number"]),
            }
        if not out:
            raise CboDataError(
                f"baselines.csv has no {component}/{category}/{subcategory} rows"
            )
        return out

    def actual_rows(
        self, component: str, category: str = "Total", subcategory: str = "Total"
    ) -> dict[str, float]:
        out = {
            row["fiscal_year"]: float(row["actual_value"])
            for row in self.actuals()
            if (row["component"], row["category"], row["subcategory"])
            == (component, category, subcategory)
            and (row.get("actual_value") or "").strip()
        }
        if not out:
            raise CboDataError(
                f"actuals.csv has no {component}/{category}/{subcategory} rows"
            )
        return dict(sorted(out.items()))
