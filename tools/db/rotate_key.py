"""Rotates the tenant-context signing key with an overlap. Standard library and psql only.

Usage: PG* variables as for migrate.py (a superuser), then one of
       python tools/db/rotate_key.py add <directory>               the directory holds the new token.key and token.kid
       python tools/db/rotate_key.py retire <kid> [--compromised]
       python tools/db/rotate_key.py status
add makes the new key active and the previous one verify-only: tokens signed by either are accepted while the processes are
switched over. retire ends the overlap: every token signed by that key is refused at once. It is refused for the active key,
and for the first two minutes after the replacement was added unless --compromised. Changes are made as mr_verifier, the
owner of the key table. A key id is never reused. Deploy the steps in deploy/README.md.
"""
import re
import sys
from pathlib import Path

from migrate import must
from provision import read_key

OVERLAP_SECONDS = 120  # tokens live 60 seconds and may be issued 5 ahead

# Keep the statements that carry key material out of the server log, including when one of them fails.
QUIET = ("SET client_min_messages = warning; SET log_statement = 'none'; SET log_min_error_statement = 'panic'; "
         "SET log_min_duration_statement = -1; SET log_min_duration_sample = -1; SET log_transaction_sample_rate = 0; ")


def change(body):
    must(f"{QUIET} BEGIN; SET LOCAL ROLE mr_verifier; LOCK TABLE app_private.tenant_keys IN EXCLUSIVE MODE; "
         f"DO $rotate$ {body} $rotate$; COMMIT;")


def add(directory):
    kid, key = read_key(Path(directory))
    change(f"""
DECLARE
  existing record;
BEGIN
  SELECT secret, state INTO existing FROM app_private.tenant_keys WHERE kid = '{kid}';
  IF FOUND THEN
    IF existing.state <> 'active' OR existing.secret <> decode('{key}', 'hex') THEN
      RAISE EXCEPTION 'key id {kid} is already used: choose a new one';
    END IF;
  ELSIF EXISTS (SELECT 1 FROM app_private.tenant_keys WHERE secret = decode('{key}', 'hex')) THEN
    RAISE EXCEPTION 'this key is already used under another id: generate a new one';
  ELSE
    INSERT INTO app_private.tenant_keys (kid, secret, state) VALUES ('{kid}', decode('{key}', 'hex'), 'active');
  END IF;
  UPDATE app_private.tenant_keys SET state = 'verify-only' WHERE state = 'active' AND kid <> '{kid}';
END""")
    print(f"active: {kid}")


def retire(kid, compromised):
    if not re.fullmatch(r"[A-Za-z0-9_-]{1,64}", kid):
        sys.exit("no such key")
    wait = 0 if compromised else OVERLAP_SECONDS
    change(f"""
DECLARE
  current_state text;
BEGIN
  SELECT state INTO current_state FROM app_private.tenant_keys WHERE kid = '{kid}';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'no such key';
  ELSIF current_state = 'active' THEN
    RAISE EXCEPTION 'key {kid} is active: add its replacement first';
  ELSIF current_state = 'retired' THEN
    RETURN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM app_private.tenant_keys WHERE state = 'active'
                 AND created_at <= statement_timestamp() - make_interval(secs => {wait})) THEN
    RAISE EXCEPTION 'the overlap has not passed: wait {OVERLAP_SECONDS} seconds after adding the replacement';
  END IF;
  UPDATE app_private.tenant_keys SET state = 'retired' WHERE kid = '{kid}';
END""")
    print(f"retired: {kid}")


def main(argv):
    command, args = (argv[1] if len(argv) > 1 else ""), argv[2:]
    if command == "add" and len(args) == 1 and Path(args[0]).is_dir():
        add(args[0])
    elif command == "retire" and args and args[1:] in ([], ["--compromised"]):
        retire(args[0], bool(args[1:]))
    elif command == "status" and not args:
        print("\n".join(must("SELECT kid || ' ' || state || ' added ' || to_char(created_at AT TIME ZONE 'UTC', "
                             "'YYYY-MM-DD HH24:MI:SS \"UTC\"') FROM app_private.tenant_keys ORDER BY created_at, kid")))
    else:
        sys.exit(__doc__)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
