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
if [ -n "${MR_BACKUP_ALLOWED_SIGNERS:-}" ]; then
  ssh-keygen -Y verify -f "$MR_BACKUP_ALLOWED_SIGNERS" -I backup -n mr-backup -s "$from/SHA256SUMS.sig" < "$from/SHA256SUMS"
fi
(cd "$from" && sha256sum -c SHA256SUMS)

started="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
# reads one file of the backup to standard output, decrypting it if it was encrypted
take() {
  if [ -f "$from/$1.age" ]; then age -d -i "${MR_BACKUP_AGE_IDENTITY:?the backup is encrypted: name the private key file}" "$from/$1.age"
  else cat "$from/$1"; fi
}
has() { [ -f "$from/$1" ] || [ -f "$from/$1.age" ]; }
# prove the key opens the dump before anything is destroyed
take mr.dump > /dev/null

compose --profile console --profile idp --profile api stop ingest worker ledger console api keycloak
compose up -d --wait database
# what was erased and held since the backup is only in the database about to be replaced: save it first, if it still answers
journal="lifecycle-journal-$(date -u +%Y%m%dT%H%M%SZ).jsonl"
if "$here/journal.sh" . "$journal"; then echo "lifecycle journal saved to ./$journal"
else echo "the current database gave no journal: use the latest scheduled export" >&2; fi
# roles that exist already report an error and are left as they are
take roles.sql | compose exec -T database psql -U postgres -d postgres -q
compose exec -T database dropdb -U postgres --force --if-exists mr
compose exec -T database createdb -U postgres mr
take mr.dump | compose exec -T database pg_restore -U postgres -d mr --exit-on-error
if has keycloak.dump; then
  compose --profile idp up -d --wait keycloak-db
  take keycloak.dump | compose --profile idp exec -T keycloak-db pg_restore -U keycloak -d keycloak --clean --if-exists --exit-on-error
fi
# newer migrations, then the hold: the worker sends and deletes nothing until an operator releases it
compose run --rm setup
compose exec -T database psql -U postgres -d mr -v ON_ERROR_STOP=1 -q -c \
  "INSERT INTO platform.recovery_hold (reason) VALUES ('database restored from $(basename "$from") at $started')"
# a dump carries no database-level privileges, and setup does not re-run a migration already applied (tenant-context 003)
compose exec -T database psql -U postgres -d mr -v ON_ERROR_STOP=1 -q -c "REVOKE TEMPORARY ON DATABASE mr FROM PUBLIC"
echo "Restored, with a recovery hold. BEFORE releasing it: this backup may hold data erased since it was taken, lack holds placed"
echo "since, and list actions as unsent that were sent. Replay the lifecycle journal (node apps/operator/cli.ts lifecycle-replay"
echo "<journal>), redo what it lists, check revoked access, and ask each receiver about actions still open."
echo "Then: docker compose -f deploy/compose.yaml up -d --build; node apps/operator/cli.ts recovery-release <id> <what was reconciled>"
echo "The hold stops the worker, not sign-in or intake: do not expose the console until revoked access is checked."
echo "Do not restore the ledger-anchors volume from the backup over a newer one: the ledger compares the restored chain with it."
echo "A restore older than the newest anchor is reported as truncated, which is correct: those records are gone."
