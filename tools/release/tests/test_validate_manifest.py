import copy
import hashlib
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from validate_manifest import validate, verify_files  # noqa: E402

SHA = "a" * 64
COMMIT = "c" * 40
GOOD = {
    "schemaVersion": 1,
    "release": {"id": "mr-0.1.0", "version": "0.1.0", "classification": "standard", "target": "staging",
                "createdAt": "2026-12-20T20:00:00Z"},
    "source": {"repository": "https://github.com/terungwapeter998/milesresolve", "commit": COMMIT, "tag": "v0.1.0"},
    "artifacts": [{"name": "tenant-context-0.1.0.tgz", "sha256": SHA, "bytes": 10}],
    "sbom": {"format": "CycloneDX", "file": "sbom.cdx.json", "sha256": SHA},
    "provenance": {"status": "none", "reference": ""},
    "signatures": {"status": "none", "reference": ""},
    "evidence": {"ciRun": "https://github.com/terungwapeter998/milesresolve/actions/runs/1", "testsPassed": True},
    "approvals": [{"role": "owner", "actor": "alice", "at": "2026-12-20T20:30:00Z", "commit": COMMIT}],
    "migrations": ["001_signed_tenant_context"],
}


def codes(m):
    return sorted({e[0] for e in validate(m, today="2026-12-21")})


def mod(**path):
    m = copy.deepcopy(GOOD)
    for dotted, value in path.items():
        keys = dotted.split("__")
        d = m
        for k in keys[:-1]:
            d = d[int(k)] if isinstance(d, list) else d[k]
        if value == "<delete>":
            del d[keys[-1]]
        else:
            d[keys[-1]] = value
    return m


class Manifest(unittest.TestCase):
    def test_good_manifest_for_staging_is_valid(self):
        self.assertEqual(validate(GOOD), [])

    def test_unknown_fields_fail_closed(self):
        self.assertEqual(codes(mod(surprise=1)), ["RM-01"])
        self.assertEqual(codes(mod(release__extra=1)), ["RM-01"])

    def test_missing_section_is_reported(self):
        self.assertEqual(codes(mod(sbom="<delete>")), ["RM-01"])

    def test_schema_version_must_be_one(self):
        self.assertEqual(codes(mod(schemaVersion=2)), ["RM-01"])

    def test_commit_and_digests_must_be_full_hex(self):
        # a changed commit also makes the existing approval stale, so RM-06 is expected as well
        self.assertEqual(codes(mod(source__commit="abc123")), ["RM-02", "RM-06"])
        self.assertEqual(codes(mod(artifacts__0__sha256="abc")), ["RM-02"])
        self.assertEqual(codes(mod(sbom__sha256="G" * 64)), ["RM-02"])

    def test_version_tag_and_id_must_agree(self):
        self.assertEqual(codes(mod(source__tag="v0.2.0")), ["RM-03"])
        self.assertEqual(codes(mod(release__version="0.1")), ["RM-03"])

    def test_classification_must_be_known(self):
        self.assertEqual(codes(mod(release__classification="yolo")), ["RM-03"])

    def test_artifact_names_must_be_unique_and_present(self):
        two = copy.deepcopy(GOOD)
        two["artifacts"].append(copy.deepcopy(two["artifacts"][0]))
        self.assertEqual(codes(two), ["RM-04"])
        self.assertEqual(codes(mod(artifacts=[])), ["RM-04"])

    def test_evidence_statuses_are_honest(self):
        self.assertEqual(codes(mod(provenance__status="attested")), ["RM-05"])
        self.assertEqual(codes(mod(signatures__reference="sig.bundle")), ["RM-05"])
        self.assertEqual(codes(mod(provenance__status="maybe")), ["RM-05"])

    def test_non_standard_releases_need_two_distinct_approvers(self):
        m = mod(release__classification="security")
        self.assertEqual(codes(m), ["RM-06"])
        m["approvals"].append({"role": "security", "actor": "alice", "at": "2026-12-20T21:00:00Z", "commit": COMMIT})
        self.assertEqual(codes(m), ["RM-06"])
        m["approvals"][1]["actor"] = "bob"
        self.assertEqual(codes(m), [])

    def test_an_approval_exception_must_name_a_reference(self):
        m = mod(release__classification="hotfix")
        m["approvalException"] = {"reference": ""}
        self.assertEqual(codes(m), ["RM-06"])
        m["approvalException"] = {"reference": "EXC-001", "expires": "2027-01-15"}
        self.assertEqual(codes(m), [])

    def test_an_expired_approval_exception_does_not_count(self):
        m = mod(release__classification="hotfix")
        m["approvalException"] = {"reference": "EXC-001", "expires": "2026-12-20"}
        self.assertEqual(codes(m), ["RM-06"])
        m["approvalException"]["expires"] = "not-a-date"
        self.assertEqual(codes(m), ["RM-06"])

    def test_an_approval_for_another_commit_is_stale_and_does_not_count(self):
        m = mod(approvals__0__commit="d" * 40)
        self.assertEqual(codes(m), ["RM-06"])
        m2 = copy.deepcopy(GOOD)
        del m2["approvals"][0]["commit"]
        self.assertEqual(codes(m2), ["RM-06"])

    def test_production_requires_attested_provenance_signature_and_passing_tests(self):
        m = mod(release__target="production")
        self.assertEqual(codes(m), ["RM-07"])
        m["provenance"] = {"status": "attested", "reference": "att.json"}
        m["signatures"] = {"status": "signed", "reference": "sig.bundle"}
        self.assertEqual(codes(m), [])
        m["evidence"]["testsPassed"] = False
        self.assertEqual(codes(m), ["RM-07"])

    def test_digests_are_checked_against_real_files(self):
        with tempfile.TemporaryDirectory() as d:
            d = Path(d)
            (d / "tenant-context-0.1.0.tgz").write_bytes(b"0123456789")
            (d / "sbom.cdx.json").write_bytes(b"{}")
            m = copy.deepcopy(GOOD)
            m["artifacts"][0]["sha256"] = hashlib.sha256(b"0123456789").hexdigest()
            m["sbom"]["sha256"] = hashlib.sha256(b"{}").hexdigest()
            self.assertEqual(verify_files(m, d), [])
            (d / "tenant-context-0.1.0.tgz").write_bytes(b"tampered!!")
            self.assertEqual({e[0] for e in verify_files(m, d)}, {"RM-08"})
            (d / "tenant-context-0.1.0.tgz").unlink()
            self.assertEqual({e[0] for e in verify_files(m, d)}, {"RM-08"})


if __name__ == "__main__":
    unittest.main()
