"""Write attributable CI evidence (docs/engineering/phase-4/37). Standard library only.

Records the commit, run, runner image and tool versions for a pipeline run, plus results the workflow passes in
as name=result pairs. Only an allow-list of environment variables is read; nothing else (and so no secret) can
end up in the file. Fails closed if the commit is missing or malformed.
usage: record_evidence.py out.json name=result ...
"""
import json
import os
import re
import subprocess
import sys
from datetime import datetime, timezone


def build_evidence(env, toolchain, results, now):
    sha = env.get("GITHUB_SHA", "")
    if not re.fullmatch(r"[0-9a-f]{40}", sha):
        raise ValueError("GITHUB_SHA is missing or not a full commit SHA; refusing to record evidence")
    return {
        "schemaVersion": 1,
        "recordedAt": now,
        "source": {"repository": env.get("GITHUB_REPOSITORY", ""), "commit": sha, "ref": env.get("GITHUB_REF", "")},
        "run": {"id": env.get("GITHUB_RUN_ID", ""), "attempt": env.get("GITHUB_RUN_ATTEMPT", ""),
                "workflow": env.get("GITHUB_WORKFLOW", ""), "event": env.get("GITHUB_EVENT_NAME", ""),
                "actor": env.get("GITHUB_ACTOR", "")},
        "runner": {"image": env.get("ImageVersion", "")},
        "toolchain": dict(toolchain),
        "results": dict(results),
    }


def _version(*cmd):
    try:
        return subprocess.run(cmd, capture_output=True, text=True, timeout=30).stdout.strip().splitlines()[0]
    except (OSError, IndexError, subprocess.SubprocessError):
        return "unavailable"


def main(argv):
    if len(argv) < 2:
        print("usage: record_evidence.py out.json name=result ...", file=sys.stderr)
        return 2
    results = dict(a.split("=", 1) for a in argv[2:] if "=" in a)
    tools = {"node": _version("node", "--version"), "npm": _version("npm", "--version"),
             "python": _version(sys.executable, "--version"), "git": _version("git", "--version")}
    try:
        evidence = build_evidence(os.environ, tools, results, datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"))
    except ValueError as error:
        print(f"evidence FAILED CLOSED: {error}", file=sys.stderr)
        return 1
    with open(argv[1], "w", encoding="utf-8", newline="\n") as f:
        json.dump(evidence, f, indent=2)
        f.write("\n")
    print(f"evidence recorded for {evidence['source']['commit']}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
