#!/usr/bin/env bash
# Writes what was erased and what is held, as the file `operator lifecycle-replay` reads. Run often and keep the copies away
# from this host: after a restore, only a journal newer than the backup says what must be erased again.
# deploy/journal.sh <directory> [file name]
set -euo pipefail
umask 077
target="${1:?usage: journal.sh <directory> [file name]}"
name="${2:-lifecycle-journal-$(date -u +%Y%m%dT%H%M%SZ).jsonl}"
here="$(cd "$(dirname "$0")" && pwd)"
mkdir -p "$target"
# the same rows as platform.lifecycle_journal, read as the superuser because a timer has no operator session
docker compose -f "$here/compose.yaml" exec -T database psql -U postgres -d mr -v ON_ERROR_STOP=1 -At -c "
  SELECT json_build_object('kind', kind, 'tenant_id', tenant_id, 'subject_id', subject_id, 'at', at) FROM (
    SELECT 'content_erasure' AS kind, tenant_id, receipt_id AS subject_id, at FROM app.content_erasure
    UNION ALL SELECT 'customer_erasure', tenant_id, customer_id, at FROM app.customer_erasure
    UNION ALL SELECT 'hold_' || scope, tenant_id, subject_id, placed_at FROM app.governance_hold WHERE released_at IS NULL
    UNION ALL SELECT 'restriction_' || processing, tenant_id, customer_id, at FROM
      (SELECT DISTINCT ON (tenant_id, customer_id, processing) * FROM app.processing_restriction
       ORDER BY tenant_id, customer_id, processing, seq DESC) r WHERE restricted
    UNION ALL SELECT 'consent_withdrawn', tenant_id, customer_id, at FROM
      (SELECT DISTINCT ON (tenant_id, customer_id, purpose) * FROM app.consent_record
       ORDER BY tenant_id, customer_id, purpose, seq DESC) c WHERE status = 'withdrawn'
    UNION ALL SELECT 'contact_withdrawn_' || channel, tenant_id, customer_id, at FROM
      (SELECT DISTINCT ON (tenant_id, customer_id, channel) * FROM app.contact_preference
       ORDER BY tenant_id, customer_id, channel, seq DESC) w WHERE status = 'withdrawn'
  ) j ORDER BY at" > "$target/$name.partial"
mv "$target/$name.partial" "$target/$name"
if [ -n "${MR_JOURNAL_COPY_TO:-}" ]; then rsync -a "$target/$name" "${MR_JOURNAL_COPY_TO%/}/"; fi
