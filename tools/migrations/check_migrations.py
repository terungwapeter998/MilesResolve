"""Static safety check for SQL migrations (docs/engineering/phase-4/25 and 26). Standard library only.

A migration is a reviewed, ordered change with declared compatibility and recovery. This checks the declaration
and a set of statement patterns. It does not execute SQL and does not replace running the migration against a
real database (security/tests/rls does that for the tenant-isolation checks).

MG-01 header incomplete   MG-02 name, id or ordering   MG-03 destructive statement without contract + approval
MG-04 index without CONCURRENTLY and no acknowledgement   MG-05 NOT NULL column added without default
MG-06 table in the app schema without tenant_id   MG-07 isolation-weakening statement without high impact + review   MG-08 dynamic SQL (EXECUTE) without review
"""
import re
import sys
from pathlib import Path

REQUIRED = ("migration", "domain", "purpose", "compatibility", "recovery", "tenant-impact")
NAME = re.compile(r"^(\d{3,})_([a-z0-9_]+)\.sql$")


def _comments(sql):
    return {m.group(1): m.group(2).strip() for m in re.finditer(r"^--\s*([a-z-]+):\s*(.*)$", sql, re.M)}


def _code(sql):
    """Remove comments and string literals so keywords inside them are not matched. Dollar-quoted bodies are kept: DO blocks and function bodies execute SQL."""
    out, i, n = [], 0, len(sql)
    while i < n:
        two = sql[i:i + 2]
        if two == "--":
            while i < n and sql[i] != "\n":
                i += 1
        elif two == "/*":
            j = sql.find("*/", i + 2)
            i = n if j < 0 else j + 2
        elif sql[i] == "'":
            i += 1
            while i < n:
                if sql[i] == "'" and sql[i + 1:i + 2] == "'":
                    i += 2
                elif sql[i] == "'":
                    i += 1
                    break
                else:
                    i += 1
            out.append("''")
        elif sql[i] == "$":
            m = re.match(r"\$[A-Za-z_]*\$", sql[i:])
            if m:
                i += len(m.group(0))  # drop the quote tag only: the body is code that runs (DO, functions)
                out.append(" ")
            else:
                out.append(sql[i])
                i += 1
        else:
            out.append(sql[i])
            i += 1
    return "".join(out)


def check_file(name, sql):
    found = []

    def add(rule, message):
        found.append((rule, name, message))

    meta = _comments(sql)
    for key in REQUIRED:
        if not meta.get(key):
            add("MG-01", f"header field '{key}' is missing or empty")
    if meta.get("compatibility") and meta["compatibility"] not in ("expand", "contract", "neutral"):
        add("MG-01", "compatibility must be expand, contract or neutral")
    if meta.get("recovery") and not re.match(r"(reversible|forward-only)\b", meta["recovery"]):
        add("MG-01", "recovery must start with 'reversible' or 'forward-only'")
    if meta.get("tenant-impact") and meta["tenant-impact"] not in ("low", "medium", "high"):
        add("MG-01", "tenant-impact must be low, medium or high")
    m = NAME.match(Path(name).name)
    if not m:
        add("MG-02", "file name must look like 001_short_name.sql")
    elif meta.get("migration") and meta["migration"] != Path(name).stem:
        add("MG-02", f"declared migration '{meta['migration']}' does not match the file name")

    statements = [s.strip() for s in _code(sql).split(";") if s.strip()]
    up = [re.sub(r"\s+", " ", s).upper() for s in statements]
    contract_ok = meta.get("compatibility") == "contract" and bool(meta.get("destructive-approved"))
    high_ok = meta.get("tenant-impact") == "high" and bool(meta.get("security-review"))
    for s in up:
        if (re.search(r"\bDROP (TABLE|SCHEMA|DATABASE)\b", s) or "DROP COLUMN" in s or (re.search(r"\bTRUNCATE\b", s) and not re.match(r"\s*CREATE TRIGGER\b", s))
                or re.search(r"ALTER COLUMN \S+ (SET DATA )?TYPE\b", s)
                or (re.search(r"\bDELETE FROM\b", s) and " WHERE " not in s)) and not contract_ok:
            add("MG-03", f"destructive statement needs 'compatibility: contract' and 'destructive-approved: <ref>': {s[:60]}")
        if re.search(r"\bCREATE (UNIQUE )?INDEX (?!CONCURRENTLY)", s) and not meta.get("index-lock-ack"):
            add("MG-04", f"index created without CONCURRENTLY and no 'index-lock-ack' reason: {s[:60]}")
        if re.search(r"ADD COLUMN\b", s) and re.search(r"\bNOT NULL\b", s) and " DEFAULT " not in s:
            add("MG-05", f"NOT NULL column added without a default: {s[:60]}")
        if re.search(r"(?<!GRANT )(?<!REVOKE )\bEXECUTE\b(?! (?:ON|FUNCTION|PROCEDURE)\b)", s) and not meta.get("dynamic-sql-reviewed"):
            add("MG-08", f"dynamic SQL (EXECUTE) cannot be analysed; needs 'dynamic-sql-reviewed: <ref>': {s[:60]}")
        t = re.search(r"\bCREATE TABLE (IF NOT EXISTS )?APP\.(\w+)", s)
        if t and "TENANT_ID" not in s:
            add("MG-06", f"table app.{t.group(2).lower()} has no tenant_id")
        weakens = (re.search(r"DISABLE ROW LEVEL SECURITY|NO FORCE ROW LEVEL SECURITY|SECURITY DEFINER", s)
                   or re.search(r"(?<!NO)BYPASSRLS", s) or re.search(r"ROW_SECURITY\s*(=|TO)\s*OFF", s)
                   or re.search(r"USING \( ?TRUE ?\)", s))
        if weakens and not high_ok:
            add("MG-07", f"isolation-weakening statement needs 'tenant-impact: high' and 'security-review: <ref>': {s[:60]}")
    return found


def check_directory(directory):
    directory = Path(directory)
    found, numbers = [], []
    for f in sorted(directory.glob("*.sql")):
        found += check_file(str(f.relative_to(directory.parent) if directory.parent else f), f.read_text(encoding="utf-8"))
        m = NAME.match(f.name)
        if m:
            numbers.append(int(m.group(1)))
    expected = list(range(1, len(numbers) + 1))
    if numbers != expected:
        found.append(("MG-02", str(directory), f"migration numbers must be unique and contiguous from 001; found {numbers}"))
    return found


def main(argv):
    root = Path(argv[1]) if len(argv) > 1 else Path(__file__).resolve().parents[2]
    dirs = sorted(p for p in list(root.glob("libs/*/sql")) + list(root.glob("db/migrations")) if p.is_dir())
    problems = []
    for d in dirs:
        problems += check_directory(d)
    for rule, where, message in problems:
        print(f"{rule} {where}: {message}", file=sys.stderr)
    print(f"migration policy: {len(dirs)} migration director(y/ies), {len(problems)} violation(s)")
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
