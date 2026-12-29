"""Reproducibility experiment for the tenant-context package (docs/engineering/phase-4/21).

Packs libs/tenant-context twice, the second time from a copy at a different path whose file times have all been
changed, and compares SHA-256 digests. Exit 0 only if the digests are identical. This shows the package is
bit-for-bit reproducible for the SAME npm, Node and operating system and the same line endings. It says nothing
about other environments.
"""
import hashlib
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path

NPM = "npm.cmd" if os.name == "nt" else "npm"


def pack(src, out):
    done = subprocess.run([NPM, "pack", "--pack-destination", str(out), "--json"], cwd=src, capture_output=True, text=True)
    if done.returncode:
        raise SystemExit(f"npm pack failed: {done.stderr.strip()}")
    return out / json.loads(done.stdout)[0]["filename"]


def main():
    src = Path(__file__).resolve().parents[2] / "libs" / "tenant-context"
    with tempfile.TemporaryDirectory() as tmp:
        tmp = Path(tmp)
        (tmp / "a").mkdir()
        (tmp / "b").mkdir()
        copy = tmp / "other-location" / "tenant-context"
        shutil.copytree(src, copy, ignore=shutil.ignore_patterns("node_modules"))
        future = time.time() + 365 * 24 * 3600
        for p in copy.rglob("*"):
            os.utime(p, (future, future))
        first, second = pack(src, tmp / "a"), pack(copy, tmp / "b")
        d1, d2 = (hashlib.sha256(p.read_bytes()).hexdigest() for p in (first, second))
    print(f"A {d1}\nB {d2}")
    if d1 != d2:
        print("NOT bit-for-bit reproducible across path and file times", file=sys.stderr)
        return 1
    print("bit-for-bit identical across path and file times (same npm, Node and OS)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
