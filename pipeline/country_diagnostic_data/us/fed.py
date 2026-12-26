"""Federal Reserve Board statistical releases: one zip of SDMX XML per
release (H.15, H.8, G.17, G.19, CHGDEL), keyless, from the release's own page.

The Board removes the same packages from its Data Download Program on
31 March 2027 and that page on 1 July 2027, and says the XML files stay on the
release pages. Every series the tracker uses was identical in the two files on
26 December 2026. The Board also lists the FRED id of each series
(federalreserve.gov/data/data-download-fred-information.htm).

The XML is streamed and only the wanted series are kept. Observations with
status ``ND`` or value ``-9999`` (no data) are dropped.
"""

from __future__ import annotations

import io
import xml.etree.ElementTree as ET
import zipfile

BASE = "https://www.federalreserve.gov/releases/"
FILES = {
    "G17": "g17/data/FRB_g17_xml.zip",
    "G19": "g19/data/FRB_g19_xml.zip",
    "H8": "h8/data/FRB_h8_xml.zip",
    "H15": "h15/data/FRB_h15_xml.zip",
    "CHGDEL": "chargeoff/data/FRB_CHGDEL_xml.zip",
}


def url(rel: str) -> str:
    return BASE + FILES[rel]


def _period(time_period: str, frequency: str) -> str:
    y, m = int(time_period[:4]), int(time_period[5:7])
    if frequency == "Q":
        return f"{y}-Q{(m - 1) // 3 + 1}"
    return f"{y}-{m:02d}"


def parse_xml(stream, wanted: dict[str, str]) -> dict[str, list[dict]]:
    """``wanted``: {series_name: 'M' | 'Q'}. Returns {series_name: obs}."""
    out: dict[str, list[dict]] = {}
    current = None
    for event, el in ET.iterparse(stream, events=("start", "end")):
        tag = el.tag.rsplit("}", 1)[-1]
        if event == "start" and tag == "Series":
            name = el.attrib.get("SERIES_NAME")
            current = name if name in wanted and name not in out else None
            if current:
                out[current] = []
        elif event == "end" and tag == "Obs":
            if current:
                status = el.attrib.get("OBS_STATUS")
                raw = el.attrib.get("OBS_VALUE")
                try:
                    value = float(raw) if status != "ND" else None
                except (TypeError, ValueError):
                    value = None  # "ND" (no data) and similar markers
                if value is not None and value != -9999:
                    out[current].append(
                        {
                            "period": _period(
                                el.attrib["TIME_PERIOD"], wanted[current]
                            ),
                            "value": value,
                            "label": None,
                        }
                    )
            el.clear()
        elif event == "end" and tag == "Series":
            current = None
            el.clear()
    for obs in out.values():
        obs.sort(key=lambda o: o["period"])
    return out


def parse_zip(raw: bytes, rel: str, wanted: dict[str, str]) -> dict[str, list[dict]]:
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        name = next(n for n in z.namelist() if n.endswith("_data.xml"))
        with z.open(name) as f:
            return parse_xml(f, wanted)


def fetch(fetcher, rel: str, wanted: dict[str, str]) -> dict[str, list[dict]]:
    raw = fetcher.get_bytes(url(rel), max_age=6 * 3600)
    return parse_zip(raw, rel, wanted)
