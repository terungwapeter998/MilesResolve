#!/usr/bin/env bash
# Run on the PRIMARY, once: deploy/replication.sh. Makes the replication role (password from deploy/secrets/replication)
# and a slot, and bounds how much log a silent standby may hold back.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
compose() { docker compose -f "$here/compose.yaml" -f "$here/compose.ha.yaml" "$@"; }
[ -s "$here/secrets/replication" ] || { echo "make deploy/secrets/replication first: openssl rand -hex 32" >&2; exit 2; }
password="$(cat "$here/secrets/replication")"
[[ "$password" =~ ^[A-Za-z0-9]{32,}$ ]] || { echo "the password must be 32 or more letters and digits" >&2; exit 2; }
compose up -d --wait database
# on standard input, so the password is not in the process list
compose exec -T database psql -U postgres -d mr -v ON_ERROR_STOP=1 -q <<SQL
DO \$\$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'mr_replicator') THEN CREATE ROLE mr_replicator LOGIN REPLICATION; END IF;
END \$\$;
ALTER ROLE mr_replicator PASSWORD '$password';
SELECT pg_create_physical_replication_slot('mr_standby') WHERE NOT EXISTS (SELECT 1 FROM pg_replication_slots WHERE slot_name = 'mr_standby');
ALTER SYSTEM SET max_slot_wal_keep_size = '8GB';
SELECT pg_reload_conf();
SQL
echo "ready for a standby. Watch lag with: SELECT application_name, state, replay_lag FROM pg_stat_replication;"
