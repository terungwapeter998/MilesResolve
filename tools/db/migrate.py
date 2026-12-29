"""Applies the migrations in db/manifest.txt and records each one. Standard library and psql only.

Usage: PGHOST=.. PGPORT=.. PGDATABASE=.. PGUSER=<superuser> python tools/db/migrate.py [--status | --mark <path>]
An applied file that has since changed, or a lock left by another run, stops it. --mark records a migration that is already
in the database (for example one built before this runner existed) without running it.
"""
import hashlib
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]


def psql(*args, sql=None):
    return subprocess.run(["psql", "-X", "-q", "-t", "-A", "-v", "ON_ERROR_STOP=1", *args], input=sql,
                          capture_output=True, text=True, encoding="utf-8")


def must(sql):
    done = psql(sql=sql)
    if done.returncode:
        sys.exit(done.stderr.strip())
    return [x for x in done.stdout.splitlines() if x]


def manifest():
    listed = [x.strip() for x in (ROOT / "db" / "manifest.txt").read_text(encoding="utf-8").splitlines()
              if x.strip() and not x.startswith("#")]
    found = sorted(p.relative_to(ROOT).as_posix() for p in ROOT.glob("libs/*/sql/*.sql"))
    if sorted(listed) != found:
        sys.exit(f"manifest and migration files differ: {sorted(set(listed) ^ set(found))}")
    return listed


def digest(path):
    return hashlib.sha256((ROOT / path).read_bytes().replace(b"\r\n", b"\n")).hexdigest()


def record(path):
    must(f"INSERT INTO mr_meta.schema_migration (name, sha256) VALUES ('{path}', '{digest(path)}')")


def main(argv):
    listed = manifest()
    must("SET client_min_messages = warning; CREATE SCHEMA IF NOT EXISTS mr_meta; "
         "CREATE TABLE IF NOT EXISTS mr_meta.schema_migration (name text PRIMARY KEY, sha256 text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now()); "
         "CREATE TABLE IF NOT EXISTS mr_meta.lock (one boolean PRIMARY KEY DEFAULT true CHECK (one), at timestamptz NOT NULL DEFAULT now())")
    applied = dict(line.split("|") for line in must("SELECT name, sha256 FROM mr_meta.schema_migration"))
    changed = [p for p in applied if p not in listed or applied[p] != digest(p)]
    if changed:
        sys.exit(f"applied migrations have changed or gone: {changed}. Never edit an applied migration; add a new one.")
    if "--status" in argv:
        for path in listed:
            print(("applied " if path in applied else "pending ") + path)
        return 0
    if psql(sql="INSERT INTO mr_meta.lock DEFAULT VALUES").returncode:
        sys.exit("another run holds the lock (mr_meta.lock); remove the row only if no run is active")
    try:
        if "--mark" in argv:
            path = argv[argv.index("--mark") + 1]
            if path not in listed or path in applied:
                sys.exit("--mark needs a pending migration from the manifest")
            record(path)
            print(f"marked {path}")
            return 0
        for path in listed:
            if path in applied:
                continue
            done = psql("-f", str(ROOT / path))
            if done.returncode:
                sys.exit(f"failed: {path}\n{done.stderr.strip()}")
            record(path)
            print(f"applied {path}")
    finally:
        must("DELETE FROM mr_meta.lock")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
