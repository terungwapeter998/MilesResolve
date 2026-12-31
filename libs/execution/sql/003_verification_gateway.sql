-- migration: 003_verification_gateway
-- domain: execution
-- purpose: Phase 18. Acknowledgement is kept apart from verified completion: an "accepted" state for endpoints that can be
--   checked, evidence from status lookups and signed callbacks, a registry of adapters, request keys, duplicate windows,
--   re-checking the requester before a send, a circuit breaker per destination, and an event for every state change.
--   An endpoint with no verification configured behaves as before and its successes are labelled "acknowledged".
-- compatibility: expand
-- recovery: forward-only: set verify to 'none' on every endpoint to stop verification; set every row of ai.operation_type to
--   DISABLED to stop every request and send
-- tenant-impact: high
-- index-lock-ack: indexes on app.operation are built on a table that has had no production use
-- security-review: Phase 18; independent review pending. mr_ingress may read callback secret references and add callbacks.
-- dynamic-sql-reviewed: policies and revokes for new tables, names fixed in the statement
-- Requires workflow 003, authorization 001, events 001. Applied as a superuser.

BEGIN;

-- ---- adapters: how an endpoint is spoken to, and what has actually been shown about it -----------------------------------
CREATE TABLE ai.execution_adapter (
  name                  text    PRIMARY KEY CHECK (name ~ '^[a-z][a-z0-9_]{2,59}$'),
  version               integer NOT NULL,
  sends_idempotency_key boolean NOT NULL,
  status_lookup         boolean NOT NULL,
  callback              boolean NOT NULL,
  verified_against      text    NOT NULL CHECK (verified_against IN ('nothing', 'simulator', 'sandbox', 'production')),
  limitations           text    NOT NULL
);
INSERT INTO ai.execution_adapter VALUES ('signed_https', 1, true, true, true, 'nothing',
  'The platform''s own contract, not any named provider. The receiver must implement it. Idempotency holds only if it does.');
CREATE TRIGGER never_changed BEFORE UPDATE OR DELETE ON ai.execution_adapter FOR EACH ROW EXECUTE FUNCTION ai.never_changed();
GRANT SELECT ON ai.execution_adapter TO mr_app, mr_platform;

-- ---- destinations --------------------------------------------------------------------------------------------------------
ALTER TABLE app.operation_endpoint
  ADD COLUMN adapter                  text    NOT NULL DEFAULT 'signed_https' REFERENCES ai.execution_adapter (name),
  ADD COLUMN verify                   text    NOT NULL DEFAULT 'none' CHECK (verify IN ('none', 'lookup', 'callback', 'lookup_or_callback')),
  ADD COLUMN status_url               text    CHECK (status_url ~ '^https://[a-z0-9.-]+(:[0-9]{2,5})?(/[A-Za-z0-9._~/-]*)?$' AND length(status_url) <= 500),
  ADD COLUMN callback_secret_ref      text    CHECK (callback_secret_ref ~ '^[A-Za-z0-9/_.-]{1,200}$' AND callback_secret_ref !~ '\.\.'),
  ADD COLUMN verify_window_minutes    integer NOT NULL DEFAULT 1440 CHECK (verify_window_minutes BETWEEN 5 AND 10080),
  ADD COLUMN duplicate_window_minutes integer NOT NULL DEFAULT 0 CHECK (duplicate_window_minutes BETWEEN 0 AND 10080);
ALTER TABLE app.operation_endpoint ADD CONSTRAINT operation_endpoint_verification CHECK (
  (verify NOT IN ('lookup', 'lookup_or_callback') OR status_url IS NOT NULL)
  AND (verify NOT IN ('callback', 'lookup_or_callback') OR callback_secret_ref IS NOT NULL)) NOT VALID;
ALTER TABLE app.operation_endpoint VALIDATE CONSTRAINT operation_endpoint_verification;

-- ---- actions --------------------------------------------------------------------------------------------------------------
ALTER TABLE app.operation
  ADD COLUMN request_key     text CHECK (request_key ~ '^[A-Za-z0-9_.:-]{8,200}$'),
  ADD COLUMN acknowledged_at timestamptz,
  ADD COLUMN verify_after    timestamptz,
  ADD COLUMN verify_deadline timestamptz,
  ADD COLUMN verify_attempts integer NOT NULL DEFAULT 0,
  -- acknowledged: the receiver accepted it. verified: it said what became of it. attested: a person established it.
  ADD COLUMN evidence_level  text CHECK (evidence_level IN ('acknowledged', 'verified', 'attested')),
  ADD COLUMN contradicted    boolean NOT NULL DEFAULT false;
ALTER TABLE app.operation DROP CONSTRAINT operation_state_check;
ALTER TABLE app.operation ADD CONSTRAINT operation_state_check CHECK (state IN ('denied', 'awaiting_approval', 'approved',
  'rejected', 'cancelled', 'expired', 'executing', 'retrying', 'accepted', 'succeeded', 'failed', 'unknown')) NOT VALID;
ALTER TABLE app.operation VALIDATE CONSTRAINT operation_state_check;
CREATE UNIQUE INDEX operation_request_key ON app.operation (tenant_id, requested_by, request_key) WHERE request_key IS NOT NULL;
CREATE INDEX operation_verify_queue ON app.operation (verify_after) WHERE state IN ('accepted', 'unknown') AND verify_after IS NOT NULL;
CREATE INDEX operation_same_request ON app.operation (tenant_id, operation, payload_sha256, created_at);

-- What the receiving system said, each time it was asked or told us. Never edited.
CREATE TABLE app.operation_evidence (
  tenant_id    uuid        NOT NULL,
  seq          bigint      GENERATED ALWAYS AS IDENTITY,
  operation_id uuid        NOT NULL,
  source       text        NOT NULL CHECK (source IN ('lookup', 'callback')),
  result       text        NOT NULL CHECK (result IN ('completed', 'failed', 'pending', 'not_found', 'unreadable', 'contradiction')),
  reference    text        CHECK (reference ~ '^[A-Za-z0-9_.:/-]{1,200}$'),
  at           timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, seq),
  FOREIGN KEY (tenant_id, operation_id) REFERENCES app.operation (tenant_id, id)
);
CREATE INDEX operation_evidence_of ON app.operation_evidence (tenant_id, operation_id, seq);
CREATE FUNCTION app.operation_evidence_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'evidence: a record is never edited or removed' USING ERRCODE = '55000';
  END IF;
  IF app.current_principal() IS NOT NULL THEN
    RAISE EXCEPTION 'authorization denied: provider evidence is recorded by the runner' USING ERRCODE = '42501';
  END IF;
  NEW.at := now();
  RETURN NEW;
END
$$;
CREATE TRIGGER guard BEFORE INSERT OR UPDATE OR DELETE ON app.operation_evidence FOR EACH ROW EXECUTE FUNCTION app.operation_evidence_guard();

-- Callbacks as received, after their signature was checked. The intake only adds; the runner decides what they mean.
CREATE TABLE app.operation_callback (
  tenant_id    uuid        NOT NULL REFERENCES platform.tenant (id),
  operation    text        NOT NULL REFERENCES ai.operation_type (operation),
  message_id   text        NOT NULL CHECK (message_id ~ '^[A-Za-z0-9_:-]{8,128}$'),
  operation_id uuid        NOT NULL, -- as claimed by the sender: not a foreign key, the intake cannot read actions
  result       text        NOT NULL CHECK (result IN ('completed', 'failed', 'pending')),
  reference    text        CHECK (reference ~ '^[A-Za-z0-9_.:/-]{1,200}$'),
  received_at  timestamptz NOT NULL DEFAULT now(),
  applied_at   timestamptz,
  PRIMARY KEY (tenant_id, operation, message_id) -- a repeated delivery is one callback
);
CREATE INDEX operation_callback_waiting ON app.operation_callback (tenant_id, received_at) WHERE applied_at IS NULL;

-- A destination that keeps failing is left alone for a while. Nothing is lost: its actions wait.
CREATE TABLE app.operation_health (
  tenant_id  uuid        NOT NULL,
  operation  text        NOT NULL,
  failures   integer     NOT NULL,
  open_until timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, operation)
);
CREATE FUNCTION app.operation_health_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'health: never removed' USING ERRCODE = '55000';
  END IF;
  IF pg_trigger_depth() < 2 THEN
    IF app.current_principal() IS NULL THEN
      RAISE EXCEPTION 'authorization denied: the breaker is reset by a person' USING ERRCODE = '42501';
    END IF;
    PERFORM app.require('action.approve');
    NEW.failures := 0;
    NEW.open_until := NULL;
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END
$$;
CREATE TRIGGER guard BEFORE INSERT OR UPDATE OR DELETE ON app.operation_health FOR EACH ROW EXECUTE FUNCTION app.operation_health_guard();

-- ---- an accepted action counts against the daily limit like any other that left -------------------------------------------
CREATE OR REPLACE FUNCTION app.operation_refusals(p_tenant uuid, p_operation text, p_args jsonb, p_id uuid) RETURNS text[] LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
DECLARE
  r    text[] := '{}';
  t    ai.operation_type;
  rule app.operation_rule;
BEGIN
  SELECT * INTO t FROM ai.operation_type x WHERE x.operation = p_operation;
  IF t.state IS DISTINCT FROM 'ACTIVE' THEN
    r := r || 'type_disabled'::text;
  END IF;
  IF NOT app.operation_arguments_valid(t.fields, p_args) THEN
    RETURN r || 'invalid_arguments'::text;
  END IF;
  SELECT * INTO rule FROM app.operation_rule x WHERE x.tenant_id = p_tenant AND x.operation = p_operation ORDER BY x.version DESC LIMIT 1;
  IF rule.version IS NULL THEN
    r := r || 'no_rule'::text;
  ELSE
    IF NOT rule.enabled THEN
      r := r || 'rule_off'::text;
    END IF;
    IF p_args ? 'amountMinor' THEN
      IF rule.currency IS DISTINCT FROM (p_args ->> 'currency') THEN
        r := r || 'currency_not_allowed'::text;
      END IF;
      IF rule.max_amount_minor IS NULL OR (p_args ->> 'amountMinor')::bigint > rule.max_amount_minor THEN
        r := r || 'amount_over_limit'::text;
      END IF;
    END IF;
    IF (SELECT count(*) FROM app.operation o WHERE o.tenant_id = p_tenant AND o.operation = p_operation AND o.id IS DISTINCT FROM p_id
          AND o.state IN ('executing', 'retrying', 'accepted', 'succeeded', 'unknown') AND o.started_at > now() - interval '1 day') >= rule.max_per_day THEN
      r := r || 'daily_limit'::text;
    END IF;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM app.operation_endpoint e WHERE e.tenant_id = p_tenant AND e.operation = p_operation AND e.state = 'ACTIVE') THEN
    r := r || 'no_destination'::text;
  END IF;
  RETURN r;
END
$$;

-- ---- the existing guard keeps every move it knew. The moves that come from provider evidence are held below instead. ------
DROP TRIGGER guard ON app.operation;
CREATE TRIGGER guard BEFORE INSERT ON app.operation FOR EACH ROW EXECUTE FUNCTION app.operation_guard();
CREATE TRIGGER guard_update BEFORE UPDATE ON app.operation FOR EACH ROW
  WHEN (OLD.state <> 'accepted'
        AND NOT (OLD.state = 'unknown' AND app.current_principal() IS NULL)
        AND NOT (OLD.state IN ('succeeded', 'failed') AND NEW.state = OLD.state AND NEW.contradicted AND NOT OLD.contradicted))
  EXECUTE FUNCTION app.operation_guard();

-- Runs after the guard (triggers fire by name), so it sees what the guard decided.
CREATE FUNCTION app.operation_intake() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
DECLARE
  win integer;
BEGIN
  NEW.acknowledged_at := NULL;
  NEW.verify_after := NULL;
  NEW.verify_deadline := NULL;
  NEW.verify_attempts := 0;
  NEW.evidence_level := NULL;
  NEW.contradicted := false;
  SELECT e.duplicate_window_minutes INTO win FROM app.operation_endpoint e
    WHERE e.tenant_id = NEW.tenant_id AND e.operation = NEW.operation;
  IF coalesce(win, 0) > 0 AND NEW.state = 'awaiting_approval' THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('operation_duplicate:' || NEW.tenant_id::text || ':' || NEW.payload_sha256, 0));
    IF EXISTS (SELECT 1 FROM app.operation o WHERE o.tenant_id = NEW.tenant_id AND o.operation = NEW.operation
         AND o.payload_sha256 = NEW.payload_sha256 AND o.created_at > now() - make_interval(mins => win)
         AND o.state IN ('awaiting_approval', 'approved', 'executing', 'retrying', 'accepted', 'succeeded', 'unknown')) THEN
      NEW.state := 'denied';
      NEW.refusals := NEW.refusals || 'duplicate_request'::text;
    END IF;
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER h_intake BEFORE INSERT ON app.operation FOR EACH ROW EXECUTE FUNCTION app.operation_intake();

CREATE FUNCTION app.operation_verification_rules() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
DECLARE
  who   uuid := app.current_principal();
  e     app.operation_endpoint;
  asked jsonb := to_jsonb(NEW); -- what the statement asked for, before the columns are put back
BEGIN
  IF NEW.request_key IS DISTINCT FROM OLD.request_key THEN
    RAISE EXCEPTION 'action: what was asked for is not rewritten' USING ERRCODE = '55000';
  END IF;
  -- These are the database's and the runner's, set only as below.
  NEW.acknowledged_at := OLD.acknowledged_at;
  NEW.verify_deadline := OLD.verify_deadline;
  NEW.evidence_level := OLD.evidence_level;
  NEW.contradicted := OLD.contradicted;
  IF who IS NOT NULL THEN
    NEW.verify_after := OLD.verify_after;
    NEW.verify_attempts := OLD.verify_attempts;
  END IF;

  IF OLD.state = 'accepted' OR (OLD.state = 'unknown' AND who IS NULL)
     OR (OLD.state IN ('succeeded', 'failed') AND NEW.state = OLD.state AND (asked ->> 'contradicted')::boolean AND NOT OLD.contradicted) THEN
    -- the guard did not run: hold the request itself fixed here
    IF (NEW.operation, NEW.payload, NEW.payload_sha256, NEW.endpoint_sha256, NEW.requested_by, NEW.request_reason, NEW.rule_version,
        NEW.approvals_required, NEW.workflow_run_id, NEW.workflow_step, NEW.suggestion_id, NEW.expires_at, NEW.created_at)
       IS DISTINCT FROM
       (OLD.operation, OLD.payload, OLD.payload_sha256, OLD.endpoint_sha256, OLD.requested_by, OLD.request_reason, OLD.rule_version,
        OLD.approvals_required, OLD.workflow_run_id, OLD.workflow_step, OLD.suggestion_id, OLD.expires_at, OLD.created_at) THEN
      RAISE EXCEPTION 'action: what was asked for is not rewritten' USING ERRCODE = '55000';
    END IF;
    NEW.attempts := OLD.attempts;
    NEW.claimed_at := OLD.claimed_at;
    NEW.started_at := OLD.started_at;
    NEW.next_attempt_at := OLD.next_attempt_at;
    NEW.reconciled_by := OLD.reconciled_by;
    NEW.reconciliation := OLD.reconciliation;

    IF OLD.state IN ('succeeded', 'failed') THEN
      IF who IS NOT NULL OR NOT EXISTS (SELECT 1 FROM app.operation_evidence v WHERE v.tenant_id = OLD.tenant_id
           AND v.operation_id = OLD.id AND v.result = 'contradiction') THEN
        RAISE EXCEPTION 'action: a contradiction needs the evidence for it' USING ERRCODE = '55000';
      END IF;
      NEW.contradicted := true;
      NEW.finished_at := OLD.finished_at;
    ELSIF who IS NOT NULL THEN
      -- A person may stop the checking; what happened is then recorded by reconciliation, like any unknown outcome.
      PERFORM app.require('action.approve');
      IF OLD.state = 'accepted' AND NEW.state = 'accepted' THEN
        NEW.verify_after := now(); -- or ask again now
      ELSIF NEW.state = 'unknown' THEN
        NEW.outcome_code := 'verification_stopped';
        NEW.verify_after := NULL;
        NEW.finished_at := now();
      ELSE
        RAISE EXCEPTION 'action: % cannot become %', OLD.state, NEW.state USING ERRCODE = '55000';
      END IF;
    ELSIF NEW.state IN ('succeeded', 'failed') THEN
      IF NOT EXISTS (SELECT 1 FROM app.operation_evidence v WHERE v.tenant_id = OLD.tenant_id AND v.operation_id = OLD.id
           AND v.result = CASE WHEN NEW.state = 'succeeded' THEN 'completed' ELSE 'failed' END) THEN
        RAISE EXCEPTION 'action: the receiving system has not said so' USING ERRCODE = '55000';
      END IF;
      NEW.evidence_level := 'verified';
      NEW.verify_after := NULL;
      NEW.finished_at := now();
    ELSIF NEW.state = 'unknown' THEN
      NEW.finished_at := coalesce(OLD.finished_at, now());
    ELSIF NEW.state <> OLD.state THEN
      RAISE EXCEPTION 'action: % cannot become %', OLD.state, NEW.state USING ERRCODE = '55000';
    END IF;
    RETURN NEW;
  END IF;

  -- The guard ran.
  IF NEW.state = 'executing' AND OLD.state IN ('approved', 'retrying') THEN
    -- The requester must still be permitted at the moment of sending, whether or not Phase 16 is enforced.
    IF NOT app.authz_holds(OLD.requested_by, 'action.request') THEN
      NEW.state := CASE WHEN OLD.attempts = 0 THEN 'denied' ELSE 'unknown' END;
      NEW.outcome_code := CASE WHEN OLD.attempts = 0 THEN NULL ELSE 'retry_refused' END;
      NEW.refusals := NEW.refusals || 'requester_not_permitted'::text;
      NEW.attempts := OLD.attempts;
      NEW.claimed_at := OLD.claimed_at;
      NEW.started_at := OLD.started_at;
      NEW.finished_at := now();
    END IF;
  ELSIF OLD.state = 'executing' AND NEW.state IN ('succeeded', 'unknown') THEN
    SELECT * INTO e FROM app.operation_endpoint x WHERE x.tenant_id = OLD.tenant_id AND x.operation = OLD.operation;
    IF NEW.state = 'succeeded' THEN
      NEW.acknowledged_at := now();
      IF coalesce(e.verify, 'none') = 'none' THEN
        NEW.evidence_level := 'acknowledged';
      ELSE
        NEW.state := 'accepted';
        NEW.finished_at := NULL;
      END IF;
    END IF;
    IF NEW.state IN ('accepted', 'unknown') AND coalesce(e.verify, 'none') <> 'none' THEN
      NEW.verify_after := now() + interval '30 seconds';
      NEW.verify_deadline := now() + make_interval(mins => e.verify_window_minutes);
    END IF;
  ELSIF OLD.state = 'unknown' AND NEW.state IN ('succeeded', 'failed') THEN
    NEW.evidence_level := 'attested';
    NEW.verify_after := NULL;
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER h_verification BEFORE UPDATE ON app.operation FOR EACH ROW EXECUTE FUNCTION app.operation_verification_rules();

-- A person's reconciliation is recorded as their verification; an outcome from evidence has its own record.
CREATE OR REPLACE FUNCTION app.operation_recorded() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO app.operation_decision (tenant_id, operation_id, stage, effect, refusals, rule_version)
    VALUES (NEW.tenant_id, NEW.id, 'request', CASE WHEN NEW.state = 'denied' THEN 'DENY' ELSE 'REQUIRE_APPROVAL' END,
            NEW.refusals, NEW.rule_version);
    IF NEW.suggestion_id IS NOT NULL THEN
      UPDATE app.operation_suggestion SET state = 'accepted' WHERE tenant_id = NEW.tenant_id AND id = NEW.suggestion_id;
    END IF;
    RETURN NULL;
  END IF;
  IF OLD.state IN ('approved', 'retrying') AND NEW.state IS DISTINCT FROM OLD.state AND NEW.state IN ('executing', 'denied', 'unknown')
     AND app.current_principal() IS NULL THEN
    INSERT INTO app.operation_decision (tenant_id, operation_id, stage, effect, refusals, rule_version)
    VALUES (NEW.tenant_id, NEW.id, 'execute', CASE WHEN NEW.state = 'executing' THEN 'PROCEED' ELSE 'DENY' END,
            NEW.refusals, NEW.rule_version);
  END IF;
  IF NEW.state = 'executing' AND OLD.state <> 'executing' THEN
    INSERT INTO app.operation_attempt (tenant_id, operation_id, attempt) VALUES (NEW.tenant_id, NEW.id, NEW.attempts);
  END IF;
  IF OLD.state = 'unknown' AND NEW.state IN ('succeeded', 'failed') AND app.current_principal() IS NOT NULL THEN
    INSERT INTO app.operation_verification (tenant_id, operation_id, verdict, evidence, verified_by)
    VALUES (NEW.tenant_id, NEW.id, CASE WHEN NEW.state = 'succeeded' THEN 'confirmed' ELSE 'not_confirmed' END,
            NEW.reconciliation, NEW.reconciled_by);
  END IF;
  RETURN NULL;
END
$$;

-- ---- the breaker, and the evidence event that Phase 19 will read ----------------------------------------------------------
INSERT INTO events.event_type (type, version, owner, category, classification, publisher_role) VALUES
  ('operation.state_changed', 1, 'execution', 'domain', 'internal', 'mr_app');

CREATE FUNCTION app.operation_published() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
DECLARE
  bad boolean;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.state = OLD.state AND NEW.contradicted = OLD.contradicted THEN
      RETURN NULL;
    END IF;
    IF OLD.state = 'executing' THEN
      bad := coalesce(NEW.provider_status >= 500 OR NEW.provider_status = 429, NEW.state NOT IN ('succeeded', 'accepted'));
      INSERT INTO app.operation_health (tenant_id, operation, failures, open_until)
      VALUES (NEW.tenant_id, NEW.operation, CASE WHEN bad THEN 1 ELSE 0 END, NULL)
      ON CONFLICT (tenant_id, operation) DO UPDATE SET
        failures = CASE WHEN bad THEN app.operation_health.failures + 1 ELSE 0 END,
        open_until = CASE WHEN bad AND app.operation_health.failures + 1 >= 5 THEN now() + interval '5 minutes' END;
    END IF;
  END IF;
  -- Identifiers and states only: no arguments, addresses or provider text.
  INSERT INTO app.event (tenant_id, type, version, aggregate_type, aggregate_id, correlation_id, occurred_at, data)
  VALUES (NEW.tenant_id, 'operation.state_changed', 1, 'operation', NEW.id, coalesce(NEW.workflow_run_id, NEW.id), now(),
    jsonb_build_object('operationId', NEW.id, 'operation', NEW.operation, 'state', NEW.state, 'attempts', NEW.attempts::text,
      'code', coalesce(NEW.outcome_code, ''), 'evidence', coalesce(NEW.evidence_level, ''),
      'contradicted', CASE WHEN NEW.contradicted THEN 'yes' ELSE 'no' END));
  RETURN NULL;
END
$$;
CREATE TRIGGER published AFTER INSERT OR UPDATE ON app.operation FOR EACH ROW EXECUTE FUNCTION app.operation_published();

-- An action still being checked has no outcome yet, so what there is to undo is not known.
CREATE FUNCTION app.workflow_compensation_waits() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM app.operation o WHERE o.tenant_id = NEW.tenant_id AND o.workflow_run_id = NEW.compensates
             AND o.state = 'accepted') THEN
    RAISE EXCEPTION 'workflow: settle the run''s open and unknown actions first' USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER a_compensation_waits BEFORE INSERT ON app.workflow_run FOR EACH ROW WHEN (NEW.compensates IS NOT NULL)
  EXECUTE FUNCTION app.workflow_compensation_waits();

-- ---- isolation -------------------------------------------------------------------------------------------------------------
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['operation_evidence', 'operation_callback', 'operation_health'] LOOP
    EXECUTE format('ALTER TABLE app.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE app.%I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON app.%I TO mr_app USING (tenant_id = app.current_tenant()) WITH CHECK (tenant_id = app.current_tenant())', t);
    EXECUTE format('REVOKE ALL ON app.%I FROM PUBLIC', t);
  END LOOP;
END $$;
GRANT SELECT, INSERT ON app.operation_evidence TO mr_app;
GRANT SELECT, UPDATE (applied_at) ON app.operation_callback TO mr_app;
GRANT SELECT, INSERT, UPDATE ON app.operation_health TO mr_app;

CREATE POLICY ingress_isolation ON app.operation_callback TO mr_ingress
  USING (tenant_id = app.current_tenant()) WITH CHECK (tenant_id = app.current_tenant());
GRANT INSERT (tenant_id, operation, message_id, operation_id, result, reference), SELECT (tenant_id, operation, message_id)
  ON app.operation_callback TO mr_ingress;
CREATE POLICY ingress_reads ON app.operation_endpoint FOR SELECT TO mr_ingress USING (tenant_id = app.current_tenant());
GRANT SELECT (tenant_id, operation, verify, callback_secret_ref, state) ON app.operation_endpoint TO mr_ingress;

-- queue discovery and counts, without arguments or names
GRANT SELECT (verify_after, verify_deadline, contradicted) ON app.operation TO mr_maintenance;
GRANT SELECT (tenant_id, received_at, applied_at) ON app.operation_callback TO mr_maintenance;
GRANT SELECT (tenant_id, open_until) ON app.operation_health TO mr_maintenance;
CREATE POLICY counts ON app.operation_callback FOR SELECT TO mr_maintenance USING (true);
CREATE POLICY counts ON app.operation_health FOR SELECT TO mr_maintenance USING (true);

COMMIT;
