"""Fail if a test file skips, marks todo, expects failure, or focuses (.only) a test (docs/engineering/phase-4/16).

A green run that silently skipped tests is not evidence. The runners exit 0 on skips, so this is checked
statically. Standard library only. There is no ignore syntax: remove the skip or record a dated exception.
"""
import re
import sys
from pathlib import Path

JS_TEST = re.compile(r"\.test\.(?:[cm]?[jt]s|[jt]sx)$")
JS_BAD = re.compile(r"\b(?:test|it|describe|suite)\.(?:skip|todo|only)\b|\bt\.(?:skip|todo)\(|\b(?:skip|todo):\s*(?:true|['\"])")
PY_BAD = re.compile(r"@unittest\.(?:skip|skipIf|skipUnless|expectedFailure)\b|\.skipTest\(|pytest\.mark\.(?:skip|skipif|xfail)\b")


def scan(root):
    found = []
    for path in sorted(Path(root).rglob("*")):
        if "node_modules" in path.parts or not path.is_file():
            continue
        if JS_TEST.search(path.name):
            pattern = JS_BAD
        elif path.name.startswith("test_") and path.suffix == ".py":
            pattern = PY_BAD
        else:
            continue
        for n, line in enumerate(path.read_text(encoding="utf-8").splitlines(), 1):
            code = re.sub(r"//.*$|#.*$", "", line)
            if pattern.search(code):
                found.append((str(path), n, line.strip()))
    return found


def main(argv):
    repo = Path(argv[1]).resolve() if len(argv) > 1 else Path(__file__).resolve().parents[2]
    problems = [p for d in ("libs", "modules", "apps", "tools", "security") for p in scan(repo / d)]
    for path, n, line in problems:
        print(f"SK-01 {Path(path).relative_to(repo).as_posix()}:{n}: skipped, todo, expected-failure or focused test: {line}", file=sys.stderr)
    print(f"test skips: {len(problems)} violation(s)")
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
