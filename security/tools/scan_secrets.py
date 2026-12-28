"""Scan for secret patterns. Prints locations, never matched values.

Usage: python scan_secrets.py             every blob in every commit
       python scan_secrets.py --worktree  tracked and untracked files that are not ignored
Pattern matching misses unfamiliar formats, so a clean result is not proof of absence.
"""
import os
import re
import subprocess
import sys

PATTERNS = {
    "private-key": r"-----BEGIN [A-Z ]*PRIVATE KEY-----",
    "aws-access-key": r"\b(AKIA|ASIA)[0-9A-Z]{16}\b",
    "github-token": r"\b(gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{50,})",
    "slack-token": r"\bxox[abprs]-[A-Za-z0-9-]{10,}",
    "google-api-key": r"\bAIza[0-9A-Za-z_-]{35}\b",
    "stripe-key": r"\b[sr]k_(live|test)_[A-Za-z0-9]{16,}",
    "model-api-key": r"\bsk-(ant-|proj-)?[A-Za-z0-9_-]{32,}",
    "shopify-token": r"\bshp(at|ss|ca|pa)_[a-fA-F0-9]{32}\b",
    "jwt": r"\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}",
    "url-with-password": r"\b[a-z][a-z0-9+.-]*://[^/\s:@'\"]+:[^/\s@'\"]{3,}@",
    "assigned-secret": r"(?i)\b(password|passwd|secret|api[_-]?key|token)\b\s*[:=]\s*['\"][^'\"\s]{8,}['\"]",
}

# Reviewed false positives in history, which cannot be edited. One exact file version and one rule each: a change to the file
# is a new version and is scanned again. Never add a real secret here; rotate it instead.
REVIEWED = {
    # 2026-12-28: an expected value in a test, "token:t1:p1", built by the test's own stand-in
    ("89b0624a3be2451f13b2137d7625afadb658f9bb", "assigned-secret"),
}


def git(*args):
    return subprocess.run(["git", *args], capture_output=True, check=True).stdout


def find(text):
    return [(name, text.count("\n", 0, m.start()) + 1)
            for name, rx in PATTERNS.items() for m in re.finditer(rx, text)]


def self_test():
    # Built at run time so this file does not trip its own scan.
    seeded = ["AKIA" + "A" * 16, "ghp_" + "a" * 36, "-----BEGIN " + "PRIVATE KEY-----",
              "postgres://user:" + "hunter2x@host/db", "password = " + "'correcthorse'"]
    missed = [s[:6] for s in seeded if not find(s)]
    assert not missed, f"scanner missed seeded secrets: {missed}"


def worktree():
    hits, names = [], git("ls-files", "-co", "--exclude-standard", "-z").decode().split("\0")
    files = [n for n in names if n and os.path.isfile(n)]
    for path in files:
        with open(path, encoding="utf-8", errors="replace") as f:
            hits += [(path, "worktree", name, line) for name, line in find(f.read())]
    return hits, f"{len(files)} files"


def history():
    blobs = {}
    for line in git("rev-list", "--all", "--objects").decode().splitlines():
        sha, _, path = line.partition(" ")
        if path:
            blobs[sha] = path
    hits, scanned = [], 0
    for sha, path in blobs.items():
        if git("cat-file", "-t", sha).strip() != b"blob":
            continue
        scanned += 1
        text = git("cat-file", "blob", sha).decode("utf-8", "replace")
        hits += [(path, sha[:8], name, line) for name, line in find(text) if (sha, name) not in REVIEWED]
    return hits, f"{scanned} blobs in history"


def main():
    self_test()
    hits, what = worktree() if "--worktree" in sys.argv else history()
    for path, sha, name, line in hits:
        print(f"{name}: {path}:{line} (blob {sha})")
    print(f"scanned {what}; {len(hits)} finding(s)")
    return 1 if hits else 0


if __name__ == "__main__":
    sys.exit(main())
