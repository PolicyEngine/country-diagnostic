"""All-data downloads: public/data/all-data.xlsx and all-data.csv.zip.

Both files are byte-for-byte reproducible from the same data (fixed
timestamps inside the zip containers), so they change only when the data do.
"""

from __future__ import annotations

import csv
import io
import re
import zipfile
from pathlib import Path

from openpyxl import Workbook
from openpyxl.styles import Font

from .registry import Registry

FIXED_ZIP_TIME = (2020, 1, 1, 0, 0, 0)
EXCLUDED_NOTE = (
    "Decision Maker Panel series are left out: the DMP data are 'freely available' "
    "with citation, not under the Open Government Licence, and redistribution is an "
    "open question (PLAN.md)."
)
# The page's red (worse) and blue (better) follow this; blank where no
# direction has been set, or neither is clearly better
BETTER_WHEN = {"higher": "Higher", "lower": "Lower"}
BETTER_WHEN_NOTE = (
    "'better_when' says which direction the page shows as better (blue rather than red). "
    "It is blank where neither is clearly better or no direction has been set."
)


def _rows(registry: Registry, payloads: dict):
    """(series metadata rows, long-format observation rows)."""
    meta, obs = [], []
    for s in registry.series:
        p = payloads.get(s.id)
        if not p:
            continue
        if s.source.get("kind") == "dmp":
            continue
        src = p["source"]
        meta.append(
            [
                s.id,
                p["label"],
                p["tab"] or "",
                p["group"] or "",
                p["unit"],
                p["frequency"],
                p["period_convention"],
                p["transform"],
                src.get("publisher") or "",
                src.get("dataset") or "",
                src.get("series_id") or "",
                src.get("url") or "",
                src.get("licence") or "",
                p["data_through"] or "",
                p["status"],
                BETTER_WHEN.get(s.good, ""),
            ]
        )
        for o in p["observations"]:
            obs.append(
                [
                    s.id,
                    o["period"],
                    o.get("label") or "",
                    o["value"],
                    o.get("first_published"),
                ]
            )
    return meta, obs


META_HEADER = [
    "series",
    "label",
    "tab",
    "group",
    "unit",
    "frequency",
    "period_convention",
    "transform_on_page",
    "publisher",
    "dataset",
    "series_id",
    "url",
    "licence",
    "data_through",
    "status",
    "better_when",
]
OBS_HEADER = ["series", "period", "publisher_label", "value", "first_published"]


def _normalise_zip(raw: bytes) -> bytes:
    """Rewrite a zip with fixed entry times and the xlsx core-properties
    timestamps pinned, so equal content gives equal bytes."""
    src = zipfile.ZipFile(io.BytesIO(raw))
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as dst:
        for info in src.infolist():
            data = src.read(info.filename)
            if info.filename == "docProps/core.xml":
                data = re.sub(
                    rb"(<dcterms:(?:created|modified)[^>]*>)[^<]*(</dcterms:)",
                    rb"\g<1>2020-01-01T00:00:00Z\g<2>",
                    data,
                )
            zi = zipfile.ZipInfo(info.filename, date_time=FIXED_ZIP_TIME)
            zi.compress_type = zipfile.ZIP_DEFLATED
            zi.external_attr = 0o644 << 16
            dst.writestr(zi, data)
    return out.getvalue()


def xlsx_bytes(registry: Registry, payloads: dict) -> bytes:
    meta, obs = _rows(registry, payloads)
    wb = Workbook()
    ws = wb.active
    ws.title = "README"
    for line in [
        ["UK economy tracker: all data"],
        ["PolicyEngine, https://policyengine.org/economy-tracker/uk"],
        [
            "Values as published by each source, before the transform the page applies (see 'series')."
        ],
        [
            "Each publisher's own period label is kept in 'publisher_label' (e.g. ONS dates a Labour Force Survey quarter by its middle month)."
        ],
        [BETTER_WHEN_NOTE],
        [EXCLUDED_NOTE],
        [
            "Licences: see the 'licence' column. ONS, HMRC, MHCLG, HM Land Registry, Insolvency Service and OBR data: Open Government Licence v3.0. Bank of England data: Bank of England terms of use."
        ],
    ]:
        ws.append(line)
    ws["A1"].font = Font(bold=True)
    ws2 = wb.create_sheet("series")
    ws2.append(META_HEADER)
    for r in meta:
        ws2.append(r)
    ws3 = wb.create_sheet("observations")
    ws3.append(OBS_HEADER)
    for r in obs:
        ws3.append(r)
    for sheet in (ws2, ws3):
        for c in sheet[1]:
            c.font = Font(bold=True)
        sheet.freeze_panes = "A2"
    buf = io.BytesIO()
    wb.save(buf)
    return _normalise_zip(buf.getvalue())


def _csv(header, rows) -> bytes:
    buf = io.StringIO()
    w = csv.writer(buf, lineterminator="\n")
    w.writerow(header)
    for r in rows:
        w.writerow(["" if v is None else v for v in r])
    return buf.getvalue().encode("utf-8")


def csv_zip_bytes(registry: Registry, payloads: dict) -> bytes:
    meta, obs = _rows(registry, payloads)
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
        for name, data in [
            (
                "README.txt",
                (
                    "UK economy tracker: all data (PolicyEngine).\n"
                    "Values as published by each source, before the transform the page "
                    "applies (see 'transform_on_page' in series.csv).\n"
                    + BETTER_WHEN_NOTE
                    + "\n"
                    + EXCLUDED_NOTE
                    + "\n"
                ).encode(),
            ),
            ("series.csv", _csv(META_HEADER, meta)),
            ("observations.csv", _csv(OBS_HEADER, obs)),
        ]:
            zi = zipfile.ZipInfo(name, date_time=FIXED_ZIP_TIME)
            zi.compress_type = zipfile.ZIP_DEFLATED
            zi.external_attr = 0o644 << 16
            z.writestr(zi, data)
    return out.getvalue()


def _write_if_different(path: Path, data: bytes) -> bool:
    if path.exists() and path.read_bytes() == data:
        return False
    path.write_bytes(data)
    return True


def write_all_data(
    registry: Registry, payloads: dict, out_dir: Path, now: str, report
) -> None:
    from .paths import REPO_ROOT

    for name, data in (
        ("all-data.xlsx", xlsx_bytes(registry, payloads)),
        ("all-data.csv.zip", csv_zip_bytes(registry, payloads)),
    ):
        path = out_dir / name
        if _write_if_different(path, data):
            report.changed.append(str(path.relative_to(REPO_ROOT)))
