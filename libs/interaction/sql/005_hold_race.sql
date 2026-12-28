-- migration: 005_hold_race
-- domain: BC-03 interaction
-- purpose: an erasure on request waits for a hold that is being placed, instead of destroying the held content
-- compatibility: expand
-- recovery: reversible: restore app.erase_content from 001
-- tenant-impact: low
-- security-review: Phase 10 audit of Phase 8; independent review pending
-- Requires interaction 001. Applied as a superuser; the replaced function keeps its owner and grants.
-- Placing a hold takes a key-share lock on the receipt through its foreign key; FOR UPDATE waits for it, so the guard that
-- runs afterwards sees the hold. The retention sweep already locks this way.

BEGIN;

CREATE OR REPLACE FUNCTION app.erase_content(p_tenant uuid, p_receipt uuid, p_operator uuid, p_reason text) RETURNS void
LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
BEGIN
  PERFORM 1 FROM app.inbound_receipt WHERE tenant_id = p_tenant AND id = p_receipt FOR UPDATE;
  INSERT INTO app.content_erasure (tenant_id, receipt_id, cause, operator, db_user, reason)
  VALUES (p_tenant, p_receipt, 'request', p_operator, session_user, p_reason);
  UPDATE app.inbound_receipt SET body = NULL WHERE tenant_id = p_tenant AND id = p_receipt;
END
$$;

COMMIT;
