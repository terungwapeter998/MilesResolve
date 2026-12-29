-- migration: 003_erasure_race
-- domain: BC-07 ai-runtime
-- purpose: nothing a model wrote can be stored for a message that is being erased at the same moment
-- compatibility: expand
-- recovery: reversible: drop the trigger and restore app.ai_proposal_erased_with_content from 001
-- tenant-impact: low
-- security-review: Phase 10 audit; independent review pending
-- Requires ai-runtime 002. Applied as a superuser; the replaced function keeps its owner.
-- Erasure and a writer take the same per-message lock. Whichever is second sees what the first did: the writer finds the body
-- gone and is refused, or erasure finds the row and empties it.

BEGIN;

GRANT SELECT (has_body) ON app.inbound_receipt TO mr_app; -- whether there is content, never the content

CREATE FUNCTION app.require_content() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('receipt_erasure:' || NEW.tenant_id::text || ':' || NEW.receipt_id::text, 0));
  IF EXISTS (SELECT 1 FROM app.inbound_receipt r WHERE r.tenant_id = NEW.tenant_id AND r.id = NEW.receipt_id AND NOT r.has_body) THEN
    RAISE EXCEPTION 'receipt: content is erased' USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END
$$;
-- named to run after the table's own guard, which decides who may write at all
CREATE TRIGGER with_content BEFORE INSERT ON app.ai_proposal FOR EACH ROW EXECUTE FUNCTION app.require_content();

CREATE OR REPLACE FUNCTION app.ai_proposal_erased_with_content() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('receipt_erasure:' || OLD.tenant_id::text || ':' || OLD.id::text, 0));
  UPDATE app.ai_proposal SET payload = NULL WHERE tenant_id = OLD.tenant_id AND receipt_id = OLD.id AND has_payload;
  RETURN NULL;
END
$$;

COMMIT;
