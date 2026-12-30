-- migration: 001_approval
-- domain: approval
-- purpose: Phase 16. A second person approves one exact text to one exact destination under one policy version, for a day.
-- compatibility: expand
-- recovery: forward-only: disable 'reply.send' in ai.action_type to stop every send
-- tenant-impact: high
-- security-review: Phase 16; independent review pending
-- dynamic-sql-reviewed: none
-- Requires execution 001. Applied as a superuser.

BEGIN;

CREATE TABLE app.approval (
  tenant_id       uuid        NOT NULL,
  seq             bigint      GENERATED ALWAYS AS IDENTITY,
  action_id       uuid        NOT NULL,
  decision        text        NOT NULL CHECK (decision IN ('approved', 'rejected', 'revoked')),
  content_sha256  text        NOT NULL,
  endpoint_sha256 text        NOT NULL,
  policy_version  integer,
  decided_by      uuid        NOT NULL,
  reason          text        NOT NULL CHECK (length(btrim(reason)) BETWEEN 10 AND 1000),
  expires_at      timestamptz NOT NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, seq),
  FOREIGN KEY (tenant_id, action_id) REFERENCES app.action (tenant_id, id)
);
-- index-lock-ack: new table, nothing to block
CREATE INDEX approval_of_action ON app.approval (tenant_id, action_id, seq DESC);

CREATE FUNCTION app.approval_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
DECLARE
  a app.action;
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'approval: a decision is never edited or removed' USING ERRCODE = '55000';
  END IF;
  IF app.current_principal() IS NULL THEN
    RAISE EXCEPTION 'authorization denied: a send is approved by a person' USING ERRCODE = '42501';
  END IF;
  PERFORM app.require('action.approve');
  SELECT * INTO a FROM app.action x WHERE x.tenant_id = NEW.tenant_id AND x.id = NEW.action_id FOR UPDATE;
  IF NOT FOUND OR a.state <> (CASE WHEN NEW.decision = 'revoked' THEN 'approved' ELSE 'awaiting_approval' END) THEN
    RAISE EXCEPTION 'approval: no such send awaiting this decision' USING ERRCODE = '55000';
  END IF;
  IF NEW.decision = 'approved' THEN
    IF a.requested_by = app.current_principal() THEN
      RAISE EXCEPTION 'authorization denied: the person who asked cannot approve' USING ERRCODE = '42501';
    END IF;
    IF NEW.content_sha256 IS DISTINCT FROM a.content_sha256 THEN
      RAISE EXCEPTION 'approval: that is not the text that would be sent' USING ERRCODE = '55000';
    END IF;
  END IF;
  NEW.content_sha256 := a.content_sha256;
  NEW.endpoint_sha256 := a.endpoint_sha256;
  NEW.policy_version := (SELECT max(p.version) FROM app.send_policy p WHERE p.tenant_id = NEW.tenant_id);
  NEW.decided_by := app.current_principal();
  NEW.created_at := now();
  NEW.expires_at := now() + interval '24 hours';
  RETURN NEW;
END
$$;
CREATE TRIGGER guard BEFORE INSERT OR UPDATE OR DELETE ON app.approval FOR EACH ROW EXECUTE FUNCTION app.approval_guard();

CREATE FUNCTION app.approval_applies() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
BEGIN
  UPDATE app.action SET state = CASE NEW.decision WHEN 'approved' THEN 'approved' WHEN 'rejected' THEN 'rejected' ELSE 'cancelled' END
  WHERE tenant_id = NEW.tenant_id AND id = NEW.action_id;
  RETURN NULL;
END
$$;
CREATE TRIGGER applies AFTER INSERT ON app.approval FOR EACH ROW EXECUTE FUNCTION app.approval_applies();

ALTER TABLE app.approval ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.approval FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON app.approval TO mr_app USING (tenant_id = app.current_tenant()) WITH CHECK (tenant_id = app.current_tenant());
REVOKE ALL ON app.approval FROM PUBLIC;
GRANT SELECT, INSERT ON app.approval TO mr_app;

COMMIT;
