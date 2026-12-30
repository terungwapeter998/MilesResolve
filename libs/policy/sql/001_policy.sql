-- migration: 001_policy
-- domain: policy
-- purpose: Phase 15. Whether an approved draft may be sent: fixed rules, a platform switch, a versioned workspace policy,
--   operator-configured destinations, and a record of every decision. Deny is the default.
-- compatibility: expand
-- recovery: forward-only: disable 'reply.send' in ai.action_type to stop every send
-- tenant-impact: high
-- security-review: Phase 15; independent review pending
-- dynamic-sql-reviewed: policies and revokes for three new tables, names fixed in the statement
-- Requires ai-runtime, knowledge and agent-runtime migrations. Applied as a superuser.

BEGIN;

INSERT INTO identity.permission (code, description, requires_mfa) VALUES
  ('action.read',    'See outbound actions, their decisions and results', false),
  ('action.request', 'Ask for an approved draft to be sent', false),
  ('action.approve', 'Approve, reject or revoke a send, and settle unknown outcomes', true),
  ('policy.manage',  'Change the rules for outbound actions', true);
INSERT INTO identity.role (name) VALUES ('action_approver');
INSERT INTO identity.role_permission (role, permission)
  SELECT 'tenant_admin', code FROM identity.permission WHERE code LIKE 'action.%' OR code = 'policy.manage';
INSERT INTO identity.role_permission (role, permission) VALUES
  ('action_approver', 'action.read'), ('action_approver', 'action.approve'), ('action_approver', 'ai.read'),
  ('support_agent', 'action.read'), ('support_agent', 'action.request');

-- ---- the platform's switch for each kind of action. Off until an operator turns it on. ----------------------------------------
CREATE TABLE ai.action_type (
  action     text        PRIMARY KEY CHECK (action IN ('reply.send')),
  state      text        NOT NULL CHECK (state IN ('ACTIVE', 'DISABLED')),
  reason     text        NOT NULL CHECK (length(btrim(reason)) >= 10),
  operator   uuid,
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO ai.action_type (action, state, reason) VALUES ('reply.send', 'DISABLED', 'off until an operator enables it');
CREATE TRIGGER operator_write BEFORE INSERT OR UPDATE ON ai.action_type FOR EACH ROW EXECUTE FUNCTION ai.operator_write();
CREATE TRIGGER record_change AFTER INSERT OR UPDATE ON ai.action_type FOR EACH ROW EXECUTE FUNCTION ai.record_change();
CREATE TRIGGER never_removed BEFORE DELETE ON ai.action_type FOR EACH ROW EXECUTE FUNCTION ai.never_changed();
GRANT SELECT ON ai.action_type TO mr_app, mr_platform;
GRANT INSERT, UPDATE ON ai.action_type TO mr_platform;

-- ---- where replies to one connection are sent. Operator-configured: a workspace cannot point the platform at an address. ------
CREATE TABLE app.delivery_endpoint (
  tenant_id     uuid        NOT NULL,
  connection_id uuid        NOT NULL,
  url           text        NOT NULL CHECK (url ~ '^https://[a-z0-9.-]+(:[0-9]{2,5})?(/[A-Za-z0-9._~/-]*)?$' AND length(url) <= 500),
  secret_ref    text        NOT NULL CHECK (secret_ref ~ '^[A-Za-z0-9/_.-]{1,200}$' AND secret_ref !~ '\.\.'),
  state         text        NOT NULL CHECK (state IN ('ACTIVE', 'DISABLED')),
  reason        text        NOT NULL CHECK (length(btrim(reason)) >= 10),
  operator      uuid        NOT NULL,
  updated_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, connection_id),
  FOREIGN KEY (tenant_id, connection_id) REFERENCES app.inbound_connection (tenant_id, id)
);
CREATE TRIGGER operator_write BEFORE INSERT OR UPDATE ON app.delivery_endpoint FOR EACH ROW EXECUTE FUNCTION ai.operator_write();
CREATE TRIGGER record_change AFTER INSERT OR UPDATE ON app.delivery_endpoint FOR EACH ROW EXECUTE FUNCTION ai.record_change();
CREATE TRIGGER never_removed BEFORE DELETE ON app.delivery_endpoint FOR EACH ROW EXECUTE FUNCTION ai.never_changed();

-- ---- a workspace's policy: versioned, never edited. The highest version applies; none means nothing is sent. -------------------
CREATE TABLE app.send_policy (
  tenant_id       uuid        NOT NULL REFERENCES platform.tenant (id),
  version         integer     NOT NULL,
  enabled         boolean     NOT NULL,
  allow_high_risk boolean     NOT NULL,
  max_per_day     integer     NOT NULL CHECK (max_per_day BETWEEN 0 AND 10000),
  reason          text        NOT NULL CHECK (length(btrim(reason)) >= 10),
  created_by      uuid        NOT NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, version)
);
CREATE FUNCTION app.send_policy_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'policy: a version is never edited or removed' USING ERRCODE = '55000';
  END IF;
  IF app.current_principal() IS NULL THEN
    RAISE EXCEPTION 'authorization denied: a policy is changed by a person' USING ERRCODE = '42501';
  END IF;
  PERFORM app.require('policy.manage');
  PERFORM pg_advisory_xact_lock(hashtextextended('send_policy:' || NEW.tenant_id::text, 0));
  NEW.version := 1 + coalesce((SELECT max(p.version) FROM app.send_policy p WHERE p.tenant_id = NEW.tenant_id), 0);
  NEW.created_by := app.current_principal();
  NEW.created_at := now();
  RETURN NEW;
END
$$;
CREATE TRIGGER guard BEFORE INSERT OR UPDATE OR DELETE ON app.send_policy FOR EACH ROW EXECUTE FUNCTION app.send_policy_guard();

-- ---- every decision, kept --------------------------------------------------------------------------------------------------------
CREATE TABLE app.policy_decision (
  tenant_id      uuid        NOT NULL REFERENCES platform.tenant (id),
  id             uuid        NOT NULL DEFAULT gen_random_uuid(),
  action_id      uuid        NOT NULL,
  stage          text        NOT NULL CHECK (stage IN ('request', 'execute')),
  effect         text        NOT NULL CHECK (effect IN ('DENY', 'REQUIRE_APPROVAL', 'PROCEED')),
  refusals       text[]      NOT NULL,
  policy_version integer,
  created_at     timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, id)
);
CREATE TRIGGER never_rewritten BEFORE UPDATE OR DELETE ON app.policy_decision FOR EACH ROW EXECUTE FUNCTION ai.never_changed();

-- ---- the decision. One place, used when a send is asked for and again immediately before it. ----------------------------------
CREATE FUNCTION app.send_refusals(p_tenant uuid, p_proposal uuid, p_action uuid) RETURNS text[] LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
DECLARE
  r      text[] := '{}';
  pr     record;
  policy app.send_policy;
BEGIN
  IF (SELECT a.state FROM ai.action_type a WHERE a.action = 'reply.send') IS DISTINCT FROM 'ACTIVE' THEN
    r := r || 'action_disabled'::text;
  END IF;
  SELECT * INTO policy FROM app.send_policy p WHERE p.tenant_id = p_tenant ORDER BY p.version DESC LIMIT 1;
  IF NOT coalesce(policy.enabled, false) THEN
    r := r || 'workspace_policy_off'::text;
  END IF;
  SELECT p.kind, p.state, p.risk, p.payload, p.task_id, p.receipt_id INTO pr
    FROM app.ai_proposal p WHERE p.tenant_id = p_tenant AND p.id = p_proposal;
  IF NOT FOUND OR pr.state <> 'approved' OR pr.kind NOT IN ('reply_draft', 'cited_reply', 'agent_reply') THEN
    RETURN r || 'draft_not_approved'::text;
  END IF;
  IF coalesce(btrim(pr.payload ->> 'reply'), '') = '' THEN
    r := r || 'content_gone'::text;
  END IF;
  IF pr.risk = 'high' AND NOT coalesce(policy.allow_high_risk, false) THEN
    r := r || 'high_risk'::text;
  END IF;
  IF EXISTS (SELECT 1 FROM app.agent_run_source s WHERE s.tenant_id = p_tenant AND s.task_id = pr.task_id
             AND NOT EXISTS (SELECT 1 FROM app.knowledge_version v WHERE v.tenant_id = p_tenant AND v.id = s.version_id
                             AND v.audience = 'customer' AND app.knowledge_is_current(v)))
     OR EXISTS (SELECT 1 FROM jsonb_array_elements(coalesce(pr.payload -> 'citations', '[]'::jsonb)) c
                WHERE NOT EXISTS (SELECT 1 FROM app.knowledge_version v WHERE v.tenant_id = p_tenant
                                  AND v.id = (c ->> 'versionId')::uuid AND v.audience = 'customer' AND app.knowledge_is_current(v))) THEN
    r := r || 'source_withdrawn'::text;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM app.inbound_receipt i JOIN app.delivery_endpoint e
                   ON e.tenant_id = i.tenant_id AND e.connection_id = i.connection_id
                 WHERE i.tenant_id = p_tenant AND i.id = pr.receipt_id AND e.state = 'ACTIVE') THEN
    r := r || 'no_destination'::text;
  END IF;
  -- With no policy there is no limit to be over: 'workspace_policy_off' already says why.
  IF policy.version IS NOT NULL AND (SELECT count(*) FROM app.action a WHERE a.tenant_id = p_tenant AND a.id IS DISTINCT FROM p_action
        AND a.state IN ('executing', 'succeeded', 'unknown') AND a.started_at > now() - interval '1 day')
       >= policy.max_per_day THEN
    r := r || 'daily_limit'::text;
  END IF;
  RETURN r;
END
$$;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['delivery_endpoint', 'send_policy', 'policy_decision'] LOOP
    EXECUTE format('ALTER TABLE app.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE app.%I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON app.%I TO mr_app USING (tenant_id = app.current_tenant()) WITH CHECK (tenant_id = app.current_tenant())', t);
    EXECUTE format('REVOKE ALL ON app.%I FROM PUBLIC', t);
  END LOOP;
END $$;
CREATE POLICY operator_manages ON app.delivery_endpoint TO mr_platform USING (true) WITH CHECK (true);
GRANT SELECT ON app.delivery_endpoint TO mr_app;
GRANT SELECT, INSERT, UPDATE ON app.delivery_endpoint TO mr_platform;
GRANT SELECT, INSERT ON app.send_policy, app.policy_decision TO mr_app;

COMMIT;
