import json
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from record_evidence import build_evidence  # noqa: E402

ENV = {"GITHUB_SHA": "c" * 40, "GITHUB_RUN_ID": "123", "GITHUB_RUN_ATTEMPT": "1", "GITHUB_WORKFLOW": "security",
       "GITHUB_REPOSITORY": "o/r", "GITHUB_REF": "refs/pull/1/merge", "GITHUB_EVENT_NAME": "pull_request",
       "GITHUB_ACTOR": "someone", "ImageVersion": "20261201.1"}


class Evidence(unittest.TestCase):
    def test_contains_source_run_and_toolchain(self):
        e = build_evidence(ENV, {"node": "v24.19.0"}, {"unit": "pass"}, now="2026-12-20T00:00:00Z")
        self.assertEqual(e["source"]["commit"], "c" * 40)
        self.assertEqual(e["run"]["id"], "123")
        self.assertEqual(e["run"]["attempt"], "1")
        self.assertEqual(e["toolchain"]["node"], "v24.19.0")
        self.assertEqual(e["results"]["unit"], "pass")
        self.assertEqual(e["runner"]["image"], "20261201.1")
        self.assertEqual(e["recordedAt"], "2026-12-20T00:00:00Z")
        json.dumps(e)

    def test_missing_commit_fails_closed(self):
        env = dict(ENV)
        del env["GITHUB_SHA"]
        with self.assertRaises(ValueError):
            build_evidence(env, {}, {}, now="x")

    def test_malformed_commit_fails_closed(self):
        with self.assertRaises(ValueError):
            build_evidence({**ENV, "GITHUB_SHA": "abc"}, {}, {}, now="x")

    def test_no_environment_value_outside_the_allow_list_is_recorded(self):
        env = {**ENV, "SECRET_TOKEN": "hunter2", "GITHUB_TOKEN": "ghs_x"}
        text = json.dumps(build_evidence(env, {}, {}, now="x"))
        self.assertNotIn("hunter2", text)
        self.assertNotIn("ghs_x", text)

    def test_a_failed_result_is_kept_not_dropped(self):
        e = build_evidence(ENV, {}, {"arch": "fail"}, now="x")
        self.assertEqual(e["results"]["arch"], "fail")


if __name__ == "__main__":
    unittest.main()
