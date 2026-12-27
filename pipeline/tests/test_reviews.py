"""The weekly and monthly review reminder. No network: GitHub's answers are
made up here."""

from __future__ import annotations

import os
import subprocess
from datetime import date, timedelta

import pytest
import yaml
from country_diagnostic_data import cli, reviews
from country_diagnostic_data.http import FetchError
from country_diagnostic_data.paths import REPO_ROOT
from country_diagnostic_data.sources import cbo

TODAY = date(2027, 3, 1)
WORKFLOW = yaml.load(
    (REPO_ROOT / ".github/workflows/review-due.yml").read_text(), yaml.BaseLoader
)


def identical(url):
    return {"status": "identical", "files": [], "commits": []}


def ahead(*files, message="Update data"):
    answer = {
        "status": "ahead",
        "files": [{"filename": f} for f in files],
        "commits": [{"commit": {"message": message}}],
    }
    return lambda url: answer


def config(root, calendar=TODAY, amounts=TODAY):
    """Both countries' files, in the shapes the real ones have."""
    (root / "uk").mkdir()
    (root / "us").mkdir()
    (root / "uk/release_dates.yaml").write_text(
        f'boe:\n  label: Bank Rate\n  publisher: Bank\n  source: "https://b.uk"\n'
        f'  checked: "{calendar}"\n  dates:\n    - {{ date: "2027-03-18" }}\n'
    )
    (root / "us/release_dates.yaml").write_text(
        f"releases:\n- publisher: SSA\n  label: COLA\n  source: https://s.gov\n"
        f'  checked: "{calendar}"\n  dates: []\n  maintainer_note: "By hand."\n'
    )
    (root / "uk/households.yaml").write_text(
        f'years:\n  "2027": {{ announced: "2026-10-28" }}\n'
        f'dwp_rates:\n  source: "https://g.uk"\n  checked: "{amounts}"\n  items: []\n'
    )
    # unquoted: YAML reads this one as a date
    (root / "us/published_amounts.yaml").write_text(
        f"irs:\n  2027:\n    source: Rev. Proc.\n    source_url: https://irs.gov/x\n"
        f"    checked: {amounts}\n    amounts: {{a: 1}}\n"
    )
    return root


def test_nothing_due(tmp_path):
    result = reviews.review(TODAY, config(tmp_path), identical)
    assert not result.needed
    assert result.calendar == result.amounts == []


@pytest.mark.parametrize(
    ("kind", "days", "is_due"),
    [
        ("calendar", 6, False),
        ("calendar", 7, True),
        ("amounts", 31, False),
        ("amounts", 32, True),
    ],
)
def test_due_only_after_the_limit(tmp_path, kind, days, is_due):
    root = config(tmp_path, **{kind: TODAY - timedelta(days=days)})
    result = reviews.review(TODAY, root, identical)
    assert result.needed is is_due
    assert len(getattr(result, kind)) == (2 if is_due else 0)
    other = "amounts" if kind == "calendar" else "calendar"
    assert getattr(result, other) == []


def test_the_text_names_the_file_the_source_and_the_age(tmp_path):
    root = config(tmp_path, date(2027, 2, 1), date(2027, 1, 1))
    text = reviews.markdown(reviews.review(TODAY, root, identical))
    assert "Release dates (2)" in text and "Published amounts (2)" in text
    assert "**UK** (`uk/release_dates.yaml`)" in text
    assert "SSA: COLA: last checked 1 February 2027, 28 days ago" in text
    assert "Note: By hand." in text
    assert "irs 2027: last checked 1 January 2027, 59 days ago" in text
    assert "https://irs.gov/x" in text


@pytest.mark.parametrize(
    ("line", "words"),
    [
        ("", "no valid `checked:` date"),
        ("  checked: soon\n", "no valid `checked:` date"),
        ('  checked: "2028-03-01"\n', "in the future"),
    ],
)
def test_a_missing_or_wrong_checked_date_is_due(tmp_path, line, words):
    root = config(tmp_path)
    (root / "uk/release_dates.yaml").write_text(
        f"boe:\n  label: Bank\n{line}  dates: []\n"
    )
    result = reviews.review(TODAY, root, identical)
    assert [e.label for e in result.calendar] == ["Bank"]
    assert words in reviews.markdown(result)


def test_a_file_with_no_entries_stops_the_report(tmp_path):
    root = config(tmp_path)
    (root / "us/release_dates.yaml").write_text("releases: []\n")
    with pytest.raises(reviews.ReviewError, match="us/release_dates.yaml"):
        reviews.review(TODAY, root, identical)


def test_every_checked_date_in_the_real_files_is_read():
    """Counted in the text, so an entry in a new shape cannot be missed."""
    names = reviews.CALENDAR_FILES + reviews.AMOUNTS_FILES
    entries = reviews.read_entries(names)
    assert all(e.checked and e.source for e in entries)
    in_text = 0
    for path in {REPO_ROOT / e.file for e in entries}:
        lines = path.read_text().splitlines()
        in_text += sum(x.strip().startswith("checked:") for x in lines)
    assert len(entries) == in_text > 0
    # no other hand-kept file has them
    for path in reviews.CONFIG_ROOT.glob("*/*.yaml"):
        if path.name not in names:
            assert not any(
                x.strip().startswith("checked:") for x in path.read_text().splitlines()
            ), path


# --- CBO's repos ------------------------------------------------------------


def test_both_pins_are_compared_with_head():
    seen = []

    def get(url):
        seen.append(url)
        return identical(url)

    result = reviews.review(TODAY, get=get)
    assert [p.state for p in result.pins] == ["current", "current"]
    assert seen == [
        f"https://api.github.com/repos/US-CBO/cbo-data/compare/{cbo.CBO_DATA_COMMIT}...HEAD",
        "https://api.github.com/repos/US-CBO/eval-projections/compare/"
        f"{cbo.EVAL_PROJECTIONS_COMMIT}...HEAD",
    ]


TEN_YEAR = "data/budget/ten_year_budget/annual_fy_{}.csv"


@pytest.mark.parametrize(
    ("repo", "files", "start", "words"),
    [
        (cbo.CBO_DATA_REPO, [TEN_YEAR.format("2099-02")], "New baseline", "2099-02"),
        # a correction to an old baseline, and an update without a budget
        (
            cbo.CBO_DATA_REPO,
            [TEN_YEAR.format("2025-01")],
            "The repo has moved",
            "not look",
        ),
        (
            cbo.CBO_DATA_REPO,
            ["data/economic/economic_projections/calendar_2099-09.csv"],
            "The repo has moved",
            "not look",
        ),
        (cbo.CBO_DATA_REPO, ["x"] * 300, "The repo has moved", "by hand"),
        (
            cbo.EVAL_PROJECTIONS_REPO,
            ["input_data/baselines.csv"],
            "The repo has moved",
            "or a correction",
        ),
        (cbo.EVAL_PROJECTIONS_REPO, ["README.md"], "The repo has moved", "not look"),
        (cbo.EVAL_PROJECTIONS_REPO, ["x"] * 300, "The repo has moved", "by hand"),
    ],
)
def test_a_moved_repo_is_a_new_baseline_only_on_evidence(repo, files, start, words):
    pin = reviews.check_pin(repo, "a" * 40, ahead(*files))
    assert pin.state == "moved"
    assert pin.detail.startswith(start) and words in pin.detail


def test_a_moved_repo_alone_opens_the_issue(tmp_path):
    get = ahead("README.md", message="Hi @someone `x` [l](http://e.com)\n\nmore")
    result = reviews.review(TODAY, config(tmp_path), get)
    assert result.needed
    text = reviews.markdown(result)
    # a commit message is shown as code, so it mentions and links nothing
    assert "  - `Hi @someone 'x' [l](http://e.com)`\n" in text


def test_a_rewritten_history_is_moved():
    pin = reviews.check_pin(
        cbo.CBO_DATA_REPO, "a" * 40, lambda url: {"status": "diverged", "commits": []}
    )
    assert pin.state == "moved" and "history has changed" in pin.detail


def failing(url):
    raise FetchError("HTTP 403")


@pytest.mark.parametrize(
    "get", [failing, lambda url: {}, lambda url: [], lambda url: {"status": "new"}]
)
def test_a_failed_call_is_could_not_check(tmp_path, get):
    result = reviews.review(TODAY, config(tmp_path), get)
    assert [p.state for p in result.pins] == ["unknown", "unknown"]
    assert result.needed  # so the workflow does not close the issue
    text = reviews.markdown(result)
    assert text.count("could not check") == 2
    assert "no new commits" not in text


def test_one_failed_call_does_not_hide_the_other_repo(tmp_path):
    def get(url):
        return failing(url) if "cbo-data" in url else identical(url)

    result = reviews.review(TODAY, config(tmp_path), get)
    assert [p.state for p in result.pins] == ["unknown", "current"]


@pytest.mark.parametrize(("status", "calls"), [(404, 1), (503, 3)])
def test_http_errors_are_raised_after_retries(monkeypatch, status, calls):
    seen = []

    def get(url, **kw):
        seen.append(url)
        return reviews.httpx.Response(status)

    monkeypatch.setattr(reviews.httpx, "get", get)
    monkeypatch.setattr(reviews.time, "sleep", lambda s: None)
    with pytest.raises(FetchError, match=str(status)):
        reviews.github_json("https://api.github.com/x")
    assert len(seen) == calls


# --- the command and the workflow -------------------------------------------


@pytest.mark.parametrize("needed", [True, False])
def test_command_writes_the_body_and_the_flag(tmp_path, monkeypatch, capsys, needed):
    result = reviews.Review(TODAY, [], [], [])
    if needed:
        result.pins = [reviews.Pin("a/b", "c" * 40, "unknown", "HTTP 500")]
    monkeypatch.setattr(reviews, "review", lambda today: result)
    monkeypatch.setenv("GITHUB_OUTPUT", str(tmp_path / "out"))
    assert cli.main(["reviews", "--body", str(tmp_path / "body.md")]) == 0
    assert (tmp_path / "body.md").read_text() == capsys.readouterr().out
    assert (tmp_path / "out").read_text() == f"needed={str(needed).lower()}\n"


def test_workflow_reads_only_and_puts_no_expression_in_a_script():
    assert WORKFLOW["permissions"] == {"contents": "read", "issues": "write"}
    assert WORKFLOW["on"]["schedule"] == [{"cron": "17 8 * * 1"}]
    assert "workflow_dispatch" in WORKFLOW["on"]
    for step in WORKFLOW["jobs"]["review"]["steps"]:
        assert "${{" not in step.get("run", "")


@pytest.mark.parametrize(
    ("needed", "open_issue", "command"),
    [
        ("true", "", "issue create --title Review due --assignee vahid-ahmadi"),
        ("true", "12", "issue edit 12 --body-file"),
        ("false", "12", "issue close 12"),
        ("false", "", None),
        ("", "12", None),
    ],
)
def test_workflow_issue_step(tmp_path, needed, open_issue, command):
    """The step's own script, with a stand-in for gh that records its calls."""
    gh = tmp_path / "gh"
    gh.write_text(
        '#!/bin/bash\nif [ "$2" = list ]; then echo "$OPEN_ISSUE"\n'
        'else echo "$*" >> "$CALLS"; fi\n'
    )
    gh.chmod(0o755)
    (tmp_path / "review.md").write_text("text\n")
    script = WORKFLOW["jobs"]["review"]["steps"][-1]["run"]
    subprocess.run(
        ["bash", "-e", "-c", script],
        check=True,
        env={
            "PATH": f"{tmp_path}:{os.environ['PATH']}",
            "RUNNER_TEMP": str(tmp_path),
            "NEEDED": needed,
            "RUN_URL": "https://run",
            "OPEN_ISSUE": open_issue,
            "CALLS": str(tmp_path / "calls"),
        },
    )
    calls = tmp_path / "calls"
    made = calls.read_text().splitlines() if calls.exists() else []
    assert len(made) == (command is not None)
    if command:
        assert made[0].startswith(command)
