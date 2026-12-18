"""Federal Reserve Board Data Download Program: one zip of SDMX XML per
release (H.15, H.8, G.17, G.19, CHGDEL), keyless.

The XML is streamed and only the wanted series are kept. Observations with
status ``ND`` or value ``-9999`` (no data) are dropped. The Board says the
preformatted packages retire on 31 March 2027 and the page on 1 July 2027
(the H.15 file header, 17 December 2026): PLAN-US.md risks.
"""

from __future__ import annotations

import io
import xml.etree.ElementTree as ET
import zipfile

URL = "https://www.federalreserve.gov/datadownload/Output.aspx?rel={rel}&filetype=zip"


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
    raw = fetcher.get_bytes(URL.format(rel=rel), max_age=6 * 3600)
    return parse_zip(raw, rel, wanted)
