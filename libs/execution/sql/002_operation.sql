-- migration: 002_operation
-- domain: execution
-- purpose: Phase 18. Further actions: requested by a person (or by a workflow a person started), sent with an idempotency key,
--   at most once unless the endpoint is declared idempotent, then a bounded number of times; unknown outcomes settled by a
--   person; verification records; suggestions that only a person can turn into a request.
-- compatibility: expand
-- recovery: forward-only: set every row of ai.operation_type to DISABLED to stop every request and send
-- tenant-impact: high
-- security-review: Phase 18; independent review pending
-- dynamic-sql-reviewed: policies and revokes for four new tables, names fixed in the statement
-- index-lock-ack: indexes are on tables created in this migration and still empty
-- Requires policy 002. Applied as a superuser. app.operation_approval and app.workflow_run come later; read at run time only.

BEGIN;

CREATE TABLE app.operation (
  tenant_id          uuid        NOT NULL REFERENCES platform.tenant (id),
  id                 uuid        NOT NULL DEFAULT gen_random_uuid(), -- also the idempotency key sent to the receiver
  operation          text        NOT NULL REFERENCES ai.operation_type (operation),
  payload            jsonb,                                          -- the arguments; NULL once erased
  payload_sha256     text        NOT NULL CHECK (payload_sha256 ~ '^[0-9a-f]{64}$'),
  endpoint_sha256    text        NOT NULL CHECK (endpoint_sha256 ~ '^[0-9a-f]{64}$'),
  state              text        NOT NULL CHECK (state IN ('denied', 'awaiting_approval', 'approved', 'rejected', 'cancelled',
                                   'expired', 'executing', 'retrying', 'succeeded', 'failed', 'unknown')),
  refusals           text[]      NOT NULL DEFAULT '{}',
  rule_version       integer,
  approvals_required integer,
  requested_by       uuid        NOT NULL,
  request_reason     text        NOT NULL CHECK (length(btrim(request_reason)) >= 10),
  workflow_run_id    uuid,
  workflow_step      integer,
  suggestion_id      uuid,
  attempts           integer     NOT NULL DEFAULT 0,
  next_attempt_at    timestamptz,
  claimed_at         timestamptz,
  outcome_code       text        CHECK (outcome_code ~ '^[a-z0-9_]{1,40}$'),
  provider_status    integer     CHECK (provider_status BETWEEN 100 AND 599),
  reconciled_by      uuid,
  reconciliation     text        CHECK (length(btrim(reconciliation)) BETWEEN 10 AND 1000),
  expires_at         timestamptz NOT NULL,
  created_at         timestamptz NOT NULL DEFAULT now(),
  started_at         timestamptz,
  finished_at        timestamptz,
  PRIMARY KEY (tenant_id, id)
);
CREATE UNIQUE INDEX operation_one_per_step ON app.operation (tenant_id, workflow_run_id, workflow_step) WHERE workflow_run_id IS NOT NULL;
CREATE INDEX operation_queue ON app.operation (state, created_at) WHERE state IN ('awaiting_approval', 'approved', 'executing', 'retrying');

CREATE TABLE app.operation_attempt (
  tenant_id       uuid        NOT NULL,
  operation_id    uuid        NOT NULL,
  attempt         integer     NOT NULL,
  started_at      timestamptz NOT NULL DEFAULT now(),
  finished_at     timestamptz,
  state           text        CHECK (state IN ('succeeded', 'failed', 'unknown')),
  outcome_code    text,
  provider_status integer,
  PRIMARY KEY (tenant_id, operation_id, attempt),
  FOREIGN KEY (tenant_id, operation_id) REFERENCES app.operation (tenant_id, id)
);

CREATE TABLE app.operation_verification (
  tenant_id    uuid        NOT NULL,
  seq          bigint      GENERATED ALWAYS AS IDENTITY,
  operation_id uuid        NOT NULL,
  verdict      text        NOT NULL CHECK (verdict IN ('confirmed', 'not_confirmed')),
  evidence     text        NOT NULL CHECK (length(btrim(evidence)) BETWEEN 10 AND 1000),
  verified_by  uuid        NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, seq),
  FOREIGN KEY (tenant_id, operation_id) REFERENCES app.operation (tenant_id, id)
);

-- Something a person may choose to ask for. It is never sent: only the request a person makes from it can be.
CREATE TABLE app.operation_suggestion (
  tenant_id    uuid        NOT NULL REFERENCES platform.tenant (id),
  id           uuid        NOT NULL DEFAULT gen_random_uuid(),
  operation    text        NOT NULL REFERENCES ai.operation_type (operation),
  payload      jsonb,
  note         text        CHECK (length(note) <= 500),
  receipt_id   uuid,
  task_id      uuid,
  state        text        NOT NULL DEFAULT 'open' CHECK (state IN ('open', 'accepted', 'dismissed')),
  decided_by   uuid,
  decided_at   timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, id)
);

CREATE FUNCTION app.operation_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
DECLARE
  who     uuid := app.current_principal();
  t       ai.operation_type;
  rule    app.operation_rule;
  e       app.operation_endpoint;
  run     record;
  refuse  text[];
  digest  text;
  verdict text;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.workflow_run_id IS NULL THEN
      IF who IS NULL THEN
        RAISE EXCEPTION 'authorization denied: an action is asked for by a person' USING ERRCODE = '42501';
      END IF;
      PERFORM app.require('action.request');
      NEW.requested_by := who;
      NEW.workflow_step := NULL;
    ELSE
      -- A workflow may ask only for exactly what the person who started it wrote down for this step.
      IF who IS NOT NULL THEN
        RAISE EXCEPTION 'authorization denied: only the workflow runner asks for a workflow step' USING ERRCODE = '42501';
      END IF;
      SELECT w.started_by, w.state, w.current_step, w.payload INTO run FROM app.workflow_run w
        WHERE w.tenant_id = NEW.tenant_id AND w.id = NEW.workflow_run_id FOR UPDATE;
      IF NOT FOUND OR run.state <> 'waiting_action' OR run.current_step IS DISTINCT FROM NEW.workflow_step
         OR (run.payload -> (NEW.workflow_step::text)) IS DISTINCT FROM NEW.payload THEN
        RAISE EXCEPTION 'action: the workflow is not asking for that' USING ERRCODE = '55000';
      END IF;
      NEW.requested_by := run.started_by;
      NEW.suggestion_id := NULL;
    END IF;
    SELECT * INTO t FROM ai.operation_type x WHERE x.operation = NEW.operation;
    IF NOT FOUND OR NOT app.operation_arguments_valid(t.fields, NEW.payload) THEN
      RAISE EXCEPTION 'action: the arguments do not fit this type' USING ERRCODE = '23514';
    END IF;
    IF NEW.suggestion_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM app.operation_suggestion s WHERE s.tenant_id = NEW.tenant_id
         AND s.id = NEW.suggestion_id AND s.state = 'open' AND s.operation = NEW.operation AND s.payload = NEW.payload) THEN
      RAISE EXCEPTION 'action: that suggestion is not open, or says something else' USING ERRCODE = '55000';
    END IF;
    SELECT * INTO rule FROM app.operation_rule x WHERE x.tenant_id = NEW.tenant_id AND x.operation = NEW.operation
      ORDER BY x.version DESC LIMIT 1;
    SELECT * INTO e FROM app.operation_endpoint x WHERE x.tenant_id = NEW.tenant_id AND x.operation = NEW.operation;
    refuse := app.operation_refusals(NEW.tenant_id, NEW.operation, NEW.payload, NEW.id);
    NEW.payload_sha256 := encode(sha256(convert_to(NEW.payload::text, 'UTF8')), 'hex');
    NEW.endpoint_sha256 := encode(sha256(convert_to(coalesce(e.url || ' ' || e.secret_ref || ' ' || e.idempotent || ' ' || e.max_attempts, ''), 'UTF8')), 'hex');
    NEW.refusals := refuse;
    NEW.state := CASE WHEN cardinality(refuse) = 0 THEN 'awaiting_approval' ELSE 'denied' END;
    NEW.rule_version := rule.version;
    NEW.approvals_required := rule.approvals_required;
    NEW.expires_at := now() + make_interval(mins => coalesce(rule.approval_ttl_minutes, 0));
    NEW.attempts := 0;
    NEW.next_attempt_at := NULL;
    NEW.claimed_at := NULL;
    NEW.outcome_code := NULL;
    NEW.provider_status := NULL;
    NEW.reconciled_by := NULL;
    NEW.reconciliation := NULL;
    NEW.created_at := now();
    NEW.started_at := NULL;
    NEW.finished_at := NULL;
    RETURN NEW;
  END IF;

  IF (NEW.operation, NEW.payload_sha256, NEW.endpoint_sha256, NEW.requested_by, NEW.request_reason, NEW.rule_version,
      NEW.approvals_required, NEW.workflow_run_id, NEW.workflow_step, NEW.suggestion_id, NEW.expires_at, NEW.created_at)
     IS DISTINCT FROM
     (OLD.operation, OLD.payload_sha256, OLD.endpoint_sha256, OLD.requested_by, OLD.request_reason, OLD.rule_version,
      OLD.approvals_required, OLD.workflow_run_id, OLD.workflow_step, OLD.suggestion_id, OLD.expires_at, OLD.created_at) THEN
    RAISE EXCEPTION 'action: what was asked for is not rewritten' USING ERRCODE = '55000';
  END IF;

  -- Arguments can only be erased, after the outcome is settled.
  IF NEW.payload IS DISTINCT FROM OLD.payload THEN
    IF NEW.payload IS NOT NULL OR NEW.state <> OLD.state
       OR OLD.state NOT IN ('denied', 'rejected', 'cancelled', 'expired', 'succeeded', 'failed') THEN
      RAISE EXCEPTION 'action: arguments are only erased, once the outcome is settled' USING ERRCODE = '55000';
    END IF;
    IF who IS NULL THEN
      RAISE EXCEPTION 'authorization denied: arguments are erased by a person' USING ERRCODE = '42501';
    END IF;
    PERFORM app.require('policy.manage');
    OLD.payload := NULL;
    RETURN OLD;
  END IF;

  -- The counters are the database's; only the transitions below change them.
  NEW.attempts := OLD.attempts;
  NEW.claimed_at := OLD.claimed_at;
  NEW.started_at := OLD.started_at;
  NEW.next_attempt_at := OLD.next_attempt_at;

  IF OLD.state = 'awaiting_approval' AND NEW.state IN ('approved', 'rejected') THEN
    IF pg_trigger_depth() < 2 THEN
      RAISE EXCEPTION 'authorization denied: only approval records decide' USING ERRCODE = '42501';
    END IF;
    IF NEW.state = 'rejected' THEN
      NEW.finished_at := now();
    END IF;
  ELSIF OLD.state IN ('awaiting_approval', 'approved') AND NEW.state = 'cancelled' THEN
    IF who IS NULL THEN
      RAISE EXCEPTION 'authorization denied: an action is cancelled by a person' USING ERRCODE = '42501';
    END IF;
    PERFORM app.require(CASE WHEN who = OLD.requested_by THEN 'action.request' ELSE 'action.approve' END);
    NEW.finished_at := now();
  ELSIF OLD.state = 'retrying' AND NEW.state = 'unknown' AND who IS NOT NULL THEN
    -- Stopping retries does not recall what may already have arrived.
    PERFORM app.require(CASE WHEN who = OLD.requested_by THEN 'action.request' ELSE 'action.approve' END);
    NEW.outcome_code := 'cancelled_during_retry';
    NEW.next_attempt_at := NULL;
    NEW.finished_at := now();
  ELSIF OLD.state IN ('awaiting_approval', 'approved') AND NEW.state = 'expired' AND who IS NULL AND OLD.expires_at <= now() THEN
    NEW.finished_at := now();
  ELSIF OLD.state IN ('approved', 'retrying') AND NEW.state = 'executing' AND who IS NULL THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('operation_claim:' || OLD.tenant_id::text, 0));
    refuse := app.operation_refusals(OLD.tenant_id, OLD.operation, OLD.payload, OLD.id);
    IF OLD.expires_at <= now() THEN
      refuse := refuse || 'approval_expired'::text;
    END IF;
    IF OLD.rule_version IS DISTINCT FROM (SELECT max(r.version) FROM app.operation_rule r
                                          WHERE r.tenant_id = OLD.tenant_id AND r.operation = OLD.operation) THEN
      refuse := refuse || 'rule_changed'::text;
    END IF;
    IF (SELECT count(DISTINCT a.decided_by) FROM app.operation_approval a WHERE a.tenant_id = OLD.tenant_id AND a.operation_id = OLD.id
          AND a.decision = 'approved' AND a.payload_sha256 = OLD.payload_sha256 AND a.endpoint_sha256 = OLD.endpoint_sha256)
       < coalesce(OLD.approvals_required, 1) THEN
      refuse := refuse || 'no_approval'::text;
    END IF;
    SELECT * INTO e FROM app.operation_endpoint x WHERE x.tenant_id = OLD.tenant_id AND x.operation = OLD.operation;
    digest := encode(sha256(convert_to(coalesce(e.url || ' ' || e.secret_ref || ' ' || e.idempotent || ' ' || e.max_attempts, ''), 'UTF8')), 'hex');
    IF digest <> OLD.endpoint_sha256 THEN
      refuse := refuse || 'destination_changed'::text;
    END IF;
    IF OLD.workflow_run_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM app.workflow_run w WHERE w.tenant_id = OLD.tenant_id
          AND w.id = OLD.workflow_run_id AND w.state IN ('waiting_action', 'needs_attention')) THEN
      refuse := refuse || 'workflow_stopped'::text;
    END IF;
    IF OLD.state = 'retrying' AND OLD.next_attempt_at > now() THEN
      RAISE EXCEPTION 'action: not due yet' USING ERRCODE = '55000';
    END IF;
    IF cardinality(refuse) = 0 THEN
      NEW.claimed_at := now();
      NEW.started_at := coalesce(OLD.started_at, now());
      NEW.attempts := OLD.attempts + 1;
      NEW.next_attempt_at := NULL;
    ELSE
      -- After an attempt that may have arrived, a refusal cannot claim nothing happened.
      NEW.state := CASE WHEN OLD.attempts = 0 THEN 'denied' ELSE 'unknown' END;
      NEW.outcome_code := CASE WHEN OLD.attempts = 0 THEN NULL ELSE 'retry_refused' END;
      NEW.next_attempt_at := NULL;
      NEW.finished_at := now();
    END IF;
    NEW.refusals := refuse;
  ELSIF OLD.state = 'executing' AND NEW.state IN ('succeeded', 'failed', 'unknown') AND who IS NULL THEN
    verdict := NEW.state;
    UPDATE app.operation_attempt SET finished_at = now(), state = verdict, outcome_code = NEW.outcome_code,
      provider_status = NEW.provider_status WHERE tenant_id = OLD.tenant_id AND operation_id = OLD.id AND attempt = OLD.attempts;
    SELECT * INTO e FROM app.operation_endpoint x WHERE x.tenant_id = OLD.tenant_id AND x.operation = OLD.operation;
    digest := encode(sha256(convert_to(coalesce(e.url || ' ' || e.secret_ref || ' ' || e.idempotent || ' ' || e.max_attempts, ''), 'UTF8')), 'hex');
    IF digest = OLD.endpoint_sha256 AND e.idempotent AND OLD.attempts < e.max_attempts AND (verdict = 'unknown'
         OR NEW.provider_status = 429 OR (verdict = 'failed' AND NEW.provider_status IS NULL)) THEN
      NEW.state := 'retrying';
      NEW.next_attempt_at := now() + interval '30 seconds' * (2 ^ (OLD.attempts - 1));
    ELSE
      IF verdict = 'failed' AND EXISTS (SELECT 1 FROM app.operation_attempt a WHERE a.tenant_id = OLD.tenant_id
            AND a.operation_id = OLD.id AND a.state = 'unknown') THEN
        NEW.state := 'unknown';
      END IF;
      NEW.finished_at := now();
    END IF;
  ELSIF OLD.state = 'unknown' AND NEW.state IN ('succeeded', 'failed') THEN
    IF who IS NULL THEN
      RAISE EXCEPTION 'authorization denied: an unknown outcome is settled by a person' USING ERRCODE = '42501';
    END IF;
    PERFORM app.require('action.approve');
    IF NEW.reconciliation IS NULL THEN
      RAISE EXCEPTION 'action: say how the outcome was established' USING ERRCODE = '23514';
    END IF;
    NEW.reconciled_by := who;
  ELSE
    RAISE EXCEPTION 'action: % cannot become %', OLD.state, NEW.state USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER guard BEFORE INSERT OR UPDATE ON app.operation FOR EACH ROW EXECUTE FUNCTION app.operation_guard();

CREATE FUNCTION app.operation_recorded() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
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
  IF OLD.state = 'unknown' AND NEW.state IN ('succeeded', 'failed') THEN
    INSERT INTO app.operation_verification (tenant_id, operation_id, verdict, evidence, verified_by)
    VALUES (NEW.tenant_id, NEW.id, CASE WHEN NEW.state = 'succeeded' THEN 'confirmed' ELSE 'not_confirmed' END,
            NEW.reconciliation, NEW.reconciled_by);
  END IF;
  RETURN NULL;
END
$$;
CREATE TRIGGER recorded AFTER INSERT OR UPDATE ON app.operation FOR EACH ROW EXECUTE FUNCTION app.operation_recorded();
CREATE TRIGGER never_removed BEFORE DELETE ON app.operation FOR EACH ROW EXECUTE FUNCTION ai.never_changed();
CREATE TRIGGER record_new AFTER INSERT ON app.operation FOR EACH ROW EXECUTE FUNCTION app.ai_record('operation.requested');
CREATE TRIGGER record AFTER UPDATE ON app.operation FOR EACH ROW EXECUTE FUNCTION app.ai_record('operation.changed');

CREATE FUNCTION app.operation_attempt_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
BEGIN
  IF TG_OP = 'DELETE' OR pg_trigger_depth() < 2 THEN
    RAISE EXCEPTION 'action: attempts are written by the action itself' USING ERRCODE = '42501';
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.finished_at IS NOT NULL THEN
    RAISE EXCEPTION 'action: a finished attempt is not rewritten' USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER guard BEFORE INSERT OR UPDATE OR DELETE ON app.operation_attempt FOR EACH ROW EXECUTE FUNCTION app.operation_attempt_guard();

CREATE FUNCTION app.operation_verification_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'verification: a record is never edited or removed' USING ERRCODE = '55000';
  END IF;
  IF app.current_principal() IS NULL THEN
    RAISE EXCEPTION 'authorization denied: an outcome is verified by a person' USING ERRCODE = '42501';
  END IF;
  PERFORM app.require('action.approve');
  IF NOT EXISTS (SELECT 1 FROM app.operation o WHERE o.tenant_id = NEW.tenant_id AND o.id = NEW.operation_id
                 AND o.state IN ('succeeded', 'failed', 'unknown')) THEN
    RAISE EXCEPTION 'verification: no such action with an outcome' USING ERRCODE = '55000';
  END IF;
  NEW.verified_by := app.current_principal();
  NEW.created_at := now();
  RETURN NEW;
END
$$;
CREATE TRIGGER guard BEFORE INSERT OR UPDATE OR DELETE ON app.operation_verification
  FOR EACH ROW EXECUTE FUNCTION app.operation_verification_guard();

CREATE FUNCTION app.operation_suggestion_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
DECLARE
  t record; -- not a composite type: erasing roles compile this too and have no use of schema ai
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'suggestion: never removed' USING ERRCODE = '55000';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF app.current_principal() IS NOT NULL THEN
      PERFORM app.require('ai.use');
    END IF;
    SELECT * INTO t FROM ai.operation_type x WHERE x.operation = NEW.operation;
    IF NOT FOUND OR t.state <> 'ACTIVE' OR NOT app.operation_arguments_valid(t.fields, NEW.payload) THEN
      RAISE EXCEPTION 'suggestion: that cannot be suggested' USING ERRCODE = '23514';
    END IF;
    NEW.state := 'open';
    NEW.decided_by := NULL;
    NEW.decided_at := NULL;
    NEW.created_at := now();
    RETURN NEW;
  END IF;
  IF (NEW.operation, NEW.receipt_id, NEW.task_id, NEW.note, NEW.created_at)
     IS DISTINCT FROM (OLD.operation, OLD.receipt_id, OLD.task_id, OLD.note, OLD.created_at) THEN
    RAISE EXCEPTION 'suggestion: not rewritten' USING ERRCODE = '55000';
  END IF;
  -- Erasure with the message it came from. Checked first: the roles that erase content cannot run the functions below.
  IF NEW.payload IS NULL AND OLD.payload IS NOT NULL AND NEW.state = OLD.state AND pg_trigger_depth() > 1 THEN
    RETURN NEW;
  END IF;
  IF NEW.payload IS DISTINCT FROM OLD.payload OR OLD.state <> 'open' THEN
    RAISE EXCEPTION 'suggestion: not open' USING ERRCODE = '55000';
  END IF;
  IF NEW.state = 'accepted' AND pg_trigger_depth() < 2 THEN
    RAISE EXCEPTION 'authorization denied: a suggestion is accepted by asking for the action' USING ERRCODE = '42501';
  END IF;
  IF NEW.state = 'dismissed' THEN
    PERFORM app.require('action.request');
  END IF;
  NEW.decided_by := app.current_principal();
  NEW.decided_at := now();
  RETURN NEW;
END
$$;
CREATE TRIGGER guard BEFORE INSERT OR UPDATE OR DELETE ON app.operation_suggestion
  FOR EACH ROW EXECUTE FUNCTION app.operation_suggestion_guard();

CREATE FUNCTION app.operation_suggestion_erased_with_content() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
BEGIN
  UPDATE app.operation_suggestion SET payload = NULL WHERE tenant_id = OLD.tenant_id AND receipt_id = OLD.id AND payload IS NOT NULL;
  RETURN NULL;
END
$$;
CREATE TRIGGER operation_suggestion_erased AFTER UPDATE OF body ON app.inbound_receipt
  FOR EACH ROW WHEN (OLD.body IS NOT NULL AND NEW.body IS NULL) EXECUTE FUNCTION app.operation_suggestion_erased_with_content();

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['operation', 'operation_attempt', 'operation_verification', 'operation_suggestion'] LOOP
    EXECUTE format('ALTER TABLE app.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE app.%I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON app.%I TO mr_app USING (tenant_id = app.current_tenant()) WITH CHECK (tenant_id = app.current_tenant())', t);
    EXECUTE format('REVOKE ALL ON app.%I FROM PUBLIC', t);
  END LOOP;
END $$;
CREATE POLICY queue_discovery ON app.operation FOR SELECT TO mr_maintenance USING (true);
CREATE POLICY operator_erases ON app.operation_suggestion TO mr_platform USING (true) WITH CHECK (true);
CREATE POLICY retention_erases ON app.operation_suggestion TO mr_maintenance USING (true) WITH CHECK (true);
GRANT SELECT, INSERT, UPDATE ON app.operation, app.operation_attempt, app.operation_suggestion TO mr_app;
GRANT SELECT, INSERT ON app.operation_verification TO mr_app;
GRANT SELECT (tenant_id, state, expires_at, next_attempt_at, claimed_at) ON app.operation TO mr_maintenance;
GRANT SELECT (tenant_id, receipt_id, payload), UPDATE (payload) ON app.operation_suggestion TO mr_platform, mr_maintenance;

COMMIT;
