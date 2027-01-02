-- migration: 002_governance_evidence
-- domain: governance
-- purpose: Phase 26. Erasure requests to outside systems as a Phase 18 operation, a record of what was taken out, results
--   of security checks, and governance activity written to the Phase 19 evidence ledger.
-- compatibility: expand
-- recovery: forward-only: disable the operation type; set ledger.producer.enabled to false to stop capture for one source
-- tenant-impact: medium
-- security-review: not yet reviewed. Adds evidence producers; adds an operation type, DISABLED until an operator enables it.
-- index-lock-ack: indexes are on tables created in this migration and still empty
-- Requires 001_governance. Applied as a superuser. One transaction.

BEGIN;

-- ---- asking another system to erase ---------------------------------------------------------------------------------------
-- One receiving endpoint per workspace, as for every operation; targetSystem tells the receiver which system is meant.
-- the migration has no operator session, so the two operator checks are off for this statement only
ALTER TABLE ai.operation_type DISABLE TRIGGER operator_write;
ALTER TABLE ai.operation_type DISABLE TRIGGER record_change;
INSERT INTO ai.operation_type (operation, fields, state, reason) VALUES
  ('privacy.erasure_request', '{
     "requestReference": {"kind": "reference", "required": true},
     "targetSystem":     {"kind": "reference", "required": true},
     "subjectReference": {"kind": "text",      "required": true, "max": 200},
     "note":             {"kind": "text",      "required": false, "max": 500}}',
   'DISABLED', 'off until an operator enables it');
ALTER TABLE ai.operation_type ENABLE TRIGGER operator_write;
ALTER TABLE ai.operation_type ENABLE TRIGGER record_change;

GRANT REFERENCES ON app.operation TO mr_owner;
SET ROLE mr_owner;

CREATE TABLE app.privacy_deletion (
  tenant_id     uuid        NOT NULL,
  operation_id  uuid        NOT NULL,
  request_id    uuid        NOT NULL,
  target_system text        NOT NULL CHECK (target_system ~ '^[A-Za-z0-9_.-]{2,60}$'),
  created_by    uuid        NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, operation_id),
  FOREIGN KEY (tenant_id, operation_id) REFERENCES app.operation (tenant_id, id),
  FOREIGN KEY (tenant_id, request_id) REFERENCES app.privacy_request (tenant_id, id)
);
CREATE INDEX privacy_deletion_by_request ON app.privacy_deletion (tenant_id, request_id);

-- that a person's data or an evidence package left the platform, and who took it. Never what was in it.
CREATE TABLE app.privacy_disclosure (
  tenant_id  uuid        NOT NULL REFERENCES platform.tenant (id),
  id         uuid        NOT NULL DEFAULT gen_random_uuid(),
  kind       text        NOT NULL CHECK (kind IN ('access_package', 'evidence_package')),
  request_id uuid,
  taken_by   uuid        NOT NULL,
  at         timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, id)
);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['privacy_deletion', 'privacy_disclosure'] LOOP
    EXECUTE format('ALTER TABLE app.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE app.%I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON app.%I FROM PUBLIC', t);
    EXECUTE format('GRANT SELECT, INSERT ON app.%I TO mr_app', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON app.%I TO mr_app
      USING (tenant_id = app.current_tenant() AND (app.current_principal() IS NULL OR app.authz_holds(app.current_principal(), ''privacy.read'')))
      WITH CHECK (tenant_id = app.current_tenant())', t);
  END LOOP;
END
$$;

CREATE FUNCTION app.privacy_outward_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'governance: never edited or removed' USING ERRCODE = '55000';
  END IF;
  IF TG_TABLE_NAME = 'privacy_disclosure' THEN
    NEW.taken_by := app.governance_person('privacy.export');
    NEW.at := now();
    RETURN NEW;
  END IF;
  NEW.created_by := app.governance_person('privacy.manage');
  NEW.created_at := now();
  IF NOT EXISTS (SELECT 1 FROM app.privacy_request r WHERE r.tenant_id = NEW.tenant_id AND r.id = NEW.request_id
                 AND r.kind = 'erasure' AND r.state IN ('executing', 'partially_fulfilled'))
     OR NOT EXISTS (SELECT 1 FROM app.operation o WHERE o.tenant_id = NEW.tenant_id AND o.id = NEW.operation_id
                    AND o.operation = 'privacy.erasure_request') THEN
    RAISE EXCEPTION 'privacy request: an erasure being carried out, and its own request to the other system' USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER guard BEFORE INSERT OR UPDATE OR DELETE ON app.privacy_deletion FOR EACH ROW EXECUTE FUNCTION app.privacy_outward_guard();
CREATE TRIGGER guard BEFORE INSERT OR UPDATE OR DELETE ON app.privacy_disclosure FOR EACH ROW EXECUTE FUNCTION app.privacy_outward_guard();

-- Closing: for each system asked, the latest request has succeeded. One that can never succeed is covered only by a person
-- attesting the connected-systems step; one still on its way is not covered by anything. An unreadable state counts as open.
CREATE FUNCTION app.privacy_deletions_settled() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM (SELECT DISTINCT ON (d.target_system) o.state FROM app.privacy_deletion d
        LEFT JOIN app.operation o ON o.tenant_id = d.tenant_id AND o.id = d.operation_id
        WHERE d.tenant_id = NEW.tenant_id AND d.request_id = NEW.id ORDER BY d.target_system, d.created_at DESC) latest
    WHERE latest.state IS DISTINCT FROM 'succeeded'
      AND (coalesce(latest.state, 'unknown') NOT IN ('denied', 'rejected', 'cancelled', 'expired', 'failed')
           OR NOT EXISTS (SELECT 1 FROM app.privacy_step s WHERE s.tenant_id = NEW.tenant_id AND s.request_id = NEW.id
                          AND s.system = 'connected_systems' AND s.status = 'attested'))) THEN
    RAISE EXCEPTION 'privacy request: an erasure request to another system is still outstanding' USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER zz_deletions BEFORE UPDATE OF state ON app.privacy_request FOR EACH ROW WHEN (NEW.state = 'closed')
  EXECUTE FUNCTION app.privacy_deletions_settled();

RESET ROLE;

-- ---- security checks, run by an operator -----------------------------------------------------------------------------------
CREATE TABLE platform.security_check (
  id       uuid        NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  operator uuid        NOT NULL,
  result   text        NOT NULL CHECK (result IN ('passed', 'failed')),
  checks   jsonb       NOT NULL CHECK (jsonb_typeof(checks) = 'array' AND octet_length(checks::text) <= 12000), -- names and outcomes only
  at       timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON platform.security_check FROM PUBLIC;
GRANT SELECT, INSERT ON platform.security_check TO mr_platform;
CREATE FUNCTION platform.security_check_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'security check: never edited or removed' USING ERRCODE = '55000';
  END IF;
  PERFORM events.authenticate_operator(NEW.operator);
  NEW.at := now();
  RETURN NEW;
END
$$;
CREATE TRIGGER guard BEFORE INSERT OR UPDATE OR DELETE ON platform.security_check
  FOR EACH ROW EXECUTE FUNCTION platform.security_check_guard();

-- ---- evidence (Phase 19) ---------------------------------------------------------------------------------------------------
-- Free text is kept as a digest only, so that nothing personal is copied into the chain.
INSERT INTO ledger.producer (code, class, authority, ref_columns, execution_column, workflow_column, time_column, fields, hashed) VALUES
  ('governance.setting', 'governance', 'human_assertion', '{tenant_id}', NULL, NULL, NULL,
    '{require_approved_supplier,allowed_regions,changed_by}', '{}'),
  ('governance.record', 'governance', 'human_assertion', '{id}', NULL, NULL, NULL,
    '{register,key,version,state,review_due,created_by,approved_by}', '{body,reason}'),
  ('governance.hold', 'governance', 'human_assertion', '{id}', NULL, NULL, NULL,
    '{scope,subject_id,review_due,placed_by,release_asked_by,released_by,released_at}', '{matter,authority,reason,release_reason}'),
  ('governance.consent', 'governance', 'human_assertion', '{seq}', NULL, NULL, 'at',
    '{customer_id,purpose,status,wording_version,jurisdiction,recorded_by}', '{collected_via,evidence}'),
  ('governance.restriction', 'governance', 'human_assertion', '{seq}', NULL, NULL, 'at',
    '{customer_id,processing,restricted,recorded_by}', '{basis}'),
  ('governance.request', 'governance', 'human_assertion', '{id}', NULL, NULL, NULL,
    '{kind,customer_id,state,due_on,created_by,verified_by,approved_by}', '{due_basis,verification,decision_note}'),
  ('governance.step', 'governance', 'human_assertion', '{request_id,system}', NULL, NULL, NULL,
    '{request_id,system,status,found,updated_by}', '{evidence}'),
  ('governance.deletion', 'governance', 'system_record', '{operation_id}', 'operation_id', NULL, 'created_at',
    '{request_id,operation_id,target_system,created_by}', '{}'),
  ('governance.disclosure', 'governance', 'system_record', '{id}', NULL, NULL, 'at', '{kind,request_id,taken_by}', '{}'),
  ('governance.incident', 'governance', 'human_assertion', '{id}', NULL, NULL, NULL,
    '{class,severity,state,discovered_at,notify_by,created_by}', '{title}'),
  ('governance.incident_entry', 'governance', 'human_assertion', '{seq}', NULL, NULL, 'at',
    '{incident_id,kind,confirmed,corrects,by}', '{note}'),
  ('governance.control_evidence', 'governance', 'human_assertion', '{id}', NULL, NULL, NULL,
    '{control_key,period_start,period_end,result,sha256,collected_by,reviewed_by}', '{source,note}'),
  ('governance.access_review', 'governance', 'human_assertion', '{review_id,assignment_id}', NULL, NULL, NULL,
    '{principal_id,role,decision,decided_by}', '{}'),
  ('governance.security_check', 'security', 'system_record', '{id}', NULL, NULL, 'at', '{operator,result,checks}', '{}');

DO $$
DECLARE x record;
BEGIN
  FOR x IN SELECT * FROM (VALUES
    ('app.governance_setting', 'setting'), ('app.governance_record', 'record'), ('app.governance_hold', 'hold'),
    ('app.consent_record', 'consent'), ('app.processing_restriction', 'restriction'), ('app.privacy_request', 'request'),
    ('app.privacy_step', 'step'), ('app.privacy_deletion', 'deletion'), ('app.privacy_disclosure', 'disclosure'),
    ('app.governance_incident', 'incident'), ('app.governance_incident_entry', 'incident_entry'),
    ('app.control_evidence', 'control_evidence'), ('app.access_review_item', 'access_review'),
    ('platform.security_check', 'security_check')) AS v (tbl, name) LOOP
    EXECUTE format('CREATE TRIGGER zz_evidence AFTER INSERT OR UPDATE ON %s FOR EACH ROW EXECUTE FUNCTION ledger.capture(%L)',
      x.tbl, 'governance.' || x.name);
    UPDATE ledger.producer SET source = x.tbl::regclass WHERE code = 'governance.' || x.name;
  END LOOP;
END
$$;

COMMIT;
