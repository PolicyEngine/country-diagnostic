"""Spreadsheet reading (xlsx and ods) through python-calamine."""

from __future__ import annotations

import math
import re
from pathlib import Path

from python_calamine import CalamineWorkbook

from ..http import FetchError


def sheet_names(path: Path) -> list[str]:
    return CalamineWorkbook.from_path(str(path)).sheet_names


def read_sheet(path: Path, name: str) -> list[list]:
    """Rows of one sheet, each padded to the sheet's width."""
    wb = CalamineWorkbook.from_path(str(path))
    if name not in wb.sheet_names:
        raise FetchError(f"{Path(path).name}: no sheet {name!r} (has {wb.sheet_names})")
    rows = wb.get_sheet_by_name(name).to_python(skip_empty_area=False)
    width = max((len(r) for r in rows), default=0)
    return [list(r) + [""] * (width - len(r)) for r in rows]


def cell_number(cell) -> float | None:
    """A numeric cell, or None for blanks and ONS/GSS markers ([x], [z], ..)."""
    if cell is None or isinstance(cell, bool):
        return None
    if isinstance(cell, (int, float)):
        return float(cell) if math.isfinite(cell) else None
    text = str(cell).strip().replace(",", "")
    text = re.sub(r"\s*\[[a-z]\]$", "", text)  # "3.4 [p]"
    try:
        value = float(text)
    except ValueError:
        return None
    return value if math.isfinite(value) else None


def norm(text) -> str:
    return re.sub(r"\s+", " ", str(text)).strip()
