#!/usr/bin/env bash
# Run on the STANDBY when the primary is lost: deploy/failover.sh --primary-is-stopped
# Deliberately manual. With two machines and no third witness, nothing here can tell a dead primary from an unreachable
# one, and two primaries would split the data. STOP OR ISOLATE THE OLD PRIMARY FIRST, then say so with the flag.
set -euo pipefail
[ "${1:-}" = "--primary-is-stopped" ] || { echo "stop or isolate the old primary, then add --primary-is-stopped" >&2; exit 2; }
here="$(cd "$(dirname "$0")" && pwd)"
compose() { docker compose -f "$here/compose.yaml" -f "$here/compose.ha.yaml" "$@"; }
sql() { compose exec -T database psql -U postgres -d mr -v ON_ERROR_STOP=1 -Atc "$1"; }

[ "$(sql 'SELECT pg_is_in_recovery()')" = t ] || { echo "this database is not a standby" >&2; exit 2; }
echo "last change replayed: $(sql 'SELECT coalesce(pg_last_xact_replay_timestamp()::text, $$none$$)')  (anything later on the old primary is lost)"
[ "$(sql 'SELECT pg_promote(true, 60)')" = t ] || { echo "promotion did not finish" >&2; exit 1; }
# the hold: the worker sends nothing until an operator has reconciled what was in flight
sql "INSERT INTO platform.recovery_hold (reason) VALUES ('standby promoted at $(date -u +%Y-%m-%dT%H:%M:%SZ)')"
compose up -d --build
echo "Promoted, with a recovery hold. Now: point traffic here, check actions that were open with their receivers, then"
echo "node apps/operator/cli.ts recovery-release <id> <what was reconciled>. Do not start the old primary again; rebuild it"
echo "as a standby from an empty volume (deploy/standby.sh), after deploy/replication.sh here."
