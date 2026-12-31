-- migration: 002_operation_approval
-- domain: approval
-- purpose: Phase 16. Approval chains: N different people, as the rule says, never the requester, before an expiry, revocable.
--   The same for an approval step of a workflow.
-- compatibility: expand
-- recovery: forward-only: set every row of ai.operation_type to DISABLED and ai.workflow_switch to DISABLED
-- tenant-impact: high
-- security-review: Phase 16; independent review pending
-- dynamic-sql-reviewed: policies and revokes for two new tables, names fixed in the statement
-- index-lock-ack: indexes are on tables created in this migration and still empty
-- Requires execution 002. Applied as a superuser. app.workflow_run is created by workflow 001; read at run time only.

BEGIN;

CREATE TABLE app.operation_approval (
  tenant_id       uuid        NOT NULL,
  seq             bigint      GENERATED ALWAYS AS IDENTITY,
  operation_id    uuid        NOT NULL,
  decision        text        NOT NULL CHECK (decision IN ('approved', 'rejected', 'revoked')),
  payload_sha256  text        NOT NULL,
  endpoint_sha256 text        NOT NULL,
  decided_by      uuid        NOT NULL,
  reason          text        NOT NULL CHECK (length(btrim(reason)) BETWEEN 10 AND 1000),
  created_at      timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, seq),
  FOREIGN KEY (tenant_id, operation_id) REFERENCES app.operation (tenant_id, id)
);
CREATE UNIQUE INDEX operation_approval_once ON app.operation_approval (tenant_id, operation_id, decided_by) WHERE decision = 'approved';

CREATE FUNCTION app.operation_approval_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
DECLARE
  o app.operation;
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'approval: a decision is never edited or removed' USING ERRCODE = '55000';
  END IF;
  IF app.current_principal() IS NULL THEN
    RAISE EXCEPTION 'authorization denied: an action is approved by a person' USING ERRCODE = '42501';
  END IF;
  PERFORM app.require('action.approve');
  SELECT * INTO o FROM app.operation x WHERE x.tenant_id = NEW.tenant_id AND x.id = NEW.operation_id FOR UPDATE;
  IF NOT FOUND OR NOT (o.state = 'awaiting_approval' OR (NEW.decision = 'revoked' AND o.state = 'approved')) THEN
    RAISE EXCEPTION 'approval: no such action awaiting this decision' USING ERRCODE = '55000';
  END IF;
  IF NEW.decision = 'approved' THEN
    IF o.requested_by = app.current_principal() THEN
      RAISE EXCEPTION 'authorization denied: the person who asked cannot approve' USING ERRCODE = '42501';
    END IF;
    IF o.expires_at <= now() THEN
      RAISE EXCEPTION 'approval: the time to approve has passed' USING ERRCODE = '55000';
    END IF;
    IF NEW.payload_sha256 IS DISTINCT FROM o.payload_sha256 THEN
      RAISE EXCEPTION 'approval: that is not what would be sent' USING ERRCODE = '55000';
    END IF;
  END IF;
  NEW.payload_sha256 := o.payload_sha256;
  NEW.endpoint_sha256 := o.endpoint_sha256;
  NEW.decided_by := app.current_principal();
  NEW.created_at := now();
  RETURN NEW;
END
$$;
CREATE TRIGGER guard BEFORE INSERT OR UPDATE OR DELETE ON app.operation_approval
  FOR EACH ROW EXECUTE FUNCTION app.operation_approval_guard();

CREATE FUNCTION app.operation_approval_applies() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
BEGIN
  IF NEW.decision = 'rejected' THEN
    UPDATE app.operation SET state = 'rejected' WHERE tenant_id = NEW.tenant_id AND id = NEW.operation_id;
  ELSIF NEW.decision = 'revoked' THEN
    UPDATE app.operation SET state = 'cancelled' WHERE tenant_id = NEW.tenant_id AND id = NEW.operation_id;
  ELSIF (SELECT count(DISTINCT a.decided_by) FROM app.operation_approval a
         WHERE a.tenant_id = NEW.tenant_id AND a.operation_id = NEW.operation_id AND a.decision = 'approved')
        >= (SELECT o.approvals_required FROM app.operation o WHERE o.tenant_id = NEW.tenant_id AND o.id = NEW.operation_id) THEN
    UPDATE app.operation SET state = 'approved' WHERE tenant_id = NEW.tenant_id AND id = NEW.operation_id;
  END IF;
  RETURN NULL;
END
$$;
CREATE TRIGGER applies AFTER INSERT ON app.operation_approval FOR EACH ROW EXECUTE FUNCTION app.operation_approval_applies();

CREATE TABLE app.workflow_approval (
  tenant_id  uuid        NOT NULL,
  seq        bigint      GENERATED ALWAYS AS IDENTITY,
  run_id     uuid        NOT NULL,
  step       integer     NOT NULL,
  decision   text        NOT NULL CHECK (decision IN ('approved', 'rejected')),
  decided_by uuid        NOT NULL,
  reason     text        NOT NULL CHECK (length(btrim(reason)) BETWEEN 10 AND 1000),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, seq)
);
CREATE UNIQUE INDEX workflow_approval_once ON app.workflow_approval (tenant_id, run_id, step, decided_by);

CREATE FUNCTION app.workflow_approval_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
DECLARE
  w record;
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'approval: a decision is never edited or removed' USING ERRCODE = '55000';
  END IF;
  IF app.current_principal() IS NULL THEN
    RAISE EXCEPTION 'authorization denied: a step is approved by a person' USING ERRCODE = '42501';
  END IF;
  PERFORM app.require('action.approve');
  SELECT x.state, x.current_step, x.started_by, x.resume_at INTO w FROM app.workflow_run x
    WHERE x.tenant_id = NEW.tenant_id AND x.id = NEW.run_id FOR UPDATE;
  IF NOT FOUND OR w.state <> 'waiting_approval' OR w.current_step <> NEW.step OR w.resume_at <= now() THEN
    RAISE EXCEPTION 'approval: no such step awaiting a decision' USING ERRCODE = '55000';
  END IF;
  IF NEW.decision = 'approved' AND w.started_by = app.current_principal() THEN
    RAISE EXCEPTION 'authorization denied: the person who started it cannot approve' USING ERRCODE = '42501';
  END IF;
  NEW.decided_by := app.current_principal();
  NEW.created_at := now();
  RETURN NEW;
END
$$;
CREATE TRIGGER guard BEFORE INSERT OR UPDATE OR DELETE ON app.workflow_approval
  FOR EACH ROW EXECUTE FUNCTION app.workflow_approval_guard();

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['operation_approval', 'workflow_approval'] LOOP
    EXECUTE format('ALTER TABLE app.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE app.%I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON app.%I TO mr_app USING (tenant_id = app.current_tenant()) WITH CHECK (tenant_id = app.current_tenant())', t);
    EXECUTE format('REVOKE ALL ON app.%I FROM PUBLIC', t);
    EXECUTE format('GRANT SELECT, INSERT ON app.%I TO mr_app', t);
  END LOOP;
END $$;

COMMIT;
