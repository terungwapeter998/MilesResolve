-- migration: 002_correction_metrics
-- domain: BC-08 interpretation
-- purpose: append-only human corrections of an interpretation, and what the worker may count for metrics
-- compatibility: expand
-- recovery: reversible: drop the table, its functions, the trigger on inbound_receipt and the grant to mr_maintenance
-- tenant-impact: high
-- security-review: mirrors 001_interpretation; independent review pending
-- dynamic-sql-reviewed: none; EXECUTE appears only as a trigger clause
-- index-lock-ack: new table, nothing to block
-- Requires interpretation 001 and ai-runtime 003. Holds codes only, never words of a message, and no free text.

BEGIN;

CREATE TABLE app.interpretation_correction (
  tenant_id         uuid        NOT NULL,
  id                uuid        NOT NULL DEFAULT gen_random_uuid(),
  seq               bigint      GENERATED ALWAYS AS IDENTITY, -- the latest correction is the one with the highest
  interpretation_id uuid        NOT NULL,
  receipt_id        uuid        NOT NULL, -- set by the database from the interpretation
  corrected_by      uuid        NOT NULL,
  result            jsonb       CHECK (jsonb_typeof(result) = 'object' AND octet_length(result::text) <= 4000), -- NULL only after erasure
  has_result        boolean     GENERATED ALWAYS AS (result IS NOT NULL) STORED,
  created_at        timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, id),
  FOREIGN KEY (tenant_id, interpretation_id) REFERENCES app.interpretation (tenant_id, id)
);
CREATE INDEX interpretation_correction_of ON app.interpretation_correction (tenant_id, interpretation_id, seq);

CREATE FUNCTION app.interpretation_correction_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF app.current_principal() IS NULL THEN
      RAISE EXCEPTION 'authorization denied: a correction is made by a person' USING ERRCODE = '42501';
    END IF;
    PERFORM app.require('ai.review');
    SELECT i.receipt_id INTO NEW.receipt_id FROM app.interpretation i
     WHERE i.tenant_id = NEW.tenant_id AND i.id = NEW.interpretation_id AND i.has_result
       AND NOT EXISTS (SELECT 1 FROM app.interpretation n
                       WHERE n.tenant_id = i.tenant_id AND n.receipt_id = i.receipt_id AND n.generation > i.generation);
    IF NOT FOUND OR NEW.result IS NULL THEN
      RAISE EXCEPTION 'correction: only the current interpretation of a message can be corrected' USING ERRCODE = '55000';
    END IF;
    NEW.corrected_by := app.current_principal();
    NEW.created_at := now();
    RETURN NEW;
  END IF;
  -- the one change: erasure of the message empties the correction
  IF TG_OP = 'UPDATE' AND NEW.result IS NULL AND OLD.result IS NOT NULL AND pg_trigger_depth() >= 2 THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'correction: history is never changed or removed' USING ERRCODE = '55000';
END
$$;
CREATE TRIGGER guard BEFORE INSERT OR UPDATE OR DELETE ON app.interpretation_correction
  FOR EACH ROW EXECUTE FUNCTION app.interpretation_correction_guard();
-- named to run after the guard, which sets the receipt the lock is taken on
CREATE TRIGGER with_content BEFORE INSERT ON app.interpretation_correction FOR EACH ROW EXECUTE FUNCTION app.require_content();

CREATE FUNCTION app.correction_erased_with_content() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('receipt_erasure:' || OLD.tenant_id::text || ':' || OLD.id::text, 0));
  UPDATE app.interpretation_correction SET result = NULL WHERE tenant_id = OLD.tenant_id AND receipt_id = OLD.id AND has_result;
  RETURN NULL;
END
$$;
CREATE TRIGGER correction_erased AFTER UPDATE OF body ON app.inbound_receipt
  FOR EACH ROW WHEN (OLD.body IS NOT NULL AND NEW.body IS NULL) EXECUTE FUNCTION app.correction_erased_with_content();

ALTER TABLE app.interpretation_correction ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.interpretation_correction FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON app.interpretation_correction TO mr_app
  USING (tenant_id = app.current_tenant()) WITH CHECK (tenant_id = app.current_tenant());
CREATE POLICY operator_erases ON app.interpretation_correction TO mr_platform USING (true) WITH CHECK (true);
CREATE POLICY retention_erases ON app.interpretation_correction TO mr_maintenance USING (true) WITH CHECK (true);
REVOKE ALL ON app.interpretation_correction FROM PUBLIC;
GRANT SELECT, INSERT ON app.interpretation_correction TO mr_app;
GRANT SELECT (tenant_id, receipt_id, has_result), UPDATE (result) ON app.interpretation_correction TO mr_platform, mr_maintenance;

-- Counting only: no result, no model.
GRANT SELECT (interpretation_id, created_at) ON app.interpretation_correction TO mr_maintenance;
GRANT SELECT (id, status, generation, created_at) ON app.interpretation TO mr_maintenance;

COMMIT;
