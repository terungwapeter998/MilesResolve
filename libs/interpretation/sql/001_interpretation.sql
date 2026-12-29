-- migration: 001_interpretation
-- domain: BC-08 interpretation
-- purpose: one versioned, evidence-linked interpretation per message and generation, and interpretation.completed
-- compatibility: expand
-- recovery: reversible: before any interpretation exists, drop the table, its triggers, the trigger on inbound_receipt and the event type
-- tenant-impact: high
-- security-review: Phase 10 slice 1 design; independent review pending
-- dynamic-sql-reviewed: none; EXECUTE appears only as a trigger clause
-- index-lock-ack: new table, nothing to block
-- Requires interaction 001, events 001 and ai-runtime 003. Holds codes and positions only, never words of a message.

BEGIN;

CREATE TABLE app.interpretation (
  tenant_id        uuid        NOT NULL REFERENCES platform.tenant (id),
  id               uuid        NOT NULL DEFAULT gen_random_uuid(),
  receipt_id       uuid        NOT NULL, -- owned by BC-03; referenced by id only
  generation       integer     NOT NULL CHECK (generation >= 0),
  task_id          uuid        NOT NULL, -- owned by BC-07; referenced by id only
  status           text        NOT NULL CHECK (status IN ('completed', 'review_required')),
  text_sha256      text        NOT NULL CHECK (text_sha256 ~ '^[0-9a-f]{64}$'), -- of the text the positions count in
  schema_version   integer     NOT NULL CHECK (schema_version >= 1),
  taxonomy_version text        NOT NULL CHECK (length(taxonomy_version) BETWEEN 1 AND 20),
  prompt_version   integer     NOT NULL CHECK (prompt_version >= 1),
  route_version    integer     NOT NULL CHECK (route_version >= 1),
  model            text        NOT NULL CHECK (length(model) BETWEEN 3 AND 120),
  result           jsonb       CHECK (octet_length(result::text) <= 32000), -- NULL only after the message is erased
  has_result       boolean     GENERATED ALWAYS AS (result IS NOT NULL) STORED, -- lets erasure run without reading it
  created_at       timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, id),
  UNIQUE (tenant_id, receipt_id, generation),
  UNIQUE (tenant_id, task_id)
);

CREATE FUNCTION app.interpretation_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF app.current_principal() IS NOT NULL THEN
      RAISE EXCEPTION 'authorization denied: an interpretation is written by the system' USING ERRCODE = '42501';
    END IF;
    IF NEW.result IS NULL THEN
      RAISE EXCEPTION 'interpretation: starts with a result' USING ERRCODE = '55000';
    END IF;
    RETURN NEW;
  END IF;
  -- the one change: erasure of the message empties the result
  IF TG_OP = 'UPDATE' AND NEW.result IS NULL AND OLD.result IS NOT NULL AND pg_trigger_depth() >= 2 THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'interpretation: history is never changed or removed' USING ERRCODE = '55000';
END
$$;
CREATE TRIGGER guard BEFORE INSERT OR UPDATE OR DELETE ON app.interpretation FOR EACH ROW EXECUTE FUNCTION app.interpretation_guard();
CREATE TRIGGER with_content BEFORE INSERT ON app.interpretation FOR EACH ROW EXECUTE FUNCTION app.require_content();

CREATE FUNCTION app.interpretation_erased_with_content() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('receipt_erasure:' || OLD.tenant_id::text || ':' || OLD.id::text, 0));
  UPDATE app.interpretation SET result = NULL WHERE tenant_id = OLD.tenant_id AND receipt_id = OLD.id AND has_result;
  RETURN NULL;
END
$$;
CREATE TRIGGER interpretation_erased AFTER UPDATE OF body ON app.inbound_receipt
  FOR EACH ROW WHEN (OLD.body IS NOT NULL AND NEW.body IS NULL) EXECUTE FUNCTION app.interpretation_erased_with_content();

ALTER TABLE app.interpretation ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.interpretation FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON app.interpretation TO mr_app
  USING (tenant_id = app.current_tenant()) WITH CHECK (tenant_id = app.current_tenant());
CREATE POLICY operator_erases ON app.interpretation TO mr_platform USING (true) WITH CHECK (true);
CREATE POLICY retention_erases ON app.interpretation TO mr_maintenance USING (true) WITH CHECK (true);
REVOKE ALL ON app.interpretation FROM PUBLIC;
GRANT SELECT, INSERT ON app.interpretation TO mr_app;
GRANT SELECT (tenant_id, receipt_id, has_result), UPDATE (result) ON app.interpretation TO mr_platform, mr_maintenance;

INSERT INTO events.event_type (type, version, owner, category, classification, publisher_role)
VALUES ('interpretation.completed', 1, 'BC-08', 'domain', 'confidential', 'mr_app');

COMMIT;
