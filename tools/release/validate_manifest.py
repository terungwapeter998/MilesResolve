"""Release manifest validator (docs/engineering/phase-4/31 and 32). Standard library only.

The manifest names an artifact and the evidence behind it. It contains only fields that can be filled in
truthfully by the build today: provenance and signature fields say 'none' until a real attestation or
signature exists, and a production release is refused unless both do.

RM-01 structure or unknown field   RM-02 commit or digest not full hex   RM-03 version, tag, id or classification
RM-04 artifacts missing or duplicated   RM-05 provenance or signature status dishonest   RM-06 approvals (distinct, for this commit, exception unexpired)
RM-07 production requirements   RM-08 file digest or size does not match (verify_files)
"""
import hashlib
import json
import re
import sys
from datetime import date
from pathlib import Path

CLASSES = {"standard", "patch", "security", "hotfix", "emergency", "database-only", "infrastructure-only"}
TWO_APPROVERS = {"security", "hotfix", "emergency", "database-only"}
SECTIONS = {
    "schemaVersion": None,
    "release": {"id", "version", "classification", "target", "createdAt"},
    "source": {"repository", "commit", "tag"},
    "artifacts": None,
    "sbom": {"format", "file", "sha256"},
    "provenance": {"status", "reference"},
    "signatures": {"status", "reference"},
    "evidence": {"ciRun", "testsPassed"},
    "approvals": None,
    "migrations": None,
    "approvalException": {"reference", "expires"},
}
REQUIRED = set(SECTIONS) - {"approvalException"}
HEX40, HEX64 = re.compile(r"^[0-9a-f]{40}$"), re.compile(r"^[0-9a-f]{64}$")
SEMVER = re.compile(r"^\d+\.\d+\.\d+$")


def validate(m, today=None):
    today = today or date.today().isoformat()
    found = []

    def add(code, msg):
        found.append((code, msg))

    if not isinstance(m, dict):
        return [("RM-01", "manifest must be an object")]
    for key in m:
        if key not in SECTIONS:
            add("RM-01", f"unknown top-level field '{key}'")
    for key in REQUIRED - set(m):
        add("RM-01", f"missing section '{key}'")
    if m.get("schemaVersion") != 1:
        add("RM-01", "schemaVersion must be 1")
    for name, allowed in SECTIONS.items():
        if allowed and isinstance(m.get(name), dict):
            for k in m[name]:
                if k not in allowed:
                    add("RM-01", f"unknown field '{name}.{k}'")
            for k in allowed - set(m[name]) if name != "approvalException" else ():
                add("RM-01", f"missing field '{name}.{k}'")
    if found:
        return found

    rel, src = m["release"], m["source"]
    if not HEX40.match(str(src["commit"])):
        add("RM-02", "source.commit must be a full 40-character lowercase hex SHA")
    if not HEX64.match(str(m["sbom"]["sha256"])):
        add("RM-02", "sbom.sha256 must be 64 lowercase hex characters")
    arts = m["artifacts"] if isinstance(m["artifacts"], list) else []
    if not arts:
        add("RM-04", "at least one artifact is required")
    names = [a.get("name") for a in arts if isinstance(a, dict)]
    if len(names) != len(set(names)):
        add("RM-04", "artifact names must be unique")
    for a in arts:
        if not isinstance(a, dict) or not HEX64.match(str(a.get("sha256"))):
            add("RM-02", f"artifact '{a.get('name') if isinstance(a, dict) else a}' sha256 must be 64 lowercase hex characters")
    if not SEMVER.match(str(rel["version"])):
        add("RM-03", "release.version must be MAJOR.MINOR.PATCH")
    elif src["tag"] != f"v{rel['version']}":
        add("RM-03", f"source.tag must be v{rel['version']}")
    if rel["classification"] not in CLASSES:
        add("RM-03", f"release.classification must be one of {sorted(CLASSES)}")
    if rel["target"] not in ("staging", "production"):
        add("RM-03", "release.target must be staging or production")

    for section in ("provenance", "signatures"):
        status, ref = m[section]["status"], m[section]["reference"]
        ok = ("attested" if section == "provenance" else "signed")
        if status not in ("none", ok):
            add("RM-05", f"{section}.status must be 'none' or '{ok}'")
        elif status == ok and not ref:
            add("RM-05", f"{section}.status is '{ok}' but no reference is given")
        elif status == "none" and ref:
            add("RM-05", f"{section}.status is 'none' but a reference is present")

    exc = m.get("approvalException")
    exception_ok = False
    if exc is not None:
        try:
            alive = exc.get("expires") and date.fromisoformat(str(exc["expires"])).isoformat() >= today
        except ValueError:
            alive = False
        exception_ok = bool(exc.get("reference") and alive)
        if not exception_ok:
            add("RM-06", "approvalException needs a reference and an expiry date that has not passed")
    # an approval counts only for the commit it was given on; a later commit needs a new approval
    actors = {a.get("actor") for a in m["approvals"]
              if isinstance(a, dict) and a.get("actor") and a.get("commit") == src["commit"]}
    need = 2 if rel["classification"] in TWO_APPROVERS else 1
    if len(actors) < need and not exception_ok:
        add("RM-06", f"{rel['classification']} releases need {need} distinct approver(s) for commit {src['commit'][:7]}; found {len(actors)}")

    if rel["target"] == "production":
        if m["provenance"]["status"] != "attested" or m["signatures"]["status"] != "signed":
            add("RM-07", "production requires attested provenance and a signature")
        if m["evidence"]["testsPassed"] is not True or not str(m["evidence"]["ciRun"]).startswith("https://"):
            add("RM-07", "production requires passing tests and an https CI run reference")
    return found


def verify_files(m, directory):
    directory, found = Path(directory), []
    items = [(a["name"], a["sha256"], a.get("bytes")) for a in m.get("artifacts", [])]
    items.append((m["sbom"]["file"], m["sbom"]["sha256"], None))
    for name, digest, size in items:
        path = directory / name
        if not path.is_file():
            found.append(("RM-08", f"{name}: file not found"))
            continue
        data = path.read_bytes()
        if hashlib.sha256(data).hexdigest() != digest:
            found.append(("RM-08", f"{name}: sha256 does not match the manifest"))
        elif size is not None and len(data) != size:
            found.append(("RM-08", f"{name}: size {len(data)} does not match the manifest ({size})"))
    return found


def main(argv):
    if len(argv) < 2:
        print("usage: validate_manifest.py manifest.json [artifact-directory]", file=sys.stderr)
        return 2
    try:
        manifest = json.loads(Path(argv[1]).read_text(encoding="utf-8"))
    except (OSError, ValueError) as error:
        print(f"RM-01 manifest unreadable: {error}", file=sys.stderr)
        return 2
    problems = validate(manifest)
    if not problems and len(argv) > 2:
        problems = verify_files(manifest, argv[2])
    for code, message in problems:
        print(f"{code} {message}", file=sys.stderr)
    print(f"release manifest: {len(problems)} violation(s)")
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
