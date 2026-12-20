"""Static policy check for GitHub Actions workflows (docs/engineering/phase-4/18). Standard library only.

A line-oriented reader, not a YAML parser: it understands the block style these workflows use and fails
closed (WF-00) when the structure is not what it expects. Rules:
WF-00 unreadable structure   WF-01 action not pinned to a full commit SHA   WF-02 no or too broad top-level permissions
WF-03 job without explicit permissions   WF-04 job without timeout-minutes   WF-05 pull_request_target
WF-06 untrusted context interpolated into a run script   WF-07 checkout persists credentials
WF-08 secrets used in a workflow that runs on pull requests   WF-09 continue-on-error (lets a failed gate pass)
"""
import re
import sys
from pathlib import Path

SHA = re.compile(r"@[0-9a-f]{40}\b")
DIGEST = re.compile(r"@sha256:[0-9a-f]{64}\b")
UNTRUSTED = re.compile(
    r"\$\{\{\s*(?:github\.head_ref"
    r"|github\.event\.(?:pull_request|issue|comment|review|review_comment|discussion)\.(?:title|body|head\.ref|head\.label|head\.repo\.default_branch)"
    r"|github\.event\.head_commit\.(?:message|author\.(?:email|name))"
    r"|github\.event\.(?:commits|pages)\b"
    r"|github\.event\.workflow_run\.(?:head_branch|head_commit))")
SECRET = re.compile(r"\$\{\{\s*secrets\.(?!GITHUB_TOKEN\b)")


def _strip(line):
    out, quote = [], None
    for i, ch in enumerate(line):
        if quote:
            if ch == quote:
                quote = None
        elif ch in "\"'":
            quote = ch
        elif ch == "#" and (i == 0 or line[i - 1] in " \t"):
            break
        out.append(ch)
    return "".join(out).rstrip()


def _unquoted(line):
    return re.sub(r"\"[^\"]*\"|'[^']*'", "''", line)


def _indent(line):
    return len(line) - len(line.lstrip(" "))


def check_text(text, name):
    found = []

    def add(rule, line_no, message):
        found.append((rule, f"{name}:{line_no}", message))

    raw = text.splitlines()
    lines = [(n + 1, _strip(l)) for n, l in enumerate(raw)]
    lines = [(n, l) for n, l in lines if l.strip()]
    top = {l.split(":")[0].strip(): n for n, l in lines if _indent(l) == 0 and ":" in l and not l.lstrip().startswith("-")}
    if "jobs" not in top or ("on" not in top and "true" not in top) or any("{" in l.split(":", 1)[-1] and _indent(l) <= 2 and l.split(":")[0].strip() in ("jobs", "on") for _, l in lines):
        add("WF-00", 1, "structure not recognised (needs block-style top-level 'on' and 'jobs'); failing closed")
        return found

    for n, l in lines:
        u = _unquoted(l)
        if (re.search(r"(^|[\s:,\[{])&[A-Za-z0-9_-]+", u) or re.search(r"(^|[\s:,\[{-])\*[A-Za-z0-9_-]+", u)
                or "<<:" in u or re.search(r"[\[{][^#]*\b(uses|run):", u) or re.search(r"\b(steps|jobs):\s*[\[{]", u)):
            add("WF-00", n, "YAML anchors, aliases, merge keys or flow-style steps cannot be checked by this reader; failing closed")
            return found

    # top-level permissions
    perm_line = next(((n, l) for n, l in lines if _indent(l) == 0 and l.startswith("permissions")), None)
    if perm_line is None:
        add("WF-02", 1, "no top-level permissions; the default token may be broad")
    elif re.match(r"permissions:\s*(write-all|read-all)?\s*$", perm_line[1]) is None and perm_line[1].split(":", 1)[1].strip():
        add("WF-02", perm_line[0], "top-level permissions must be an explicit block")
    elif "write-all" in perm_line[1]:
        add("WF-02", perm_line[0], "write-all permissions")

    # triggers
    on_block = []
    in_on = False
    for n, l in lines:
        if _indent(l) == 0:
            in_on = l.split(":")[0].strip() in ("on", "true")
            if in_on:
                on_block.append((n, l))
        elif in_on:
            on_block.append((n, l))
    on_text = "\n".join(l for _, l in on_block)
    runs_on_prs = "pull_request" in on_text
    for n, l in on_block:
        if "pull_request_target" in l:
            add("WF-05", n, "pull_request_target runs with repository secrets and write access on untrusted code")

    # jobs
    job_starts = [(n, l) for n, l in lines if _indent(l) == 2 and l.strip().endswith(":") and n > top["jobs"]]
    for i, (jn, jl) in enumerate(job_starts):
        end = job_starts[i + 1][0] if i + 1 < len(job_starts) else 10**9
        body = [(n, l) for n, l in lines if jn < n < end and not (_indent(l) == 0)]
        if not any(_indent(l) == 4 and l.strip().startswith("permissions:") for _, l in body):
            add("WF-03", jn, f"job {jl.strip()[:-1]} has no explicit permissions")
        if not any(_indent(l) == 4 and l.strip().startswith("timeout-minutes:") for _, l in body):
            add("WF-04", jn, f"job {jl.strip()[:-1]} has no timeout-minutes")

    # steps: pinning, checkout, run bodies, secrets
    i = 0
    while i < len(lines):
        n, l = lines[i]
        s = l.strip()
        m = re.match(r"-?\s*uses:\s*(\S+)", s)
        if m:
            ref = m.group(1).strip("\"'")
            if not (ref.startswith("./") or SHA.search(ref) or (ref.startswith("docker://") and DIGEST.search(ref))):
                add("WF-01", n, f"'{ref}' is not pinned to a full commit SHA")
            if ref.startswith("actions/checkout@"):
                step_indent = _indent(l) if s.startswith("-") else _indent(l) - 2
                j, block = i + 1, [s]
                while j < len(lines) and _indent(lines[j][1]) > step_indent:
                    block.append(lines[j][1].strip())
                    j += 1
                if "persist-credentials: false" not in block:
                    add("WF-07", n, "checkout must set persist-credentials: false")
        rm = re.match(r"(-\s*)?run:\s*(.*)$", s)
        if rm:
            key_indent = _indent(l) + (2 if rm.group(1) else 0)
            body = [rm.group(2)]
            j = i + 1
            while j < len(lines) and _indent(lines[j][1]) > key_indent:
                body.append(lines[j][1])
                j += 1
            if UNTRUSTED.search("\n".join(body)):
                add("WF-06", n, "untrusted event data is interpolated into a shell script; pass it through env instead")
        if re.match(r"continue-on-error:\s*(?!false\b)\S", s):
            add("WF-09", n, "continue-on-error lets a failed step or job pass; remove it or make the step a non-gate by design in a separate job")
        if runs_on_prs and SECRET.search(l):
            add("WF-08", n, "secrets referenced in a workflow that runs on pull requests")
        i += 1
    return found


def main(argv):
    root = Path(argv[1]) if len(argv) > 1 else Path(__file__).resolve().parents[2]
    files = sorted((root / ".github" / "workflows").glob("*.y*ml"))
    if not files:
        print("workflow policy FAILED CLOSED: no workflows found", file=sys.stderr)
        return 2
    problems = []
    for f in files:
        problems += check_text(f.read_text(encoding="utf-8"), f.relative_to(root).as_posix())
    for rule, where, message in problems:
        print(f"{rule} {where}: {message}", file=sys.stderr)
    print(f"workflow policy: {len(files)} workflow(s), {len(problems)} violation(s)")
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
