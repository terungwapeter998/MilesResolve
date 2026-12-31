#!/usr/bin/env bash
# Replaces the deployment's database with a backup made by backup.sh. Everything written since that backup is lost.
# deploy/restore.sh <backup directory> --replace-database
#
# deploy/secrets/ must hold the secrets that belong with the backup. Erasures made after the backup come back with it: repeat
# them (apps/operator/cli.ts erase) before giving anyone access.
set -euo pipefail

from="${1:?usage: restore.sh <backup directory> --replace-database}"
[ "${2:-}" = "--replace-database" ] || { echo "add --replace-database to confirm that the current database is to be destroyed" >&2; exit 2; }
here="$(cd "$(dirname "$0")" && pwd)"
compose() { docker compose -f "$here/compose.yaml" "$@"; }
(cd "$from" && sha256sum -c SHA256SUMS)

compose --profile console --profile idp stop ingest worker console keycloak
compose up -d --wait database
# roles that exist already report an error and are left as they are
compose exec -T database psql -U postgres -d postgres -q < "$from/roles.sql"
compose exec -T database dropdb -U postgres --force --if-exists mr
compose exec -T database createdb -U postgres mr
compose exec -T database pg_restore -U postgres -d mr --exit-on-error < "$from/mr.dump"
if [ -f "$from/keycloak.dump" ]; then
  compose --profile idp up -d --wait keycloak-db
  compose --profile idp exec -T keycloak-db pg_restore -U keycloak -d keycloak --clean --if-exists --exit-on-error < "$from/keycloak.dump"
fi
echo "Restored. Now apply any newer migrations and start the services: docker compose -f deploy/compose.yaml up -d --build"
