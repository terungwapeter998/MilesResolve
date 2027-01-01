#!/usr/bin/env bash
# Run on the STANDBY host: deploy/standby.sh <primary private address>. Needs the same deploy/secrets/ as the primary
# (copy them over a private channel) and an empty database volume. Starts only the database, following the primary.
set -euo pipefail
primary="${1:?usage: standby.sh <primary private address>}"
here="$(cd "$(dirname "$0")" && pwd)"
compose() { docker compose -f "$here/compose.yaml" -f "$here/compose.ha.yaml" "$@"; }
[ -s "$here/secrets/replication" ] || { echo "copy the primary's deploy/secrets/ here first" >&2; exit 2; }
# verify-ca: the certificate names "database", and the standby reaches the primary by address
compose run --rm -T --no-deps -e PRIMARY="$primary" -v "$here/secrets/replication:/run/replication:ro" \
  -v "$here/secrets/pg/ca.pem:/run/ca.pem:ro" --entrypoint sh database -c '
    data=/var/lib/postgresql/data
    [ -z "$(ls -A "$data")" ] || { echo "the database volume is not empty: remove it deliberately first" >&2; exit 2; }
    PGPASSWORD="$(cat /run/replication)" PGSSLMODE=verify-ca PGSSLROOTCERT=/run/ca.pem \
      pg_basebackup -h "$PRIMARY" -U mr_replicator -D "$data" -S mr_standby -R -X stream -P
    chown -R postgres:postgres "$data" && chmod 700 "$data"'
compose up -d --wait --no-deps database
compose exec -T database psql -U postgres -d mr -Atc "SELECT CASE WHEN pg_is_in_recovery() THEN 'following the primary' ELSE 'NOT a standby' END"
