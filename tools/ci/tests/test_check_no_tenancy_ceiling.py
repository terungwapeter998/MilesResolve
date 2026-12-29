import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from check_no_tenancy_ceiling import scan  # noqa: E402


def found(name, text):
    with tempfile.TemporaryDirectory() as d:
        (Path(d) / name).write_text(text, encoding="utf-8")
        return scan(Path(d))


class NoTenancyCeiling(unittest.TestCase):
    def test_a_global_cap_on_how_many_tenants_exist_is_found_in_every_common_spelling(self):
        # Built by concatenation so this file does not contain the patterns it detects.
        m, t = "ma" + "x", "tenant"
        cases = [
            (m.upper() + "_" + t.upper() + "S = 1000", "a.py"),
            (m + "_" + t + "s: 500", "a.yml"),
            ("const " + m + t.capitalize() + "s = 50;", "a.ts"),
            (t + "_limit = 10", "a.py"),
            (t + "s_" + m + " = 10", "a.py"),
            ("limit_" + t + "s = 10", "a.py"),
            ("CHECK ((SELECT count(*) FROM platform.tenant) < 100) -- " + m + " " + t + "s", "a.sql"),
            ("default_" + m + "_" + t + "s = 5", "a.py"),
            (t + "Limit = 5", "a.js"),
            ("CAP_" + t.upper() + "S = 5", "a.py"),
        ]
        for text, name in cases:
            self.assertEqual(len(found(name, text)), 1, text)

    def test_per_tenant_quotas_are_not_a_global_ceiling(self):
        m, t = "ma" + "x", "tenant"
        for text in (m + "_users_per_" + t + " = 50", "rate_limit_per_" + t + " = 10", "per_" + t + "_limit = 10",
                     "perTenantLimit = 10", m + "_requests_per_" + t, t + "_id uuid NOT NULL", "limiter_for_" + t,
                     "tenants_by_region", "list_" + t + "s()", "count_" + t + "s = lambda: 1", "PER_" + t.upper() + "_LIMIT = 5"):
            self.assertEqual(found("a.py", text), [], text)

    def test_documents_and_other_file_types_are_not_scanned(self):
        m, t = "ma" + "x", "tenant"
        self.assertEqual(found("notes.md", m + "_" + t + "s = 5"), [])
        self.assertEqual(found("data.txt", m + "_" + t + "s = 5"), [])

    def test_node_modules_are_not_scanned(self):
        m, t = "ma" + "x", "tenant"
        with tempfile.TemporaryDirectory() as d:
            nm = Path(d) / "node_modules" / "x"
            nm.mkdir(parents=True)
            (nm / "a.js").write_text(m + "_" + t + "s = 5", encoding="utf-8")
            self.assertEqual(scan(Path(d)), [])


if __name__ == "__main__":
    unittest.main()
