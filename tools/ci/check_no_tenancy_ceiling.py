"""Fail if code or configuration encodes a global tenant-count ceiling (Phase 5 Law 14, gate 21).

Per-tenant quotas, rate limits and workload limits are allowed and are not matched. A global cap on how many tenants may
exist must come from measured capacity and an approved decision, never from a constant. There is no ignore syntax:
rename the identifier or record a dated exception (docs/engineering/phase-4/39). Standard library only.
"""
import re
import sys
from pathlib import Path

SUFFIXES = {".py", ".mjs", ".js", ".ts", ".sql", ".yml", ".yaml", ".json", ".sh", ".toml"}
ROOTS = ("libs", "tools", "security", ".github", "architecture", "db", "src", "apps", "services")
N = r"(?<![A-Za-z0-9])"
PATTERNS = [
    re.compile(N + r"(?:max|maximum|limit|cap|ceiling)[_-](?:number[_-]of[_-])?tenants?(?![A-Za-z0-9])"),
    re.compile(N + r"(?<!per[_-])tenants?[_-](?:count[_-])?(?:max|maximum|limit|ceiling|cap)(?![A-Za-z0-9])"),
    re.compile(N + r"(?:MAX|MAXIMUM|LIMIT|CAP|CEILING)_(?:NUMBER_OF_)?TENANTS?(?![A-Za-z0-9])"),
    re.compile(N + r"(?<!PER_)TENANTS?_(?:COUNT_)?(?:MAX|MAXIMUM|LIMIT|CEILING|CAP)(?![A-Za-z0-9])"),
    re.compile(N + r"(?:max|limit|cap|ceiling)Tenants?(?![a-z])"),
    re.compile(N + r"tenants?(?:Max|Limit|Cap|Ceiling)(?![a-z])"),
    re.compile(r"(?i)(?<![a-z0-9])(?:max|maximum)\s+tenants?(?![a-z0-9])"),
]


def scan(root):
    found = []
    for path in sorted(Path(root).rglob("*")):
        if "node_modules" in path.parts or not path.is_file() or path.suffix not in SUFFIXES:
            continue
        for n, line in enumerate(path.read_text(encoding="utf-8", errors="replace").splitlines(), 1):
            if any(p.search(line) for p in PATTERNS):
                found.append((str(path), n, line.strip()))
    return found


def main(argv):
    repo = Path(__file__).resolve().parents[2]
    problems = []
    for name in ROOTS:
        if (repo / name).is_dir():
            problems += scan(repo / name)
    for path, n, line in problems:
        print(f"TC-01 {Path(path).relative_to(repo).as_posix()}:{n}: possible global tenant-count ceiling: {line[:120]}", file=sys.stderr)
    print(f"tenant ceiling: {len(problems)} violation(s)")
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
