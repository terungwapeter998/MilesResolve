import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from check_no_skips import scan  # noqa: E402


def found(name, text):
    with tempfile.TemporaryDirectory() as d:
        (Path(d) / name).write_text(text, encoding="utf-8")
        return scan(Path(d))


class NoSkips(unittest.TestCase):
    def test_clean_files_pass(self):
        self.assertEqual(found("a.test.ts", 'test("x", () => {});\n'), [])
        self.assertEqual(found("test_a.py", "class T:\n    def test_x(self):\n        pass\n"), [])

    def test_javascript_skips_and_todos_are_found(self):
        for text in ('test.skip("x", () => {});', 'it.skip("x", () => {});', 'describe.skip("x", () => {});',
                     'test("x", { skip: true }, () => {});', 'test("x", { todo: "later" }, () => {});',
                     'test("x", async (t) => { t.skip("no"); });', 'test.todo("x");', 'test.only("x", () => {});', 'it.only("x", () => {});'):
            self.assertEqual(len(found("a.test.mjs", text)), 1, text)

    def test_python_skips_are_found(self):
        # built by concatenation so this file does not itself contain the patterns it detects
        u, m = "@unit" + "test.", "pytest" + ".mark."
        for text in (u + "skip('x')\ndef test_a(self): pass", u + "skipIf(True, 'x')\ndef test_a(self): pass",
                     "def test_a(self):\n    self.skip" + "Test('no')", "import pytest\n@" + m + "skip\ndef test_a(): pass",
                     u + "expectedFailure\ndef test_a(self): pass"):
            self.assertEqual(len(found("test_a.py", text)), 1, text)

    def test_word_skip_in_prose_or_names_is_not_a_skip(self):
        self.assertEqual(found("a.test.ts", 'test("skipped steps are reported", () => {}); // we never skip\n'), [])

    def test_non_test_files_are_ignored(self):
        self.assertEqual(found("helper.ts", 'test.skip("x");'), [])


if __name__ == "__main__":
    unittest.main()
