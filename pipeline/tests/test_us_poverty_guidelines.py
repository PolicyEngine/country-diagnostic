"""HHS poverty guidelines: the Federal Register fallback when the ASPE API
cannot be reached (issue #1: every ASPE request failed on GitHub's runners)."""

from country_diagnostic_data.http import FetchError
from country_diagnostic_data.us import households as h

NOTICE = """
2026 Poverty Guidelines for the 48 Contiguous States and the District of
                                Columbia
------------------------------------------------------------------------
                 Persons in family/household                   guideline
------------------------------------------------------------------------
1...........................................................     $15,960
2...........................................................      21,640
3...........................................................      27,320
4...........................................................      33,000
5...........................................................      38,680
6...........................................................      44,360
7...........................................................      50,040
8...........................................................      55,720
------------------------------------------------------------------------

    For families/households with more than 8 persons, add $5,680 for
each additional person.

                   2026 Poverty Guidelines for Alaska
1...........................................................     $19,950
"""


class Blocked:
    """ASPE refuses; the Federal Register answers."""

    def __init__(self):
        self.aspe = 0

    def get_json(self, url, max_age=None):
        if "aspe.hhs.gov" in url:
            self.aspe += 1
            raise FetchError(f"HTTP 403 for {url}")
        return {"results": [{"document_number": "2026-00755", "raw_text_url": "x"}]}

    def get_text(self, url, max_age=None):
        return NOTICE


def test_parse_reads_the_48_states_table_only():
    rows = h.parse_fr_guidelines(NOTICE, 2026)
    assert [r["amount"] for r in rows][::7] == [15960, 55720]
    assert h.parse_fr_guidelines(NOTICE, 2027) == []


def test_blocked_aspe_falls_back_after_one_request():
    f = Blocked()
    pg = h.poverty_guidelines(f, 2026)
    assert f.aspe == 1 and pg["errors"] == []
    assert pg["rows"][3] == {"household_size": 4, "amount": 33000}
    assert pg["source"] == "HHS poverty guidelines, Federal Register notice 2026-00755"


def test_errors_name_the_http_status():
    class Down(Blocked):
        def get_text(self, url, max_age=None):
            return ""

    pg = h.poverty_guidelines(Down(), 2026)
    assert pg["rows"] == []
    assert pg["errors"][0] == "size 1: FetchError (HTTP 403)"
    assert pg["errors"][1].startswith("Federal Register: FetchError")
