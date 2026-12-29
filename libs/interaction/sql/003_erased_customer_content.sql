-- migration: 003_erased_customer_content
-- domain: BC-03 interaction
-- purpose: the retention sweep also erases the content of messages that belong to an erased customer, unless on hold
-- compatibility: expand
-- recovery: forward-only: content erased by the sweep is gone; restore the two functions from 001 to stop further erasure
-- tenant-impact: high
-- Requires interaction 001 and customer 001.

-- Applied as a superuser; the replaced functions keep their owner.

BEGIN;

ALTER TABLE app.content_erasure DROP CONSTRAINT content_erasure_cause_check;
ALTER TABLE app.content_erasure ADD CONSTRAINT content_erasure_cause_check CHECK (cause IN ('expired', 'request', 'customer_erased'));

CREATE OR REPLACE FUNCTION app.content_erasure_guard() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
BEGIN
  IF NEW.cause = 'request' THEN
    PERFORM events.authenticate_operator(NEW.operator);
  ELSIF current_user <> 'mr_maintenance' THEN
    RAISE EXCEPTION 'erasure: only retention records expiry' USING ERRCODE = '42501';
  ELSIF NEW.cause = 'customer_erased' THEN
    IF NOT EXISTS (SELECT 1 FROM identity_resolution.receipts_of_erased_customers() e
                   WHERE e.tenant_id = NEW.tenant_id AND e.receipt_id = NEW.receipt_id) THEN
      RAISE EXCEPTION 'erasure: the message does not belong to an erased customer' USING ERRCODE = '42501';
    END IF;
  ELSIF NOT EXISTS (SELECT 1 FROM app.inbound_receipt r
                    JOIN app.inbound_connection c ON c.tenant_id = r.tenant_id AND c.id = r.connection_id
                    WHERE r.tenant_id = NEW.tenant_id AND r.id = NEW.receipt_id
                      AND r.received_at < now() - make_interval(days => c.retention_days)) THEN
    RAISE EXCEPTION 'erasure: the content is not past its retention period' USING ERRCODE = '42501';
  END IF;
  NEW.db_user := session_user;
  NEW.at := now();
  RETURN NEW;
END
$$;
CREATE OR REPLACE FUNCTION app.purge_expired_content(p_batch integer) RETURNS integer LANGUAGE sql
SET search_path = pg_catalog
AS $$
  WITH due AS (
    SELECT r.tenant_id, r.id,
           CASE WHEN r.received_at < now() - make_interval(days => c.retention_days) THEN 'expired' ELSE 'customer_erased' END AS cause
    FROM app.inbound_receipt r
    JOIN app.inbound_connection c ON c.tenant_id = r.tenant_id AND c.id = r.connection_id
    WHERE r.has_body
      AND (r.received_at < now() - make_interval(days => c.retention_days)
           OR (r.tenant_id, r.id) IN (SELECT e.tenant_id, e.receipt_id FROM identity_resolution.receipts_of_erased_customers() e))
      AND NOT EXISTS (SELECT 1 FROM app.content_hold h WHERE h.tenant_id = r.tenant_id AND h.receipt_id = r.id AND h.released_at IS NULL)
    ORDER BY r.received_at LIMIT p_batch
    FOR UPDATE OF r SKIP LOCKED
  ), erased AS (
    UPDATE app.inbound_receipt r SET body = NULL FROM due d WHERE r.tenant_id = d.tenant_id AND r.id = d.id
    RETURNING r.tenant_id, r.id, d.cause
  ), logged AS (
    INSERT INTO app.content_erasure (tenant_id, receipt_id, cause, db_user) SELECT tenant_id, id, cause, session_user FROM erased
    RETURNING 1
  )
  SELECT count(*)::integer FROM logged
$$;

COMMIT;
