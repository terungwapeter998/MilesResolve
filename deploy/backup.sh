#!/usr/bin/env bash
# Writes one backup of the running compose deployment: the database, its roles, and the identity provider's database when that
# runs. Run from anywhere: deploy/backup.sh <directory>
#
# The files hold personal data and password hashes and are NOT encrypted: put the directory on encrypted storage and restrict
# who reads it. deploy/secrets/ is not included; keep a copy of it somewhere else, or a restore cannot sign or connect.
# Old backups are removed only when MR_BACKUP_KEEP_DAYS is set. Data erased or purged since a backup is still in that backup.
set -euo pipefail
umask 077

target="${1:?usage: backup.sh <directory>}"
here="$(cd "$(dirname "$0")" && pwd)"
compose() { docker compose -f "$here/compose.yaml" "$@"; }
stamp="$(date -u +%Y%m%dT%H%M%SZ)"
out="$target/mr-$stamp"
mkdir -p "$out.partial"

compose exec -T database pg_dumpall -U postgres --roles-only > "$out.partial/roles.sql"
compose exec -T database pg_dump -U postgres -d mr --format=custom > "$out.partial/mr.dump"
if [ -n "$(compose --profile idp ps -q keycloak-db 2>/dev/null)" ]; then
  compose --profile idp exec -T keycloak-db pg_dump -U keycloak -d keycloak --format=custom > "$out.partial/keycloak.dump"
fi
(cd "$out.partial" && sha256sum ./*.sql ./*.dump > SHA256SUMS)
mv "$out.partial" "$out"
echo "$out"

if [ -n "${MR_BACKUP_KEEP_DAYS:-}" ]; then
  [[ "$MR_BACKUP_KEEP_DAYS" =~ ^[1-9][0-9]*$ ]] || { echo "MR_BACKUP_KEEP_DAYS must be a number of days" >&2; exit 2; }
  find "$target" -mindepth 1 -maxdepth 1 -type d -name 'mr-????????T??????Z' -mtime "+$MR_BACKUP_KEEP_DAYS" -exec rm -rf {} +
fi
