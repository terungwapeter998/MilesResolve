-- migration: 001_idempotency_record
-- domain: platform kernel
-- purpose: tenant-scoped idempotency records, so a repeated request cannot silently create a second business effect
-- compatibility: expand
-- recovery: reversible: drop the two functions, the table and the guard function; nothing else refers to them yet
-- tenant-impact: medium
-- index-lock-ack: the only index is the primary key of a table created in this migration and still empty
-- Phase 7 (docs/engineering/phase-7/06). Applied after tenant-context 003, as a superuser.
-- How to use: claim and, where the effect is local, do the work and complete in ONE transaction. Where the effect is external,
-- commit the claim first, call, then complete; on a timeout complete as 'unknown' and reconcile, never repeat the call.

BEGIN;

SET ROLE mr_owner;

CREATE TABLE app.idempotency_record (
  tenant_id    uuid        NOT NULL REFERENCES platform.tenant (id),
  operation    text        NOT NULL CHECK (operation ~ '^[a-z_]+[.][a-z_]+$'),
  key          text        NOT NULL CHECK (length(key) BETWEEN 8 AND 128),
  fingerprint  text        NOT NULL CHECK (fingerprint ~ '^[0-9a-f]{64}$'),
  state        text        NOT NULL DEFAULT 'in_progress' CHECK (state IN ('in_progress', 'succeeded', 'failed', 'unknown')),
  result_ref   text        CHECK (length(result_ref) BETWEEN 1 AND 255),
  created_at   timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  PRIMARY KEY (tenant_id, operation, key),
  CHECK ((completed_at IS NULL) = (state IN ('in_progress', 'unknown')))
);
ALTER TABLE app.idempotency_record ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.idempotency_record FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON app.idempotency_record TO mr_app
  USING (tenant_id = app.current_tenant()) WITH CHECK (tenant_id = app.current_tenant());

CREATE FUNCTION app.idempotency_guard() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
BEGIN
  IF TG_OP <> 'UPDATE' THEN
    RAISE EXCEPTION 'idempotency: rows are never deleted' USING ERRCODE = '55000';
  END IF;
  IF NEW.tenant_id IS DISTINCT FROM OLD.tenant_id OR NEW.operation IS DISTINCT FROM OLD.operation OR NEW.key IS DISTINCT FROM OLD.key
     OR NEW.fingerprint IS DISTINCT FROM OLD.fingerprint OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'idempotency: immutable column' USING ERRCODE = '55000';
  END IF;
  IF OLD.state IN ('succeeded', 'failed') THEN
    RAISE EXCEPTION 'idempotency: outcome is final' USING ERRCODE = '55000';
  END IF;
  IF NEW.state = 'in_progress' THEN
    RAISE EXCEPTION 'idempotency: work cannot be restarted' USING ERRCODE = '55000';
  END IF;
  NEW.completed_at := CASE WHEN NEW.state IN ('succeeded', 'failed') THEN now() END;
  RETURN NEW;
END
$$;
CREATE TRIGGER idempotency_guard BEFORE UPDATE OR DELETE ON app.idempotency_record
  FOR EACH ROW EXECUTE FUNCTION app.idempotency_guard();
CREATE TRIGGER idempotency_no_truncate BEFORE TRUNCATE ON app.idempotency_record
  FOR EACH STATEMENT EXECUTE FUNCTION app.idempotency_guard();

-- outcome: claimed (do the work), in_progress, succeeded, failed, unknown, or conflict (same key, different request).
-- The unique key decides between simultaneous callers; there is no read-then-insert.
CREATE FUNCTION app.idempotency_claim(p_operation text, p_key text, p_fingerprint text, OUT outcome text, OUT result_ref text)
LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
DECLARE
  existing app.idempotency_record%ROWTYPE;
BEGIN
  INSERT INTO app.idempotency_record (tenant_id, operation, key, fingerprint)
  VALUES (app.current_tenant(), p_operation, p_key, p_fingerprint)
  ON CONFLICT (tenant_id, operation, key) DO NOTHING;
  IF FOUND THEN
    outcome := 'claimed';
    RETURN;
  END IF;
  SELECT * INTO existing FROM app.idempotency_record r
    WHERE r.tenant_id = app.current_tenant() AND r.operation = p_operation AND r.key = p_key;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'idempotency: concurrent claim, run the transaction again' USING ERRCODE = '40001';
  END IF;
  IF existing.fingerprint <> p_fingerprint THEN
    outcome := 'conflict';
    RETURN;
  END IF;
  outcome := existing.state;
  result_ref := existing.result_ref;
END
$$;

CREATE FUNCTION app.idempotency_complete(p_operation text, p_key text, p_state text, p_result_ref text) RETURNS void
LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
BEGIN
  UPDATE app.idempotency_record r SET state = p_state, result_ref = p_result_ref
    WHERE r.tenant_id = app.current_tenant() AND r.operation = p_operation AND r.key = p_key;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'idempotency: no such claim' USING ERRCODE = '55000';
  END IF;
END
$$;

RESET ROLE;

REVOKE ALL ON app.idempotency_record FROM PUBLIC;
REVOKE ALL ON FUNCTION app.idempotency_claim(text, text, text), app.idempotency_complete(text, text, text, text) FROM PUBLIC;
GRANT SELECT ON app.idempotency_record TO mr_app;
GRANT INSERT (tenant_id, operation, key, fingerprint) ON app.idempotency_record TO mr_app;
GRANT UPDATE (state, result_ref) ON app.idempotency_record TO mr_app;
GRANT EXECUTE ON FUNCTION app.idempotency_claim(text, text, text), app.idempotency_complete(text, text, text, text) TO mr_app;

COMMIT;
