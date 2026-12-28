"""US all-data downloads (public/data/us/all-data.xlsx and all-data.csv.zip),
byte-for-byte reproducible like the UK files. Series marked
``downloads: false`` (University of Michigan, Freddie Mac: terms not read;
the Atlanta Fed: non-commercial reproduction only) are left out."""

from __future__ import annotations

import io
import zipfile
from collections import Counter
from pathlib import Path

from openpyxl import Workbook
from openpyxl.styles import Font

from ..export import (
    BETTER_WHEN_NOTE,
    FIXED_ZIP_TIME,
    META_HEADER,
    OBS_HEADER,
    _csv,
    _normalise_zip,
    _rows,
    _write_if_different,
)
from ..registry import Registry
from .paths import REPO_ROOT
from .registry import USRegistry, in_downloads

# No longer used: left_out_note builds the sentence from the registry. Two open
# branches edit this text, so it goes once they are merged.
EXCLUDED_NOTE = (
    "University of Michigan inflation expectations and Freddie Mac mortgage rates are left out: "
    "their terms of reuse have not been confirmed (PLAN-US.md section 9). The Atlanta Fed Wage Growth Tracker "
    "is left out because the Bank allows reproduction only when it is not for commercial gain. They are on the page."
)
README = [
    ["US economy tracker: all data"],
    ["PolicyEngine, https://policyengine.org/economy-tracker/us"],
    [
        "Values as published by each source, before the transform the page applies (see 'series')."
    ],
    [BETTER_WHEN_NOTE],
    [
        "Licences: see the 'licence' column. BLS, BEA, Census Bureau, FHFA and Federal Reserve Board data are "
        "US government works (public domain). New York Fed Survey of Consumer Expectations: © FRBNY, used under "
        "its licence, which disclaims responsibility for this analysis."
    ],
]


def _subset(registry: USRegistry) -> Registry:
    return Registry(
        series=[s for s in registry.series if in_downloads(s)],
        excluded=registry.excluded,
        baseline=registry.baseline,
    )


def left_out_note(registry: USRegistry) -> str:
    """The README's sentence on what the files leave out: every series the
    registry marks ``downloads: false``, by publisher."""
    left_out = [s for s in registry.series if not in_downloads(s)]
    if not left_out:
        return "No series is left out of these files."
    count = Counter(s.source["publisher"] for s in left_out)
    names = "; ".join(f"{name} ({n})" for name, n in sorted(count.items()))
    return (
        f"{len(left_out)} series on the page are left out of these files, because their publishers' terms of "
        f"reuse either have not been confirmed or limit copying. By publisher: {names}."
    )


def readme(registry: USRegistry) -> list[list[str]]:
    """The workbook's README sheet, a row to a line."""
    return [*README, [left_out_note(registry)]]


def xlsx_bytes(registry: USRegistry, payloads: dict) -> bytes:
    meta, obs = _rows(_subset(registry), payloads)
    wb = Workbook()
    ws = wb.active
    ws.title = "README"
    for line in readme(registry):
        ws.append(line)
    ws["A1"].font = Font(bold=True)
    for title, header, rows in (
        ("series", META_HEADER, meta),
        ("observations", OBS_HEADER, obs),
    ):
        sheet = wb.create_sheet(title)
        sheet.append(header)
        for r in rows:
            sheet.append(r)
        for c in sheet[1]:
            c.font = Font(bold=True)
        sheet.freeze_panes = "A2"
    buf = io.BytesIO()
    wb.save(buf)
    return _normalise_zip(buf.getvalue())


def csv_zip_bytes(registry: USRegistry, payloads: dict) -> bytes:
    meta, obs = _rows(_subset(registry), payloads)
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
        for name, data in (
            (
                "README.txt",
                (
                    "US economy tracker: all data (PolicyEngine).\n"
                    + BETTER_WHEN_NOTE
                    + "\n"
                    + left_out_note(registry)
                    + "\n"
                ).encode(),
            ),
            ("series.csv", _csv(META_HEADER, meta)),
            ("observations.csv", _csv(OBS_HEADER, obs)),
        ):
            zi = zipfile.ZipInfo(name, date_time=FIXED_ZIP_TIME)
            zi.compress_type = zipfile.ZIP_DEFLATED
            zi.external_attr = 0o644 << 16
            z.writestr(zi, data)
    return out.getvalue()


def write_all_data(registry: USRegistry, payloads: dict, out_dir: Path, report) -> None:
    for name, data in (
        ("all-data.xlsx", xlsx_bytes(registry, payloads)),
        ("all-data.csv.zip", csv_zip_bytes(registry, payloads)),
    ):
        path = out_dir / name
        if _write_if_different(path, data):
            report.changed.append(str(path.relative_to(REPO_ROOT)))
