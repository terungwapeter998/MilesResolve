#!/usr/bin/env bash
# Writes one backup of the running compose deployment: the database, its roles, and the identity provider's database when that
# runs. Run from anywhere: deploy/backup.sh <directory>
#
# The files hold personal data and password hashes. Set MR_BACKUP_AGE_RECIPIENT (an age public key; keep the private key away
# from this host) and they are encrypted as they are written. Without it the script refuses, unless MR_BACKUP_UNENCRYPTED=1
# says the directory is on encrypted storage with restricted readers. deploy/secrets/ is not included; keep a copy of it somewhere else, or a restore cannot sign or connect.
# Old backups are removed only when MR_BACKUP_KEEP_DAYS is set. Data erased or purged since a backup is still in that backup.
set -euo pipefail
umask 077

target="${1:?usage: backup.sh <directory>}"
here="$(cd "$(dirname "$0")" && pwd)"
compose() { docker compose -f "$here/compose.yaml" "$@"; }
recipient="${MR_BACKUP_AGE_RECIPIENT:-}"
if [ -n "$recipient" ]; then
  command -v age >/dev/null || { echo "MR_BACKUP_AGE_RECIPIENT is set but age is not installed" >&2; exit 2; }
elif [ "${MR_BACKUP_UNENCRYPTED:-}" != "1" ]; then
  echo "set MR_BACKUP_AGE_RECIPIENT to encrypt, or MR_BACKUP_UNENCRYPTED=1 to write a readable backup" >&2; exit 2
fi
# writes standard input to the named file, encrypted when there is a recipient; plain data never touches the disk
put() { if [ -n "$recipient" ]; then age -r "$recipient" -o "$1.age"; else cat > "$1"; fi; }
stamp="$(date -u +%Y%m%dT%H%M%SZ)"
started="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
out="$target/mr-$stamp"
mkdir -p "$out.partial"

compose exec -T database pg_dumpall -U postgres --roles-only | put "$out.partial/roles.sql"
compose exec -T database pg_dump -U postgres -d mr --format=custom | put "$out.partial/mr.dump"
if [ -n "$(compose --profile idp ps -q keycloak-db 2>/dev/null)" ]; then
  compose --profile idp exec -T keycloak-db pg_dump -U keycloak -d keycloak --format=custom | put "$out.partial/keycloak.dump"
fi
# Signed checkpoints kept outside the database. A copy, for the day the volume itself is lost; the signing key is not copied.
if [ -n "$(compose ps -q ledger 2>/dev/null)" ]; then
  compose exec -T ledger tar -C /srv/anchors -cf - . | put "$out.partial/anchors.tar"
fi
# the checksums find damage, not tampering: someone who can write the directory can rewrite them
(cd "$out.partial" && sha256sum ./* > ../"mr-$stamp".sums && mv ../"mr-$stamp".sums SHA256SUMS)
# a signature over the checksums finds replacement, which checksums alone do not
if [ -n "${MR_BACKUP_SIGNING_KEY:-}" ]; then
  ssh-keygen -Y sign -q -f "$MR_BACKUP_SIGNING_KEY" -n mr-backup "$out.partial/SHA256SUMS"
fi
mv "$out.partial" "$out"
echo "$out"
# off this host, to an rsync destination; a backup that did not get there fails the job and is not recorded
if [ -n "${MR_BACKUP_COPY_TO:-}" ]; then
  rsync -a "$out" "${MR_BACKUP_COPY_TO%/}/"
fi
# recorded for the "no recent backup" alert
compose exec -T database psql -U postgres -d mr -v ON_ERROR_STOP=1 -q -c \
  "INSERT INTO platform.recovery_exercise (kind, result, started_at, finished_at, restore_point_at, reference)
   VALUES ('backup', 'passed', '$started', now(), '$started', 'mr-$stamp')"

if [ -n "${MR_BACKUP_KEEP_DAYS:-}" ]; then
  [[ "$MR_BACKUP_KEEP_DAYS" =~ ^[1-9][0-9]*$ ]] || { echo "MR_BACKUP_KEEP_DAYS must be a number of days" >&2; exit 2; }
  find "$target" -mindepth 1 -maxdepth 1 -type d -name 'mr-????????T??????Z' -mtime "+$MR_BACKUP_KEEP_DAYS" -exec rm -rf {} +
fi
