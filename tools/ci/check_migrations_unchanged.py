"""Fails when a change edits, renames or removes a migration that the base commit already has. Standard library and git only.

Usage: python tools/ci/check_migrations_unchanged.py <base commit>
An applied migration is never edited: add a new one. (migrate.py refuses a changed file too, but only at deployment.)
Fails closed: a base that cannot be compared is an error.
"""
import re
import subprocess
import sys

MIGRATION = re.compile(r"^libs/[^/]+/sql/[^/]+\.sql$")


def main(argv):
    if len(argv) != 2 or not re.fullmatch(r"[0-9a-f]{40}", argv[1]):
        print(__doc__, file=sys.stderr)
        return 2
    base = argv[1]
    if set(base) == {"0"}:
        print("migrations unchanged: there is no earlier commit to compare with")
        return 0
    done = subprocess.run(["git", "diff", "--name-status", "--no-renames", f"{base}...HEAD", "--", "libs"],
                          capture_output=True, text=True, encoding="utf-8")
    if done.returncode:
        print(f"migrations unchanged FAILED CLOSED: {done.stderr.strip()}", file=sys.stderr)
        return 2
    changed = []
    for line in done.stdout.splitlines():
        status, _, path = line.partition("\t")
        if MIGRATION.match(path) and status != "A":
            changed.append(f"{status} {path}")
    for entry in changed:
        print(f"MU-01 a merged migration was changed: {entry}", file=sys.stderr)
    print(f"migrations unchanged: {len(changed)} violation(s)")
    return 1 if changed else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
