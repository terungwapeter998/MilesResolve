-- migration: 002_sender_assertion
-- domain: BC-03 interaction
-- purpose: who a received interaction says it is from, taken at intake so that no consumer has to read the content
-- compatibility: expand
-- recovery: reversible: drop the triggers, functions and table
-- tenant-impact: high
-- security-review: docs/engineering/phase-9 tenant isolation assessment; independent review pending
-- Requires interaction 001. The assertion is personal data and goes when the content is erased.

BEGIN;

CREATE TABLE app.interaction_sender (
  tenant_id   uuid NOT NULL,
  receipt_id  uuid NOT NULL,
  external_id text CHECK (length(external_id) BETWEEN 1 AND 200),
  email       text CHECK (length(email) BETWEEN 3 AND 320),
  phone       text CHECK (length(phone) BETWEEN 3 AND 40),
  name        text CHECK (length(name) BETWEEN 1 AND 200),
  verified    boolean NOT NULL DEFAULT false, -- what the sender CLAIMS; believed only for an authoritative source
  PRIMARY KEY (tenant_id, receipt_id),
  FOREIGN KEY (tenant_id, receipt_id) REFERENCES app.inbound_receipt (tenant_id, id)
);
ALTER TABLE app.interaction_sender ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.interaction_sender FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON app.interaction_sender TO mr_app
  USING (tenant_id = app.current_tenant()) WITH CHECK (tenant_id = app.current_tenant());
CREATE POLICY ingress_isolation ON app.interaction_sender TO mr_ingress
  USING (tenant_id = app.current_tenant()) WITH CHECK (tenant_id = app.current_tenant());
CREATE POLICY operator_erases ON app.interaction_sender TO mr_platform USING (true) WITH CHECK (true);
CREATE POLICY retention_erases ON app.interaction_sender TO mr_maintenance USING (true) WITH CHECK (true);

CREATE FUNCTION app.sender_erased_with_content() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
BEGIN
  DELETE FROM app.interaction_sender WHERE tenant_id = OLD.tenant_id AND receipt_id = OLD.id;
  RETURN NULL;
END
$$;
CREATE TRIGGER sender_erased AFTER UPDATE OF body ON app.inbound_receipt
  FOR EACH ROW WHEN (OLD.body IS NOT NULL AND NEW.body IS NULL) EXECUTE FUNCTION app.sender_erased_with_content();

-- Only that trigger removes an assertion, so the hold and erasure-record checks on the content cover every removal.
CREATE FUNCTION app.interaction_sender_guard() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
BEGIN
  IF pg_trigger_depth() < 2 THEN
    RAISE EXCEPTION 'sender: removed only when the content is erased' USING ERRCODE = '42501';
  END IF;
  RETURN OLD;
END
$$;
CREATE TRIGGER sender_guard BEFORE DELETE ON app.interaction_sender
  FOR EACH ROW EXECUTE FUNCTION app.interaction_sender_guard();

REVOKE ALL ON app.interaction_sender FROM PUBLIC;
GRANT SELECT ON app.interaction_sender TO mr_app;
GRANT INSERT (tenant_id, receipt_id, external_id, email, phone, name, verified) ON app.interaction_sender TO mr_ingress;
GRANT SELECT (tenant_id, receipt_id), DELETE ON app.interaction_sender TO mr_platform, mr_maintenance;

COMMIT;
