import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from check_migrations import check_file, check_directory  # noqa: E402

HEADER = """-- migration: 001_create_widget
-- domain: widgets
-- purpose: add the widget table
-- compatibility: expand
-- recovery: forward-only: drop the table in a later contract migration
-- tenant-impact: low
"""
GOOD = HEADER + "CREATE TABLE app.widget (tenant_id uuid NOT NULL, id uuid NOT NULL, PRIMARY KEY (tenant_id, id));\n"


def rules(sql, name="001_create_widget.sql"):
    return sorted({v[0] for v in check_file(name, sql)})


class MigrationLint(unittest.TestCase):
    def test_good_migration_is_clean(self):
        self.assertEqual(check_file("001_create_widget.sql", GOOD), [])

    def test_missing_header_fields_are_reported_individually(self):
        sql = GOOD.replace("-- purpose: add the widget table\n", "")
        out = check_file("001_create_widget.sql", sql)
        self.assertEqual([v[0] for v in out], ["MG-01"])
        self.assertIn("purpose", out[0][2])

    def test_bad_compatibility_value_is_rejected(self):
        self.assertEqual(rules(GOOD.replace("compatibility: expand", "compatibility: whatever")), ["MG-01"])

    def test_file_name_must_match_declared_migration_id(self):
        self.assertEqual(rules(GOOD, "002_other.sql"), ["MG-02"])

    def test_destructive_statements_need_contract_and_approval(self):
        for stmt in ("DROP TABLE app.widget;", "ALTER TABLE app.widget DROP COLUMN x;", "TRUNCATE app.widget;",
                     "DELETE FROM app.widget;", "ALTER TABLE app.widget ALTER COLUMN x TYPE bigint;",
                     "DROP SCHEMA app CASCADE;"):
            self.assertIn("MG-03", rules(GOOD + stmt + "\n"), stmt)

    def test_destructive_statement_is_allowed_when_declared_and_approved(self):
        sql = GOOD.replace("compatibility: expand", "compatibility: contract") + "-- destructive-approved: ADR-099\nDROP TABLE app.widget;\n"
        self.assertEqual(check_file("001_create_widget.sql", sql), [])

    def test_delete_with_where_is_not_destructive_by_this_rule(self):
        self.assertNotIn("MG-03", rules(GOOD + "DELETE FROM app.widget WHERE id = '1';\n"))

    def test_index_without_concurrently_needs_acknowledgement(self):
        self.assertIn("MG-04", rules(GOOD + "CREATE INDEX w_idx ON app.widget (id);\n"))
        self.assertIn("MG-04", rules(GOOD + "CREATE UNIQUE INDEX w_idx ON app.widget (tenant_id, id);\n"))
        self.assertNotIn("MG-04", rules(GOOD + "CREATE INDEX CONCURRENTLY w_idx ON app.widget (id);\n"))
        self.assertNotIn("MG-04", rules(GOOD + "-- index-lock-ack: table is new and empty\nCREATE INDEX w_idx ON app.widget (id);\n"))

    def test_not_null_column_without_default_is_flagged(self):
        self.assertIn("MG-05", rules(GOOD + "ALTER TABLE app.widget ADD COLUMN c text NOT NULL;\n"))
        self.assertNotIn("MG-05", rules(GOOD + "ALTER TABLE app.widget ADD COLUMN c text NOT NULL DEFAULT 'x';\n"))
        self.assertNotIn("MG-05", rules(GOOD + "ALTER TABLE app.widget ADD COLUMN c text;\n"))

    def test_tenant_table_without_tenant_id_is_flagged(self):
        self.assertIn("MG-06", rules(HEADER + "CREATE TABLE app.stray (id uuid PRIMARY KEY);\n"))

    def test_tables_outside_the_app_schema_are_not_judged_for_tenant_id(self):
        self.assertNotIn("MG-06", rules(HEADER + "CREATE TABLE app_private.tenant_keys (kid text);\n"))

    def test_isolation_weakening_statements_need_high_impact_and_review(self):
        for stmt in ("ALTER TABLE app.widget DISABLE ROW LEVEL SECURITY;", "ALTER TABLE app.widget NO FORCE ROW LEVEL SECURITY;",
                     "CREATE ROLE r BYPASSRLS;", "SET row_security = off;",
                     "CREATE FUNCTION app.f() RETURNS int LANGUAGE sql SECURITY DEFINER AS 'SELECT 1';",
                     "CREATE POLICY p ON app.widget USING (true);"):
            self.assertIn("MG-07", rules(GOOD + stmt + "\n"), stmt)
        ok = GOOD.replace("tenant-impact: low", "tenant-impact: high\n-- security-review: ADR-030")
        self.assertEqual(check_file("001_create_widget.sql", ok + "SET row_security = off;\n"), [])

    def test_destructive_statements_inside_do_blocks_and_function_bodies_are_seen(self):
        self.assertIn("MG-03", rules(GOOD + "DO $$ BEGIN DROP TABLE app.widget; END $$;\n"))
        self.assertIn("MG-03", rules(GOOD + "CREATE FUNCTION app.f() RETURNS void LANGUAGE plpgsql AS $body$ BEGIN TRUNCATE app.widget; END $body$;\n"))
        self.assertIn("MG-08", rules(GOOD + "DO $$ BEGIN EXECUTE 'DROP TABLE app.widget'; END $$;\n"))
        self.assertNotIn("MG-08", rules(GOOD + "GRANT EXECUTE ON FUNCTION app.f() TO mr_app;\n"))

    def test_a_truncate_trigger_is_not_a_destructive_statement(self):
        self.assertNotIn("MG-03", rules(GOOD + "CREATE TRIGGER t BEFORE TRUNCATE ON app.widget FOR EACH STATEMENT EXECUTE FUNCTION app.f();\n"))
        for body in ("TRUNCATE app.widget;\n", "TRUNCATE TABLE app.widget;\n", "CREATE TABLE x (a int); TRUNCATE app.widget;\n"):
            self.assertIn("MG-03", rules(GOOD + body))

    def test_trigger_definitions_are_not_dynamic_sql(self):
        for body in ("CREATE TRIGGER t BEFORE UPDATE ON app.widget FOR EACH ROW EXECUTE FUNCTION app.f();\n",
                     "CREATE TRIGGER t BEFORE UPDATE ON app.widget FOR EACH ROW EXECUTE PROCEDURE app.f();\n"):
            self.assertNotIn("MG-08", rules(GOOD + body))
        for body in ("DO $$ BEGIN EXECUTE format('DROP TABLE %I', 'x'); END $$;\n",
                     "DO $$ BEGIN EXECUTE 'SELECT 1'; END $$;\n",
                     "DO $$ BEGIN EXECUTE FORMAT('SELECT 1'); END $$;\n"):
            self.assertIn("MG-08", rules(GOOD + body))

    def test_harmless_function_bodies_stay_clean(self):
        self.assertEqual(check_file("001_create_widget.sql", GOOD + "CREATE FUNCTION app.f() RETURNS int LANGUAGE plpgsql AS $$ BEGIN RETURN 1; END $$;\n"), [])

    def test_nobypassrls_is_not_a_weakening(self):
        self.assertNotIn("MG-07", rules(GOOD + "CREATE ROLE r NOLOGIN NOBYPASSRLS;\n"))

    def test_keywords_inside_comments_and_strings_do_not_count(self):
        sql = GOOD + "-- DROP TABLE app.widget;\n/* TRUNCATE app.widget; */\nSELECT 'DROP TABLE x';\n"
        self.assertEqual(check_file("001_create_widget.sql", sql), [])

    def test_directory_must_be_ordered_and_contiguous(self):
        with tempfile.TemporaryDirectory() as d:
            d = Path(d)
            (d / "001_a.sql").write_text(GOOD.replace("001_create_widget", "001_a"))
            (d / "003_c.sql").write_text(GOOD.replace("001_create_widget", "003_c"))
            self.assertEqual({v[0] for v in check_directory(d)}, {"MG-02"})
            (d / "002_b.sql").write_text(GOOD.replace("001_create_widget", "002_b"))
            self.assertEqual(check_directory(d), [])

    def test_duplicate_numbers_are_rejected(self):
        with tempfile.TemporaryDirectory() as d:
            d = Path(d)
            (d / "001_a.sql").write_text(GOOD.replace("001_create_widget", "001_a"))
            (d / "001_b.sql").write_text(GOOD.replace("001_create_widget", "001_b"))
            self.assertIn("MG-02", {v[0] for v in check_directory(d)})

    def test_an_empty_file_fails_closed(self):
        self.assertIn("MG-01", rules(""))


if __name__ == "__main__":
    unittest.main()
