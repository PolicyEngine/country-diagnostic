"""Federal Reserve Bank of New York: the reference-rates API (EFFR with the
FOMC target range) and the Survey of Consumer Expectations workbook."""

from __future__ import annotations

from datetime import date

EFFR = "https://markets.newyorkfed.org/api/rates/unsecured/effr/search.json?startDate=2015-01-01&endDate={today}"
SCE = "https://www.newyorkfed.org/medialibrary/interactives/sce/sce/downloads/data/frbny-sce-data.xlsx"
SCE_SHEET = "Inflation expectations"
SCE_COLUMNS = {
    "Median one-year ahead expected inflation rate": "sce_1y",
    "Median three-year ahead expected inflation rate": "sce_3y",
}


def parse_effr(data: dict) -> dict:
    """Month-end target range (lower, upper) and the decision dates on which
    the range changed. Months are completed months only (the last month is
    kept even if incomplete: the range is a step, not an average)."""
    rows = sorted(data.get("refRates", []), key=lambda r: r["effectiveDate"])
    month_end: dict[str, dict] = {}
    steps = []
    prev = None
    for r in rows:
        lo, hi = r.get("targetRateFrom"), r.get("targetRateTo")
        if lo is None or hi is None:
            continue
        month_end[r["effectiveDate"][:7]] = {
            "lower": lo,
            "upper": hi,
            "effr": r.get("percentRate"),
        }
        if prev is not None and (lo, hi) != prev:
            steps.append({"date": r["effectiveDate"], "lower": lo, "upper": hi})
        prev = (lo, hi)
    lower = [
        {
            "period": m,
            "value": v["lower"],
            "label": None,
        }
        for m, v in sorted(month_end.items())
    ]
    upper = [
        {
            "period": m,
            "value": v["upper"],
            "label": None,
        }
        for m, v in sorted(month_end.items())
    ]
    latest = rows[-1] if rows else None
    # every change, plus the first and the latest day: enough to read the
    # range on any day (decisions.outcome)
    ranged = [r for r in rows if r.get("targetRateFrom") is not None]
    points = []
    for r in ranged:
        v = (r["targetRateFrom"], r["targetRateTo"])
        if not points or points[-1][1] != v or r is ranged[-1]:
            points.append((r["effectiveDate"], v))
    return {
        "lower": lower,
        "upper": upper,
        "steps": steps,
        "latest": latest,
        "points": points,
    }


def fetch_effr(fetcher, today: date) -> dict:
    return parse_effr(
        fetcher.get_json(EFFR.format(today=today.isoformat()), max_age=6 * 3600)
    )


def parse_sce(rows: list[list]) -> dict[str, list[dict]]:
    header_i = next(
        i
        for i, r in enumerate(rows)
        if any(str(c).startswith("Median one-year") for c in r)
    )
    header = [str(c).strip() for c in rows[header_i]]
    cols = {sid: header.index(name) for name, sid in SCE_COLUMNS.items()}
    out = {sid: [] for sid in cols}
    for r in rows[header_i + 1 :]:
        if not r or not isinstance(r[0], (int, float)) or not r[0]:
            continue
        ym = str(int(r[0]))
        period = f"{ym[:4]}-{ym[4:6]}"
        for sid, j in cols.items():
            v = r[j] if j < len(r) else None
            out[sid].append(
                {
                    "period": period,
                    "value": float(v) if isinstance(v, (int, float)) else None,
                    "label": None,
                }
            )
    return out


def fetch_sce(fetcher) -> dict[str, list[dict]]:
    from python_calamine import CalamineWorkbook

    path = fetcher.get_file(SCE, max_age=12 * 3600)
    wb = CalamineWorkbook.from_path(str(path))
    return parse_sce(wb.get_sheet_by_name(SCE_SHEET).to_python())
