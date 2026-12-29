"""The US all-data README names every publisher left out of the files, from
the registry, so a new ``downloads: false`` series cannot be missed."""

import io
import zipfile

import pytest
from country_diagnostic_data.us import export
from country_diagnostic_data.us import registry as us_registry
from openpyxl import load_workbook


def _texts(reg) -> list[str]:
    """The README as the workbook and the CSV zip carry it."""
    sheet = load_workbook(io.BytesIO(export.xlsx_bytes(reg, {})))["README"]
    with zipfile.ZipFile(io.BytesIO(export.csv_zip_bytes(reg, {}))) as z:
        text = z.read("README.txt").decode()
    return ["\n".join(str(c.value) for c in sheet["A"]), text]


@pytest.fixture
def reg():
    return us_registry.load()


def test_both_files_name_every_publisher_left_out(fixtures):
    reg = us_registry.load(fixtures / "us_series_before_trim.yaml")
    left_out = [s for s in reg.series if s.extra.get("downloads") is False]
    publishers = {s.source["publisher"] for s in left_out}
    assert len(publishers) > 2
    for text in _texts(reg):
        assert f"{len(left_out)} series on the page are left out" in text
        for publisher in publishers:
            n = sum(s.source["publisher"] == publisher for s in left_out)
            assert f"{publisher} ({n})" in text


def test_a_newly_left_out_series_is_named(reg):
    cpi = reg.get("cpi")
    cpi.extra["downloads"] = False
    cpi.source["publisher"] = "A new publisher"
    for text in _texts(reg):
        assert "A new publisher (1)" in text


def test_nothing_left_out(reg):
    reg.series = [s for s in reg.series if s.extra.get("downloads") is not False]
    for text in _texts(reg):
        assert "No series is left out of these files." in text
