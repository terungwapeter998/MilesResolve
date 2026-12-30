"""Fails when a recorded engineering exception has expired or is not filled in (docs/engineering/phase-4/39). Standard library
only.

Exceptions live in architecture/engineering-exceptions.json. Each has id, rule, justification, compensating_control,
approver, scope, evidence, start and expires (calendar dates; at most 90 days apart). Exceptions that end at an event
rather than a date (SR-03) stay in the phase documents and are not checked here.
"""
import datetime
import json
import sys
from pathlib import Path

FIELDS = ("id", "rule", "justification", "compensating_control", "approver", "scope", "evidence", "start", "expires")
MAX_DAYS = 90


def check(entries, today):
    problems = []
    for n, entry in enumerate(entries):
        name = entry.get("id") if isinstance(entry, dict) else None
        name = name or f"entry {n + 1}"
        missing = [f for f in FIELDS if not isinstance(entry, dict) or not str(entry.get(f) or "").strip()]
        if missing:
            problems.append(f"EX-01 {name}: missing {', '.join(missing)}")
            continue
        try:
            start, end = datetime.date.fromisoformat(entry["start"]), datetime.date.fromisoformat(entry["expires"])
        except (TypeError, ValueError):
            problems.append(f"EX-02 {name}: start and expires must be calendar dates (YYYY-MM-DD)")
            continue
        if not 0 <= (end - start).days <= MAX_DAYS:
            problems.append(f"EX-03 {name}: an exception lasts at most {MAX_DAYS} days")
        if end < today:
            problems.append(f"EX-04 {name}: expired on {end.isoformat()}")
    return problems


def main(argv):
    path = Path(argv[1]) if len(argv) > 1 else Path(__file__).resolve().parents[2] / "architecture" / "engineering-exceptions.json"
    try:
        entries = json.loads(path.read_text(encoding="utf-8"))["exceptions"]
        assert isinstance(entries, list)
    except (OSError, ValueError, KeyError, TypeError, AssertionError):
        print(f"engineering exceptions FAILED CLOSED: cannot read {path}", file=sys.stderr)
        return 2
    problems = check(entries, datetime.datetime.now(datetime.timezone.utc).date())
    for problem in problems:
        print(problem, file=sys.stderr)
    print(f"engineering exceptions: {len(entries)} recorded, {len(problems)} problem(s)")
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
