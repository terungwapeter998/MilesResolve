"""A suite nobody runs and a migration no suite applies both look like a pass. These catch that."""
import re
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "tools" / "ci"))
import check_no_skips  # noqa: E402

RLS = ROOT / "security" / "tests" / "rls"


class SuitesAreWired(unittest.TestCase):
    def test_every_database_suite_is_its_own_workflow_step(self):
        workflow = (ROOT / ".github" / "workflows" / "security.yml").read_text(encoding="utf-8")
        steps = set(re.findall(r"^\s*- run: python3 security/tests/rls/(run_\w+\.py)\s*$", workflow, re.M))
        self.assertEqual(steps, {p.name for p in RLS.glob("run_*.py")})

    def test_every_migration_is_applied_by_the_suites(self):
        sources = "".join(p.read_text(encoding="utf-8") for p in RLS.glob("*.py"))
        manifest = (ROOT / "db" / "manifest.txt").read_text(encoding="utf-8").split("\n")
        # the foundation is applied only by the migration runner itself, which the event suite exercises
        missing = [m for m in (x.strip() for x in manifest)
                   if m and not m.startswith("#") and m != "libs/foundation/sql/001_foundation.sql"
                   and f'"{Path(m).name}"' not in sources]
        self.assertEqual(missing, [])

    def test_skips_are_looked_for_where_the_tests_are(self):
        for folder in ("modules", "apps"):
            with tempfile.TemporaryDirectory() as temp:
                bad = Path(temp) / folder / "x.test.ts"
                bad.parent.mkdir(parents=True)
                bad.write_text('test.skip("later", () => {});\n', encoding="utf-8")
                self.assertEqual(check_no_skips.main(["check", temp]), 1, folder)


if __name__ == "__main__":
    unittest.main()
