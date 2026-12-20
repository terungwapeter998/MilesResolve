import sys
import textwrap
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from check_workflows import check_text  # noqa: E402

SHA = "11bd71901bbe5b1630ceea73d27597364c9af683"
GOOD = f"""
name: ok
on:
  pull_request:
  push:
    branches: [main]
permissions:
  contents: read
concurrency:
  group: ${{{{ github.workflow }}}}-${{{{ github.ref }}}}
  cancel-in-progress: true
jobs:
  a:
    runs-on: ubuntu-24.04
    timeout-minutes: 10
    permissions:
      contents: read
    steps:
      - uses: actions/checkout@{SHA} # v4.2.2
        with:
          persist-credentials: false
      - run: python3 --version
"""


def rules(text):
    return sorted({v[0] for v in check_text(textwrap.dedent(text), "w.yml")})


class WorkflowLint(unittest.TestCase):
    def test_good_workflow_is_clean(self):
        self.assertEqual(check_text(GOOD, "w.yml"), [])

    def test_action_pinned_to_tag_is_rejected(self):
        self.assertEqual(rules(GOOD.replace(SHA + " # v4.2.2", "v4")), ["WF-01"])

    def test_action_pinned_to_branch_is_rejected(self):
        self.assertEqual(rules(GOOD.replace(SHA + " # v4.2.2", "main")), ["WF-01"])

    def test_local_actions_are_allowed(self):
        self.assertEqual(check_text(GOOD.replace("actions/checkout@" + SHA + " # v4.2.2", "./.github/actions/x"), "w.yml"), [])

    def test_missing_top_level_permissions_is_rejected(self):
        self.assertIn("WF-02", rules(GOOD.replace("permissions:\n  contents: read\nconcurrency", "concurrency")))

    def test_write_all_is_rejected(self):
        self.assertIn("WF-02", rules(GOOD.replace("permissions:\n  contents: read\nconcurrency", "permissions: write-all\nconcurrency")))

    def test_job_without_permissions_is_rejected(self):
        self.assertIn("WF-03", rules(GOOD.replace("    permissions:\n      contents: read\n    steps", "    steps")))

    def test_job_without_timeout_is_rejected(self):
        self.assertIn("WF-04", rules(GOOD.replace("    timeout-minutes: 10\n", "")))

    def test_pull_request_target_is_rejected(self):
        self.assertIn("WF-05", rules(GOOD.replace("  pull_request:\n", "  pull_request_target:\n")))

    def test_untrusted_context_in_run_is_rejected(self):
        for expr in ("github.event.pull_request.title", "github.head_ref", "github.event.head_commit.message",
                     "github.event.issue.body", "github.event.pull_request.head.ref"):
            bad = GOOD.replace("python3 --version", 'echo "${{ ' + expr + ' }}"')
            self.assertIn("WF-06", rules(bad), expr)

    def test_safe_context_in_run_is_allowed(self):
        self.assertEqual(check_text(GOOD.replace("python3 --version", 'echo "${{ github.sha }}"'), "w.yml"), [])

    def test_checkout_must_not_persist_credentials(self):
        self.assertIn("WF-07", rules(GOOD.replace("persist-credentials: false", "persist-credentials: true")))
        self.assertIn("WF-07", rules(GOOD.replace("        with:\n          persist-credentials: false\n", "")))

    def test_secrets_in_pull_request_workflow_are_rejected(self):
        self.assertIn("WF-08", rules(GOOD.replace("python3 --version", 'echo "${{ secrets.TOKEN }}"')))

    def test_continue_on_error_is_rejected_so_a_failed_gate_cannot_pass(self):
        bad = GOOD.replace("      - run: python3 --version", "      - run: python3 --version\n        continue-on-error: true")
        self.assertIn("WF-09", rules(bad))
        self.assertIn("WF-09", rules(GOOD.replace("    timeout-minutes: 10", "    timeout-minutes: 10\n    continue-on-error: true")))
        self.assertNotIn("WF-09", rules(GOOD.replace("      - run: python3 --version", "      - run: python3 --version\n        continue-on-error: false")))

    def test_flow_style_steps_cannot_hide_an_unpinned_action(self):
        bad = GOOD.replace("    steps:\n", "    steps: [{uses: actions/checkout@v4}]\n    xsteps:\n")
        self.assertIn("WF-00", rules(bad))

    def test_yaml_anchors_and_merge_keys_fail_closed(self):
        self.assertIn("WF-00", rules(GOOD.replace("name: ok", "name: &n ok")))
        self.assertIn("WF-00", rules(GOOD.replace("name: ok", "base: &b {a: 1}\nname: ok\nmore:\n  <<: *b")))

    def test_unparseable_workflow_fails_closed(self):
        self.assertIn("WF-00", rules("a: [unclosed"))


if __name__ == "__main__":
    unittest.main()
