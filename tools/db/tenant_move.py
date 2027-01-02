"""Moves one frozen workspace from its region's database to another. Standard library and psql only.

Usage: python tools/db/tenant_move.py <preflight|copy|cutover> <move-id> --source <conninfo> --destination <conninfo>

Both connections are superusers (passwords from PGPASSFILE, never in the conninfo). First, with the operator CLI, one
operator asks (move-request) and another approves (move-approve), which freezes the workspace. Stop both workers. Then:
  preflight  say what would stop the move; changes nothing
  copy       write the workspace into the destination, where it is not served yet, and compare every table
  cutover    compare again, end the source for good, then open the destination
Until cutover, move-abort at the source returns the workspace to service; remove the destination copy by hand.
Secrets held in files (connector credentials, webhook master key) are not moved.
"""
import json
import subprocess
import sys
import tempfile
from pathlib import Path

# every schema of the platform, so a reference into any of them is followed; these three hold keys and bookkeeping
NOT_MOVED = ("pg_catalog", "pg_toast", "information_schema", "mr_meta", "app_private", "app_verify")
# per-database state that is not the workspace's: sessions, rate windows, and the records of moving and placing it
SKIP = {"identity.session", "app.api_window", "platform.tenant_move", "platform.tenant_region", "platform.sandbox"}
# rows without a tenant_id that belong to a person or client being moved
BY_PRINCIPAL = ("identity.external_identity", "identity.service_credential")


def psql(conn, sql, capture=True):
    done = subprocess.run(["psql", "-X", "-q", "-t", "-A", "-v", "ON_ERROR_STOP=1", "-d", conn], input=sql,
                          capture_output=True, text=True, encoding="utf-8")
    if done.returncode:
        sys.exit(done.stderr.strip())
    return done.stdout if capture else None


def rows(conn, sql):
    return [line.split("|") for line in psql(conn, sql).splitlines() if line]


def literal(value):
    return "'" + str(value).replace("'", "''") + "'"


def move_of(source, move_id):
    found = rows(source, f"SELECT tenant_id, from_region, to_region, state, reason, requested_by, approved_by "
                         f"FROM platform.tenant_move WHERE id = {literal(move_id)}")
    if not found:
        sys.exit("no such move at the source")
    return dict(zip(("tenant", "from", "to", "state", "reason", "requested_by", "approved_by"), found[0]))


def catalogue(conn):
    """Columns, primary keys, single- and multi-column foreign keys of every table in the moved schemas."""
    outside = ", ".join(literal(s) for s in NOT_MOVED)
    columns, identity, times = {}, {}, {}
    for table, column, is_identity, is_time in rows(conn, f"""
        SELECT n.nspname || '.' || c.relname, a.attname, a.attidentity <> '', a.atttypid = 'timestamptz'::regtype
        FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname NOT IN ({outside}) AND c.relkind IN ('r', 'p') AND NOT c.relispartition AND a.attnum > 0
          AND NOT a.attisdropped AND a.attgenerated = '' ORDER BY 1, a.attnum"""):
        columns.setdefault(table, []).append(column)
        if is_identity == "t":
            identity[table] = column
        if is_time == "t":
            times.setdefault(table, set()).add(column)
    keys = []
    for child, parent, own, other in rows(conn, f"""
        SELECT cn.nspname || '.' || c.relname, pn.nspname || '.' || p.relname,
               (SELECT string_agg(a.attname, ',' ORDER BY k.i) FROM unnest(f.conkey) WITH ORDINALITY k(n, i)
                  JOIN pg_attribute a ON a.attrelid = f.conrelid AND a.attnum = k.n),
               (SELECT string_agg(a.attname, ',' ORDER BY k.i) FROM unnest(f.confkey) WITH ORDINALITY k(n, i)
                  JOIN pg_attribute a ON a.attrelid = f.confrelid AND a.attnum = k.n)
        FROM pg_constraint f JOIN pg_class c ON c.oid = f.conrelid JOIN pg_namespace cn ON cn.oid = c.relnamespace
        JOIN pg_class p ON p.oid = f.confrelid JOIN pg_namespace pn ON pn.oid = p.relnamespace
        WHERE f.contype = 'f' AND f.conparentid = 0 AND cn.nspname NOT IN ({outside})"""):
        keys.append((child, parent, own.split(","), other.split(",")))
    return columns, identity, keys, times


def plan(source, tenant):
    """table -> (columns to carry, condition, True when the rows are shared and may already exist at the destination,
    ordering column, columns the comparison covers)."""
    columns, identity, keys, times = catalogue(source)
    t = literal(tenant)
    selected = {name: f"x.tenant_id = {t}" for name, cols in columns.items() if "tenant_id" in cols and name not in SKIP}
    selected["platform.tenant"] = f"x.id = {t}"
    shared = set()
    # parents without a tenant_id (people, accounts, applications, catalogue rows): follow foreign keys until nothing new
    wanted = {}
    frontier = list(selected)
    while frontier:
        child = frontier.pop()
        for c, parent, own, other in keys:
            if c != child or parent in SKIP or "tenant_id" in columns.get(parent, []) or parent == "platform.tenant" \
                    or parent not in columns or parent == child:
                continue
            clause = (f"({', '.join('x.' + k for k in other)}) IN (SELECT {', '.join('x.' + k for k in own)} "
                      f"FROM {child} x WHERE {selected[child]})")
            if clause not in wanted.setdefault(parent, []):
                wanted[parent].append(clause)
                selected[parent] = "(" + " OR ".join(wanted[parent]) + ")"
                shared.add(parent)
                frontier.append(parent)
    people = selected.get("identity.principal")
    if people:
        for table in BY_PRINCIPAL:
            if table in columns:
                selected[table] = f"x.principal_id IN (SELECT x.id FROM identity.principal x WHERE {people})"
                shared.add(table)
    referenced = {(parent, col) for _, parent, _, other in keys for col in other}
    out = {}
    for table, where in selected.items():
        # a number nobody refers to is given afresh, so it cannot collide with the destination's own
        drop = identity.get(table)
        carry = [c for c in columns[table] if not (c == drop and (table, c) not in referenced)]
        order = identity.get(table)
        # A shared row may be one the destination's own migrations wrote: the same entry, stamped at another moment.
        compared = [c for c in carry if not (table in shared and c in times.get(table, ()))]
        out[table] = (carry, where, table in shared, order, compared)
    return out


def digest_sql(table, carry, where):
    cols = ", ".join("x." + c for c in carry)
    return (f"SELECT {literal(table)}, count(*), coalesce(md5(string_agg(md5(r::text), '' ORDER BY md5(r::text))), '') "
            f"FROM (SELECT ({cols})::text AS r FROM {table} x WHERE {where}) q")


def digests(conn, tables):
    # the same session settings at both ends, so times and numbers print the same
    head = "SET timezone = 'UTC'; SET datestyle = 'ISO'; SET extra_float_digits = 1;\n"
    body = "".join(digest_sql(name, c, w) + ";\n" for name, (_, w, _, _, c) in sorted(tables.items()))
    return {name: [int(n), d] for name, n, d in rows(conn, head + body)}


def blockers(source, destination, move):
    t = literal(move["tenant"])
    found = []
    if move["state"] != "frozen":
        found.append(f"the move is {move['state']}, not frozen")
    checks = {
        "events not yet consumed": f"SELECT count(*) FROM app.event_delivery WHERE tenant_id = {t} AND state = 'pending'",
        "actions in flight or unresolved": f"SELECT count(*) FROM app.operation WHERE tenant_id = {t} AND state IN ('executing', 'retrying', 'unknown')",
        "evidence not yet sealed": f"SELECT count(*) FROM ledger.intake WHERE tenant_id = {t}",
    }
    for what, sql in checks.items():
        n = int(rows(source, sql)[0][0])
        if n:
            found.append(f"{n} {what}")
    if rows(destination, "SELECT region FROM platform.deployment_region") != [[move["to"]]]:
        found.append("the destination database is not the destination region")
    if rows(source, "SELECT name, sha256 FROM mr_meta.schema_migration ORDER BY name") != \
            rows(destination, "SELECT name, sha256 FROM mr_meta.schema_migration ORDER BY name"):
        found.append("the two databases are not at the same migrations")
    known = rows(destination, f"SELECT state FROM platform.tenant_move WHERE id = {literal(move['id'])}")
    if not known and rows(destination, f"SELECT 1 FROM platform.tenant WHERE id = {t}"):
        found.append("the destination already holds this workspace")
    return found


def copy(source, destination, move):
    tables = plan(source, move["tenant"])
    with tempfile.TemporaryDirectory(prefix="mr-move-") as work:  # removed on every way out
        script = ["BEGIN;", "SET session_replication_role = replica;  -- history is copied, not replayed",
                  "SET timezone = 'UTC'; SET datestyle = 'ISO'; SET extra_float_digits = 1;"]
        for number, (table, (carry, where, shared, order, _)) in enumerate(sorted(tables.items())):
            file = Path(work) / f"{number}.copy"
            cols = ", ".join(carry)
            by = f" ORDER BY x.{order}" if order else ""
            psql(source, "SET timezone = 'UTC'; SET datestyle = 'ISO'; SET extra_float_digits = 1;\n"
                         f"\\o '{file.as_posix()}'\nCOPY (SELECT {', '.join('x.' + c for c in carry)} FROM {table} x "
                         f"WHERE {where}{by}) TO STDOUT;\n")
            load = f"\\copy {table} ({cols}) FROM '{file.as_posix()}'"
            if shared:
                temp = f"move_{number}"
                script += [f"CREATE TEMP TABLE {temp} ON COMMIT DROP AS SELECT {cols} FROM {table} WITH NO DATA;",
                           f"\\copy {temp} ({cols}) FROM '{file.as_posix()}'",
                           f"INSERT INTO {table} ({cols}) OVERRIDING SYSTEM VALUE SELECT {cols} FROM {temp} ON CONFLICT DO NOTHING;"]
            else:
                script.append(load)
        t = literal(move["tenant"])
        values = ", ".join(literal(move[k]) for k in ("id", "tenant", "from", "to"))
        people = f"{literal(move['requested_by'])}, {literal(move['approved_by'])}"
        script += [
            f"UPDATE platform.tenant_move SET state = 'completed' WHERE tenant_id = {t} AND state = 'moved';",
            f"INSERT INTO platform.tenant_move (id, tenant_id, from_region, to_region, reason, requested_by, approved_by, state) "
            f"VALUES ({values}, {literal(move['reason'])}, {people}, 'incoming') ON CONFLICT (id) DO NOTHING;",
        ]
        # the assignment in the destination region, under the profile the source had
        for key, version in rows(source, f"SELECT profile_key, profile_version FROM platform.tenant_region "
                                         f"WHERE tenant_id = {t} AND approved_at IS NOT NULL AND superseded_at IS NULL"):
            if not rows(destination, f"SELECT 1 FROM platform.residency_profile WHERE key = {literal(key)} "
                                     f"AND version = {int(version)} AND approved_by IS NOT NULL"):
                sys.exit(f"approve residency profile {key} v{version} at the destination first")
            script.append(
                f"INSERT INTO platform.tenant_region (tenant_id, region, profile_key, profile_version, requested_by, approved_by, approved_at) "
                f"VALUES ({t}, {literal(move['to'])}, {literal(key)}, {int(version)}, {people}, now());")
        script.append("COMMIT;")
        psql(destination, "\n".join(script))
    compare(source, destination, move, tables)


def compare(source, destination, move, tables):
    here, there = digests(source, tables), digests(destination, tables)
    wrong = [name for name in here if here[name] != there.get(name)]
    if wrong:
        sys.exit(f"source and destination differ in: {', '.join(wrong)}. Nothing is served at the destination; abort the move.")
    psql(destination, f"SET session_replication_role = replica; UPDATE platform.tenant_move "
                      f"SET verified = {literal(json.dumps(here))}::jsonb, updated_at = now() WHERE id = {literal(move['id'])};")
    print(f"matched: {len(here)} tables, {sum(n for n, _ in here.values())} rows")


def cutover(source, destination, move):
    compare(source, destination, move, plan(source, move["tenant"]))
    t, m = literal(move["tenant"]), literal(move["id"])
    # source first: a failure between the two leaves the workspace served nowhere, never in both places
    # The row is taken first: a move aborted while the comparison ran must change nothing here and open nothing there.
    psql(source, f"BEGIN; SET LOCAL session_replication_role = replica;\n"
                 f"DO $$ BEGIN\n"
                 f"  UPDATE platform.tenant_move SET state = 'moved', updated_at = now() WHERE id = {m} AND state IN ('frozen', 'moved');\n"
                 f"  IF NOT FOUND THEN RAISE EXCEPTION 'the move is no longer frozen: nothing was changed'; END IF;\n"
                 f"  UPDATE platform.tenant_region SET superseded_at = now() WHERE tenant_id = {t} AND superseded_at IS NULL;\n"
                 f"END $$;\n"
                 f"COMMIT;")
    psql(destination, f"SET session_replication_role = replica; "
                      f"UPDATE platform.tenant_move SET state = 'completed', updated_at = now() WHERE id = {m} AND state = 'incoming';")
    print("moved. Start the workers, then re-create connector credentials and rotate webhook secrets at the destination.")


def main(argv):
    if len(argv) != 6 or argv[0] not in ("preflight", "copy", "cutover") or argv[2] != "--source" or argv[4] != "--destination":
        sys.exit(__doc__)
    command, move_id, source, destination = argv[0], argv[1], argv[3], argv[5]
    move = move_of(source, move_id)
    move["id"] = move_id
    # a move that stopped between the two halves of cutover is finished by running it again
    found = [] if command == "cutover" and move["state"] == "moved" else blockers(source, destination, move)
    if found:
        sys.exit("cannot move: " + "; ".join(found))
    if command == "copy":
        if rows(destination, f"SELECT 1 FROM platform.tenant_move WHERE id = {literal(move_id)}"):
            sys.exit("already copied; cutover, or abort and clean the destination")
        copy(source, destination, move)
    elif command == "cutover":
        # by now the destination may be serving and have changed, so there is nothing left to compare
        if move["state"] == "moved" and rows(destination, f"SELECT 1 FROM platform.tenant_move WHERE id = {literal(move_id)} "
                                                          f"AND state = 'completed'"):
            print("already moved")
            return
        if not rows(destination,f"SELECT 1 FROM platform.tenant_move WHERE id = {literal(move_id)} AND state = 'incoming'"):
            sys.exit("copy first")
        cutover(source, destination, move)
    else:
        print(f"ready: {len(plan(source, move['tenant']))} tables would be carried")


if __name__ == "__main__":
    main(sys.argv[1:])
