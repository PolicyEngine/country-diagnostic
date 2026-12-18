"""Treasury, Bureau of the Fiscal Service: the Fiscal Data API (keyless).

- Monthly Treasury Statement (MTS) Table 1: receipts, outlays and the
  deficit by month. Each statement lists every month of the previous and the
  current fiscal year under a parent row named "FY 2026"; ``record_fiscal_year``
  is the statement's year, not the month's, so the year comes from the parent
  row. A month appears in many statements: the latest statement wins (it
  carries any revision). Positive ``current_month_dfct_sur_amt`` is a deficit.
- MTS Table 9 (receipts by source and outlays by function): the current
  month only, so its history starts with the API's first statement (March
  2015). Lines "Net Interest" (budget function 900) and "Customs Duties".
- Monthly Statement of the Public Debt (MSPD) Table 1: debt held by the
  public at month end (millions of dollars), from January 2001. The total
  line is "Total Public Debt Outstanding" ("Total Treasury Securities
  Outstanding" in the first two months).

Every value is returned in billions of dollars. The API returns numbers as
strings and missing values as the string "null".
"""

from __future__ import annotations

from ..http import FetchError

API = "https://api.fiscaldata.treasury.gov/services/api/fiscal_service/v1"
MTS1 = (
    f"{API}/accounting/mts/mts_table_1?fields=record_date,parent_id,"
    "classification_id,classification_desc,current_month_gross_rcpt_amt,"
    "current_month_gross_outly_amt,current_month_dfct_sur_amt&page%5Bsize%5D=10000"
)
MTS9 = (
    f"{API}/accounting/mts/mts_table_9?fields=record_date,classification_desc,"
    "current_month_rcpt_outly_amt&filter=classification_desc:in:"
    "(Net%20Interest,Customs%20Duties)&page%5Bsize%5D=10000"
)
MSPD1 = (
    f"{API}/debt/mspd/mspd_table_1?fields=record_date,security_type_desc,"
    "debt_held_public_mil_amt&filter=security_type_desc:in:"
    "(Total%20Public%20Debt%20Outstanding,Total%20Treasury%20Securities%20Outstanding)"
    "&page%5Bsize%5D=10000"
)
MTS1_FIELDS = {
    "receipts": "current_month_gross_rcpt_amt",
    "outlays": "current_month_gross_outly_amt",
    "deficit": "current_month_dfct_sur_amt",
}
MTS9_LINES = {"net_interest": "Net Interest", "customs": "Customs Duties"}
MONTHS = {
    m: i + 1
    for i, m in enumerate(
        [
            "January",
            "February",
            "March",
            "April",
            "May",
            "June",
            "July",
            "August",
            "September",
            "October",
            "November",
            "December",
        ]  # fmt: skip
    )
}
MAX_AGE = 6 * 3600


def _num(raw) -> float | None:
    if raw is None or str(raw).strip().lower() in ("", "null"):
        return None
    return float(raw)


def _bn(raw, scale: float = 1e9) -> float | None:
    v = _num(raw)
    return None if v is None else round(v / scale, 6)


def _rows(data: dict) -> list[dict]:
    meta = data.get("meta") or {}
    if int(meta.get("total-pages", 1) or 1) > 1:
        raise FetchError(
            f"Fiscal Data answered {meta.get('total-pages')} pages; expected one"
        )
    rows = data.get("data")
    if not isinstance(rows, list):
        raise FetchError("Fiscal Data answer has no data list")
    return rows


def _fiscal_month(fy_desc: str, month: str) -> str | None:
    """'FY 2026', 'October' -> '2025-10'; None for rows that are not months."""
    m = MONTHS.get(month.strip())
    if m is None or not fy_desc.strip().startswith("FY"):
        return None
    fy = int(fy_desc.strip()[2:].strip())
    return f"{fy - 1 if m >= 10 else fy}-{m:02d}"


def _obs(values: dict[str, float | None]) -> list[dict]:
    return [{"period": p, "value": values[p], "label": None} for p in sorted(values)]


def parse_mts1(rows: list[dict]) -> dict[str, list[dict]]:
    """MTS Table 1 rows -> {receipts, outlays, deficit: obs in $bn}."""
    by_id = {(r["record_date"], r["classification_id"]): r for r in rows}
    best: dict[str, tuple[str, dict]] = {}
    for r in rows:
        if r.get("parent_id") in (None, "null"):
            continue
        parent = by_id.get((r["record_date"], r["parent_id"]))
        if parent is None:
            continue
        period = _fiscal_month(parent["classification_desc"], r["classification_desc"])
        if period is None:
            continue  # Year-to-Date and other non-month rows
        if period not in best or r["record_date"] > best[period][0]:
            best[period] = (r["record_date"], r)
    return {
        name: _obs({p: _bn(r[field]) for p, (_, r) in best.items()})
        for name, field in MTS1_FIELDS.items()
    }


def parse_mts9(rows: list[dict]) -> dict[str, list[dict]]:
    """MTS Table 9 rows -> {net_interest, customs: obs in $bn}, one month per
    statement (the statement's own month)."""
    out = {}
    for name, line in MTS9_LINES.items():
        values = {}
        for r in rows:
            if r["classification_desc"].strip() == line:
                values[r["record_date"][:7]] = _bn(r["current_month_rcpt_outly_amt"])
        out[name] = _obs(values)
    return out


def parse_mspd(rows: list[dict]) -> list[dict]:
    """MSPD Table 1 total rows -> month-end debt held by the public, $bn."""
    values = {}
    for r in rows:
        values[r["record_date"][:7]] = _bn(r["debt_held_public_mil_amt"], 1e3)
    return _obs(values)


def fetch_mts1(fetcher) -> dict[str, list[dict]]:
    return parse_mts1(_rows(fetcher.get_json(MTS1, max_age=MAX_AGE)))


def fetch_mts9(fetcher) -> dict[str, list[dict]]:
    return parse_mts9(_rows(fetcher.get_json(MTS9, max_age=MAX_AGE)))


def fetch_mspd(fetcher) -> list[dict]:
    return parse_mspd(_rows(fetcher.get_json(MSPD1, max_age=MAX_AGE)))


# --- ratios to GDP --------------------------------------------------------------------


def _quarter(month: str) -> str:
    y, m = int(month[:4]), int(month[5:7])
    return f"{y}-Q{(m - 1) // 3 + 1}"


def _prev_quarter(q: str, k: int = 1) -> str:
    y, n = int(q[:4]), int(q[-1])
    idx = y * 4 + (n - 1) - k
    return f"{idx // 4}-Q{idx % 4 + 1}"


def gdp_12m(ngdp: list[dict], month: str) -> tuple[float | None, str | None]:
    """12-month nominal GDP for ``month``, in the series' own unit, and the
    last quarter used.

    BEA publishes quarterly GDP at seasonally adjusted annual rates, so a
    12-month GDP is the MEAN of four quarterly values, not their sum. The
    four quarters end with the quarter containing ``month``; months after the
    latest published quarter use the latest four quarters."""
    q = {o["period"]: o["value"] for o in ngdp if o["value"] is not None}
    if not q:
        return None, None
    end = _quarter(month)
    latest = max(q)
    if end > latest:
        end = latest
    window = [_prev_quarter(end, k) for k in range(4)]
    if any(w not in q for w in window):
        return None, None
    return sum(q[w] for w in window) / 4, end


def rolling_sum(obs: list[dict], n: int = 12) -> list[dict]:
    """Sum of the latest ``n`` months (None unless all are present)."""
    from .. import periods

    values = {o["period"]: o["value"] for o in obs}
    out = []
    for p in sorted(values):
        window = [values.get(periods.add_months(p, -k)) for k in range(n)]
        if any(v is None for v in window):
            continue
        out.append({"period": p, "value": round(sum(window), 6), "label": None})
    return out


def pct_of_gdp(
    obs_bn: list[dict], ngdp_mn: list[dict]
) -> tuple[list[dict], str | None]:
    """``obs_bn`` ($bn) as a percentage of 12-month GDP (``ngdp_mn``: $m at
    annual rates). Returns the series and the first month that used a held
    (latest-available) GDP, if any."""
    latest_q = max(
        (o["period"] for o in ngdp_mn if o["value"] is not None), default=None
    )
    out, held = [], None
    for o in obs_bn:
        if o["value"] is None:
            continue
        gdp, used = gdp_12m(ngdp_mn, o["period"])
        if not gdp:
            continue
        if latest_q and _quarter(o["period"]) > latest_q and held is None:
            held = o["period"]
        out.append(
            {
                "period": o["period"],
                "value": round(o["value"] * 1e3 / gdp * 100, 6),
                "label": None,
            }
        )
    return out, held
