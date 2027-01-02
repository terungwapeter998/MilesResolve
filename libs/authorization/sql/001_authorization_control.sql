-- migration: 001_authorization_control
-- domain: authorization
-- purpose: Phase 16. An operation registry with risk floors, tighten-only workspace rules, recorded authorization decisions,
--   independent approval requests, single-use operation-bound grants, and an opt-in gate before an external action is sent.
-- compatibility: expand
-- recovery: forward-only: insert a newer rule with enforce = false to open the gate again; revoke the authorization.* role
--   permissions to switch the capability off. No existing rule or approval is loosened by this migration.
-- tenant-impact: high
-- index-lock-ack: every index is on a table this migration creates, which is empty
-- security-review: Phase 16; independent review pending
-- dynamic-sql-reviewed: policies and revokes for new tables, names fixed in the statement
-- Requires policy 003, execution 002, approval 002, identity 006, customer 001. Applied as a superuser.

BEGIN;

INSERT INTO identity.permission (code, description, requires_mfa) VALUES
  ('authorization.read',       'See authorization decisions, approval requests and grants of others', false),
  ('authorization.request',    'Ask whether an operation is authorized, and use the grant', false),
  ('authorization.approve',    'Approve or reject a request made by someone else', true),
  ('authorization.administer', 'Set stricter authorization rules and revoke grants', true);
INSERT INTO identity.role (name) VALUES ('authorization_approver'), ('authorization_admin');
INSERT INTO identity.role_permission (role, permission)
  SELECT 'tenant_admin', code FROM identity.permission WHERE code LIKE 'authorization.%';
INSERT INTO identity.role_permission (role, permission) VALUES
  ('authorization_approver', 'authorization.read'), ('authorization_approver', 'authorization.approve'),
  ('authorization_admin', 'authorization.read'), ('authorization_admin', 'authorization.administer'),
  ('support_agent', 'authorization.request');

-- ---- the registry: what can be asked about, and the lowest risk it may ever have. Changed only by a reviewed migration. ------
-- Risk levels: 0 informational, 1 low, 2 moderate, 3 high, 4 critical.
CREATE TABLE ai.authz_operation (
  operation       text     PRIMARY KEY CHECK (operation ~ '^[a-z_]+[.][a-z_]+$'),
  resource_type   text     NOT NULL CHECK (resource_type IN ('action', 'customer', 'membership', 'policy', 'configuration')),
  permission      text     NOT NULL REFERENCES identity.permission (code),
  risk_floor      smallint NOT NULL CHECK (risk_floor BETWEEN 0 AND 4),
  privileged      boolean  NOT NULL,
  machine_allowed boolean  NOT NULL,
  description     text     NOT NULL
);
INSERT INTO ai.authz_operation VALUES
  ('action.execute',  'action',        'action.request',          3, false, false, 'Send an external action such as a refund request'),
  ('customer.read',   'customer',      'customer.read',           1, false, true,  'Read a customer record'),
  ('customer.export', 'customer',      'customer.read_sensitive', 3, false, false, 'Export a customer''s data'),
  ('customer.merge',  'customer',      'customer.merge',          3, false, false, 'Merge two customer records'),
  ('customer.erase',  'customer',      'customer.erase',          4, true,  false, 'Erase a customer''s data'),
  ('role.assign',     'membership',    'role.assign',             3, true,  false, 'Give a member a role'),
  ('role.revoke',     'membership',    'role.revoke',             2, true,  false, 'Take a role from a member'),
  ('policy.publish',  'policy',        'decision_policy.publish', 3, true,  false, 'Publish a decision policy'),
  ('ai.configure',    'configuration', 'ai.administer',           3, true,  false, 'Change what models may do');
CREATE TRIGGER never_changed BEFORE UPDATE OR DELETE ON ai.authz_operation FOR EACH ROW EXECUTE FUNCTION ai.never_changed();
REVOKE ALL ON ai.authz_operation FROM PUBLIC;
GRANT SELECT ON ai.authz_operation TO mr_app, mr_platform;

-- ---- workspace rules: versioned, never edited, and only ever stricter than the registry --------------------------------------
CREATE TABLE app.authz_rule (
  tenant_id              uuid        NOT NULL REFERENCES platform.tenant (id),
  operation              text        NOT NULL REFERENCES ai.authz_operation (operation),
  version                integer     NOT NULL,
  enabled                boolean     NOT NULL,
  min_risk               smallint    NOT NULL DEFAULT 0 CHECK (min_risk BETWEEN 0 AND 4),
  min_approvals          integer     NOT NULL DEFAULT 0 CHECK (min_approvals BETWEEN 0 AND 5),
  require_mfa            boolean     NOT NULL DEFAULT false,
  high_amount_minor      bigint      CHECK (high_amount_minor > 0),
  critical_amount_minor  bigint      CHECK (critical_amount_minor > 0),
  business_decision_type text        CHECK (business_decision_type ~ '^[a-z][a-z0-9_.-]{2,79}$'),
  enforce                boolean     NOT NULL DEFAULT false,
  reason                 text        NOT NULL CHECK (length(btrim(reason)) BETWEEN 20 AND 1000),
  created_by             uuid        NOT NULL,
  created_at             timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, operation, version),
  CHECK (NOT enforce OR operation = 'action.execute') -- the only operation with an enforcement point today
);

CREATE FUNCTION app.authz_rule_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'authorization rule: a version is never edited or removed' USING ERRCODE = '55000';
  END IF;
  IF app.current_principal() IS NULL THEN
    RAISE EXCEPTION 'authorization denied: a rule is changed by a person' USING ERRCODE = '42501';
  END IF;
  PERFORM app.require('authorization.administer');
  PERFORM pg_advisory_xact_lock(hashtextextended('authz_rule:' || NEW.tenant_id::text || ':' || NEW.operation, 0));
  NEW.version := 1 + coalesce((SELECT max(r.version) FROM app.authz_rule r
                               WHERE r.tenant_id = NEW.tenant_id AND r.operation = NEW.operation), 0);
  NEW.created_by := app.current_principal();
  NEW.created_at := now();
  RETURN NEW;
END
$$;
CREATE TRIGGER guard BEFORE INSERT OR UPDATE OR DELETE ON app.authz_rule FOR EACH ROW EXECUTE FUNCTION app.authz_rule_guard();

-- ---- decisions --------------------------------------------------------------------------------------------------------------
-- No parameter values are kept: only the fingerprint of what was asked, and the facts the risk level came from.
CREATE TABLE app.authz_decision (
  tenant_id            uuid        NOT NULL REFERENCES platform.tenant (id),
  id                   uuid        NOT NULL DEFAULT gen_random_uuid(),
  idempotency_key      text        NOT NULL CHECK (idempotency_key ~ '^[A-Za-z0-9_.:-]{8,200}$'),
  principal_id         uuid        NOT NULL,
  principal_kind       text        NOT NULL,
  on_behalf_of         uuid[]      NOT NULL DEFAULT '{}',
  operation            text        NOT NULL REFERENCES ai.authz_operation (operation),
  resource_type        text        NOT NULL,
  resource_id          text        NOT NULL CHECK (resource_id ~ '^[A-Za-z0-9._:/#-]{1,100}$'),
  fingerprint          text        NOT NULL CHECK (fingerprint ~ '^[0-9a-f]{64}$'),
  business_decision_id uuid,
  outcome              text        NOT NULL CHECK (outcome IN ('PERMIT', 'CONDITIONALLY_PERMITTED', 'DENY',
                         'REQUIRES_STEP_UP_AUTHENTICATION', 'REQUIRES_HUMAN_APPROVAL', 'REQUIRES_ADDITIONAL_EVIDENCE',
                         'REQUIRES_SECOND_APPROVER', 'REQUIRES_SEPARATION_OF_DUTIES', 'INDETERMINATE', 'POLICY_CONFLICT',
                         'AUTHORIZATION_SERVICE_UNAVAILABLE', 'EXPIRED_AUTHORIZATION', 'INVALID_CONTEXT')),
  reasons              text[]      NOT NULL,
  risk_level           smallint    NOT NULL CHECK (risk_level BETWEEN 0 AND 4),
  risk_factors         text[]      NOT NULL,
  required_approvals   integer     NOT NULL CHECK (required_approvals BETWEEN 0 AND 5),
  require_mfa          boolean     NOT NULL,
  mfa                  boolean     NOT NULL,
  rule_version         integer,
  engine_version       text        NOT NULL,
  correlation_id       uuid        NOT NULL,
  evaluated_at         timestamptz NOT NULL,
  expires_at           timestamptz NOT NULL,
  PRIMARY KEY (tenant_id, id),
  UNIQUE (tenant_id, principal_id, idempotency_key)
);
CREATE INDEX authz_decision_recent ON app.authz_decision (tenant_id, evaluated_at DESC);
CREATE INDEX authz_decision_rate ON app.authz_decision (tenant_id, principal_id, evaluated_at DESC);

CREATE TABLE app.authz_request (
  tenant_id     uuid        NOT NULL,
  id            uuid        NOT NULL DEFAULT gen_random_uuid(),
  decision_id   uuid        NOT NULL,
  requester     uuid        NOT NULL,
  fingerprint   text        NOT NULL,
  required      integer     NOT NULL CHECK (required BETWEEN 1 AND 5),
  state         text        NOT NULL DEFAULT 'pending' CHECK (state IN
                  ('pending', 'approved', 'rejected', 'cancelled', 'expired', 'revoked', 'consumed')),
  claimed_by    uuid,
  claimed_until timestamptz,
  reason        text        NOT NULL CHECK (length(btrim(reason)) BETWEEN 10 AND 1000),
  expires_at    timestamptz NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, id),
  FOREIGN KEY (tenant_id, decision_id) REFERENCES app.authz_decision (tenant_id, id)
);
CREATE UNIQUE INDEX authz_request_one_open ON app.authz_request (tenant_id, decision_id) WHERE state IN ('pending', 'approved');

CREATE TABLE app.authz_vote (
  tenant_id   uuid        NOT NULL,
  seq         bigint      GENERATED ALWAYS AS IDENTITY,
  request_id  uuid        NOT NULL,
  decision    text        NOT NULL CHECK (decision IN ('approved', 'rejected', 'revoked')),
  decided_by  uuid        NOT NULL,
  mfa         boolean     NOT NULL,
  fingerprint text        NOT NULL,
  reason      text        NOT NULL CHECK (length(btrim(reason)) BETWEEN 10 AND 1000),
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, seq),
  FOREIGN KEY (tenant_id, request_id) REFERENCES app.authz_request (tenant_id, id)
);
CREATE UNIQUE INDEX authz_vote_once ON app.authz_vote (tenant_id, request_id, decided_by) WHERE decision = 'approved';

-- A grant is a row, not a token: nothing to forge, and revocation is seen the moment it commits.
CREATE TABLE app.authz_grant (
  tenant_id      uuid        NOT NULL,
  id             uuid        NOT NULL DEFAULT gen_random_uuid(),
  decision_id    uuid        NOT NULL,
  principal_id   uuid        NOT NULL,
  operation      text        NOT NULL,
  resource_type  text        NOT NULL,
  resource_id    text        NOT NULL,
  fingerprint    text        NOT NULL,
  audience       text        NOT NULL CHECK (audience ~ '^[a-z]+[.][a-z_]+$'),
  issued_at      timestamptz NOT NULL DEFAULT now(),
  expires_at     timestamptz NOT NULL,
  consumed_at    timestamptz,
  consumed_for   text,
  revoked_at     timestamptz,
  revoked_reason text        CHECK (length(revoked_reason) <= 1000),
  PRIMARY KEY (tenant_id, id),
  FOREIGN KEY (tenant_id, decision_id) REFERENCES app.authz_decision (tenant_id, id)
);
CREATE INDEX authz_grant_resource ON app.authz_grant (tenant_id, resource_type, resource_id);

-- ---- what must hold, computed by the database -------------------------------------------------------------------------------
CREATE FUNCTION app.authz_current_rule(p_tenant uuid, p_operation text) RETURNS app.authz_rule LANGUAGE sql STABLE
SET search_path = pg_catalog
AS $$
  SELECT r FROM app.authz_rule r WHERE r.tenant_id = p_tenant AND r.operation = p_operation ORDER BY r.version DESC LIMIT 1
$$;

CREATE FUNCTION app.authz_minimum(p_tenant uuid, p_operation text, p_amount bigint,
  OUT level smallint, OUT approvals integer, OUT mfa boolean) LANGUAGE plpgsql STABLE SET search_path = pg_catalog
AS $$
DECLARE
  o    ai.authz_operation;
  rule app.authz_rule;
BEGIN
  SELECT * INTO o FROM ai.authz_operation x WHERE x.operation = p_operation;
  rule := app.authz_current_rule(p_tenant, p_operation);
  level := greatest(o.risk_floor, coalesce(rule.min_risk, 0),
    CASE WHEN p_amount >= rule.critical_amount_minor THEN 4 WHEN p_amount >= rule.high_amount_minor THEN 3 ELSE 0 END);
  approvals := greatest(coalesce(rule.min_approvals, 0), CASE WHEN level >= 4 THEN 2 WHEN level = 3 THEN 1 ELSE 0 END);
  mfa := coalesce(rule.require_mfa, false) OR level >= 3;
END
$$;

-- Whether a principal holds a permission here now, through a role or through a live delegation. Used where the caller is not
-- that principal (the worker). Operator grants are deliberately not counted: they are for the operator's own requests.
CREATE FUNCTION app.authz_holds(p_principal uuid, p_permission text) RETURNS boolean LANGUAGE sql STABLE
SET search_path = pg_catalog
AS $$
  SELECT EXISTS (
    SELECT 1 FROM app.membership m
    JOIN identity.principal p ON p.id = m.principal_id AND p.state = 'active'
    WHERE m.principal_id = p_principal AND m.tenant_id = app.current_tenant() AND m.status = 'active'
      AND (EXISTS (SELECT 1 FROM app.role_assignment ra JOIN identity.role_permission rp ON rp.role = ra.role
                   WHERE ra.membership_id = m.id AND ra.state = 'active' AND rp.permission = p_permission)
        OR EXISTS (SELECT 1 FROM app.delegation d
                   JOIN app.membership im ON im.tenant_id = d.tenant_id AND im.id = d.initiator_membership AND im.status = 'active'
                   JOIN identity.principal ip ON ip.id = im.principal_id AND ip.state = 'active'
                   JOIN app.role_assignment ra ON ra.membership_id = im.id AND ra.state = 'active'
                   JOIN identity.role_permission rp ON rp.role = ra.role AND rp.permission = p_permission
                   WHERE p.kind = 'service' AND d.tenant_id = m.tenant_id AND d.agent_membership = m.id AND d.revoked_at IS NULL
                     AND now() < d.expires_at AND p_permission = ANY (d.permissions))))
$$;

CREATE FUNCTION app.authz_resource_exists(p_tenant uuid, p_type text, p_id text) RETURNS boolean LANGUAGE plpgsql STABLE
SET search_path = pg_catalog
AS $$
BEGIN
  IF p_type = 'configuration' THEN
    RETURN p_id = p_tenant::text;
  ELSIF p_type = 'policy' THEN
    RETURN EXISTS (SELECT 1 FROM app.decision_policy_version v WHERE v.tenant_id = p_tenant AND v.policy_key = p_id);
  ELSIF p_id !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    RETURN false;
  ELSIF p_type = 'action' THEN
    RETURN EXISTS (SELECT 1 FROM app.operation o WHERE o.tenant_id = p_tenant AND o.id = p_id::uuid);
  ELSIF p_type = 'customer' THEN
    RETURN EXISTS (SELECT 1 FROM app.customer_entity c WHERE c.tenant_id = p_tenant AND c.id = p_id::uuid);
  ELSIF p_type = 'membership' THEN
    RETURN EXISTS (SELECT 1 FROM app.membership m WHERE m.tenant_id = p_tenant AND m.id = p_id::uuid);
  END IF;
  RETURN false;
END
$$;

-- The business decision is read here, never taken from the caller's word. NULL means it supports the operation.
CREATE FUNCTION app.authz_business_problem(p_tenant uuid, p_type text, p_id uuid, p_resource_type text, p_resource_id text)
RETURNS text LANGUAGE plpgsql STABLE SET search_path = pg_catalog
AS $$
DECLARE
  d     app.decision_record;
  names text[] := ARRAY[p_resource_id];
  p     jsonb;
BEGIN
  SELECT * INTO d FROM app.decision_record x WHERE x.tenant_id = p_tenant AND x.id = p_id;
  IF NOT FOUND THEN
    RETURN 'business_decision_missing';
  END IF;
  IF p_resource_type = 'action' THEN
    SELECT names || array_remove(ARRAY[o.payload ->> 'orderReference', o.payload ->> 'accountReference'], NULL) INTO names
      FROM app.operation o WHERE o.tenant_id = p_tenant AND o.id::text = p_resource_id;
  END IF;
  IF d.decision_type <> p_type OR NOT coalesce(d.subject_id = ANY (names), false) THEN
    RETURN 'business_decision_unrelated';
  END IF;
  IF d.evaluated_at < now() - interval '24 hours' THEN
    RETURN 'business_decision_expired';
  END IF;
  IF d.outcome = 'POLICY_CONFLICT' THEN
    RETURN 'business_decision_conflict';
  ELSIF d.outcome = 'REJECTED_BY_POLICY' THEN
    RETURN 'business_decision_rejected';
  ELSIF d.outcome NOT IN ('APPROVED_BY_POLICY', 'CONDITIONALLY_ELIGIBLE') THEN
    RETURN 'business_decision_unsettled';
  END IF;
  FOR p IN SELECT * FROM jsonb_array_elements(d.policies) LOOP
    IF EXISTS (SELECT 1 FROM app.decision_policy_version v WHERE p ->> 'owner' <> 'platform' AND v.tenant_id = p_tenant
          AND v.policy_key = p ->> 'key' AND v.version = (p ->> 'version')::integer AND v.state IN ('suspended', 'retired'))
       OR EXISTS (SELECT 1 FROM ai.platform_policy_version v WHERE p ->> 'owner' = 'platform' AND v.policy_key = p ->> 'key'
          AND v.version = (p ->> 'version')::integer AND v.state IN ('suspended', 'retired')) THEN
      RETURN 'business_decision_withdrawn';
    END IF;
  END LOOP;
  RETURN NULL;
END
$$;

-- Different people, never the requester or whoever the requester acts for, who still hold the right to approve.
CREATE FUNCTION app.authz_approvals(d app.authz_decision) RETURNS integer LANGUAGE plpgsql STABLE SET search_path = pg_catalog
AS $$
DECLARE
  n integer;
BEGIN
  IF d.resource_type = 'action' THEN
    -- An action's own approvals are the approval: nobody is asked twice for the same thing.
    SELECT count(DISTINCT a.decided_by)::integer INTO n FROM app.operation_approval a
    WHERE a.tenant_id = d.tenant_id AND a.operation_id::text = d.resource_id AND a.decision = 'approved'
      AND a.payload_sha256 = d.fingerprint AND a.decided_by <> d.principal_id AND a.decided_by <> ALL (d.on_behalf_of)
      AND app.authz_holds(a.decided_by, 'action.approve');
  ELSE
    SELECT count(DISTINCT v.decided_by)::integer INTO n FROM app.authz_request r
    JOIN app.authz_vote v ON v.tenant_id = r.tenant_id AND v.request_id = r.id AND v.decision = 'approved'
    WHERE r.tenant_id = d.tenant_id AND r.decision_id = d.id AND r.state IN ('approved', 'consumed') AND r.expires_at > now()
      AND v.fingerprint = d.fingerprint AND app.authz_holds(v.decided_by, 'authorization.approve');
  END IF;
  RETURN n;
END
$$;

-- Why a decision cannot be used now. Asked when a grant is made and again when it is used, so nothing is cached.
CREATE FUNCTION app.authz_blockers(p_tenant uuid, p_decision uuid) RETURNS text[] LANGUAGE plpgsql STABLE
SET search_path = pg_catalog
AS $$
DECLARE
  d       app.authz_decision;
  o       ai.authz_operation;
  rule    app.authz_rule;
  m       record;
  r       text[] := '{}';
  problem text;
BEGIN
  SELECT * INTO d FROM app.authz_decision x WHERE x.tenant_id = p_tenant AND x.id = p_decision;
  IF NOT FOUND THEN
    RETURN ARRAY['no_decision'];
  END IF;
  SELECT * INTO o FROM ai.authz_operation x WHERE x.operation = d.operation;
  rule := app.authz_current_rule(p_tenant, d.operation);
  IF d.outcome NOT IN ('PERMIT', 'CONDITIONALLY_PERMITTED', 'REQUIRES_HUMAN_APPROVAL', 'REQUIRES_SECOND_APPROVER') THEN
    r := r || 'decision_refused'::text;
  END IF;
  IF NOT app.authz_holds(d.principal_id, o.permission) THEN
    r := r || 'not_permitted'::text;
  END IF;
  IF d.rule_version IS DISTINCT FROM rule.version THEN
    r := r || 'rule_changed'::text;
  END IF;
  IF rule.version IS NOT NULL AND NOT rule.enabled THEN
    r := r || 'disabled_by_rule'::text;
  END IF;
  IF d.principal_kind <> 'human' AND (NOT o.machine_allowed OR d.risk_level >= 3) THEN
    r := r || 'machine_not_allowed'::text;
  END IF;
  IF d.require_mfa AND NOT d.mfa THEN
    r := r || 'step_up_missing'::text;
  END IF;
  IF app.authz_approvals(d) < d.required_approvals THEN
    r := r || 'approvals_missing'::text;
  END IF;
  IF NOT app.authz_resource_exists(p_tenant, d.resource_type, d.resource_id) THEN
    r := r || 'resource_missing'::text;
  END IF;
  IF d.resource_type = 'action' THEN
    SELECT x.payload_sha256, x.requested_by, x.state INTO m FROM app.operation x
      WHERE x.tenant_id = p_tenant AND x.id::text = d.resource_id;
    IF m.payload_sha256 IS DISTINCT FROM d.fingerprint OR m.state NOT IN ('awaiting_approval', 'approved') THEN
      r := r || 'resource_changed'::text;
    END IF;
    IF m.requested_by IS DISTINCT FROM d.principal_id THEN
      r := r || 'not_the_requester'::text;
    END IF;
  END IF;
  IF rule.business_decision_type IS NOT NULL THEN
    problem := app.authz_business_problem(p_tenant, rule.business_decision_type, d.business_decision_id, d.resource_type, d.resource_id);
    IF problem IS NOT NULL THEN
      r := r || problem;
    END IF;
  END IF;
  RETURN r;
END
$$;

-- ---- guards -----------------------------------------------------------------------------------------------------------------
CREATE FUNCTION app.authz_decision_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
DECLARE
  who    uuid := app.current_principal();
  o      ai.authz_operation;
  m      record;
  amount bigint;
  lowest record;
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'authorization decision: a record is never rewritten or removed' USING ERRCODE = '55000';
  END IF;
  IF who IS NULL THEN
    RAISE EXCEPTION 'authorization denied: a decision is asked for by a signed-in principal' USING ERRCODE = '42501';
  END IF;
  PERFORM app.require('authorization.request');
  IF (SELECT count(*) FROM app.authz_decision x WHERE x.tenant_id = NEW.tenant_id AND x.principal_id = who
        AND x.evaluated_at > now() - interval '1 minute') >= 120 THEN
    RAISE EXCEPTION 'authorization: too many requests; wait a minute' USING ERRCODE = '54000';
  END IF;
  SELECT * INTO o FROM ai.authz_operation x WHERE x.operation = NEW.operation;
  IF NOT FOUND OR o.resource_type <> NEW.resource_type THEN
    RAISE EXCEPTION 'authorization: no such operation on that resource' USING ERRCODE = '23514';
  END IF;
  NEW.principal_id := who;
  SELECT p.kind INTO NEW.principal_kind FROM identity.principal p WHERE p.id = who;
  NEW.on_behalf_of := coalesce((SELECT array_agg(DISTINCT im.principal_id) FROM app.delegation d
    JOIN app.membership im ON im.tenant_id = d.tenant_id AND im.id = d.initiator_membership
    WHERE d.tenant_id = NEW.tenant_id AND d.agent_membership = app.current_member() AND d.revoked_at IS NULL
      AND now() < d.expires_at), '{}');
  IF NEW.resource_type = 'action' THEN
    SELECT x.payload_sha256, (x.payload ->> 'amountMinor')::bigint AS amount INTO m FROM app.operation x
      WHERE x.tenant_id = NEW.tenant_id AND x.id::text = NEW.resource_id;
    IF FOUND THEN
      NEW.fingerprint := m.payload_sha256; -- bound to what would actually be sent
      amount := m.amount;
    END IF;
  END IF;
  SELECT * INTO lowest FROM app.authz_minimum(NEW.tenant_id, NEW.operation, amount);
  NEW.risk_level := greatest(NEW.risk_level, lowest.level);
  NEW.required_approvals := greatest(NEW.required_approvals, lowest.approvals);
  NEW.require_mfa := NEW.require_mfa OR lowest.mfa;
  NEW.mfa := app.current_mfa();
  NEW.rule_version := (app.authz_current_rule(NEW.tenant_id, NEW.operation)).version;
  NEW.evaluated_at := date_trunc('milliseconds', now());
  NEW.expires_at := NEW.evaluated_at + interval '15 minutes';
  IF NEW.outcome IN ('PERMIT', 'CONDITIONALLY_PERMITTED') AND (app.decide(o.permission) <> 'ALLOW'
       OR (NEW.require_mfa AND NOT NEW.mfa) OR NOT app.authz_resource_exists(NEW.tenant_id, NEW.resource_type, NEW.resource_id)) THEN
    RAISE EXCEPTION 'authorization: that permit does not hold' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER guard BEFORE INSERT OR UPDATE OR DELETE ON app.authz_decision
  FOR EACH ROW EXECUTE FUNCTION app.authz_decision_guard();

CREATE FUNCTION app.authz_request_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
DECLARE
  who uuid := app.current_principal();
  d   app.authz_decision;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'approval request: never removed' USING ERRCODE = '55000';
  END IF;
  IF TG_OP = 'INSERT' THEN
    PERFORM app.require('authorization.request');
    SELECT * INTO d FROM app.authz_decision x WHERE x.tenant_id = NEW.tenant_id AND x.id = NEW.decision_id;
    IF NOT FOUND OR d.principal_id IS DISTINCT FROM who THEN
      RAISE EXCEPTION 'authorization denied: approval is asked for your own decision' USING ERRCODE = '42501';
    END IF;
    IF d.resource_type = 'action' THEN
      RAISE EXCEPTION 'approval request: an action is approved on the Actions screen' USING ERRCODE = '55000';
    END IF;
    IF d.outcome NOT IN ('REQUIRES_HUMAN_APPROVAL', 'REQUIRES_SECOND_APPROVER') OR d.expires_at <= now() THEN
      RAISE EXCEPTION 'approval request: that decision does not await approval' USING ERRCODE = '55000';
    END IF;
    NEW.requester := who;
    NEW.fingerprint := d.fingerprint;
    NEW.required := d.required_approvals;
    NEW.state := 'pending';
    NEW.claimed_by := NULL;
    NEW.claimed_until := NULL;
    NEW.created_at := now();
    NEW.expires_at := least(coalesce(NEW.expires_at, now() + interval '1 hour'), now() + interval '24 hours');
    RETURN NEW;
  END IF;

  IF (NEW.id, NEW.decision_id, NEW.requester, NEW.fingerprint, NEW.required, NEW.reason, NEW.expires_at, NEW.created_at)
     IS DISTINCT FROM (OLD.id, OLD.decision_id, OLD.requester, OLD.fingerprint, OLD.required, OLD.reason, OLD.expires_at, OLD.created_at) THEN
    RAISE EXCEPTION 'approval request: what was asked for is not rewritten' USING ERRCODE = '55000';
  END IF;
  IF NEW.state = OLD.state THEN
    -- a claim: it keeps two approvers from working on the same request at once
    PERFORM app.require('authorization.approve');
    IF OLD.state <> 'pending' OR who = OLD.requester OR (OLD.claimed_by <> who AND OLD.claimed_until > now()) THEN
      RAISE EXCEPTION 'approval request: it cannot be claimed' USING ERRCODE = '55000';
    END IF;
    NEW.claimed_by := who;
    NEW.claimed_until := now() + interval '15 minutes';
    RETURN NEW;
  END IF;
  IF OLD.state = 'pending' AND NEW.state IN ('approved', 'rejected') AND pg_trigger_depth() > 1 THEN
    RETURN NEW; -- only votes decide
  ELSIF OLD.state = 'approved' AND NEW.state = 'consumed' AND pg_trigger_depth() > 1 THEN
    RETURN NEW; -- only a grant uses an approval
  ELSIF OLD.state IN ('pending', 'approved') AND NEW.state = 'revoked' AND pg_trigger_depth() > 1 THEN
    RETURN NEW;
  ELSIF OLD.state = 'pending' AND NEW.state = 'cancelled' AND who = OLD.requester THEN
    RETURN NEW;
  ELSIF OLD.state = 'pending' AND NEW.state = 'expired' AND OLD.expires_at <= now() THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'approval request: % cannot become %', OLD.state, NEW.state USING ERRCODE = '55000';
END
$$;
CREATE TRIGGER guard BEFORE INSERT OR UPDATE OR DELETE ON app.authz_request
  FOR EACH ROW EXECUTE FUNCTION app.authz_request_guard();

CREATE FUNCTION app.authz_vote_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
DECLARE
  who uuid := app.current_principal();
  r   app.authz_request;
  d   app.authz_decision;
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'approval: a decision is never edited or removed' USING ERRCODE = '55000';
  END IF;
  IF who IS NULL OR (SELECT p.kind FROM identity.principal p WHERE p.id = who) IS DISTINCT FROM 'human' THEN
    RAISE EXCEPTION 'authorization denied: only a person approves' USING ERRCODE = '42501';
  END IF;
  PERFORM app.require('authorization.approve'); -- the permission needs a second factor
  SELECT * INTO r FROM app.authz_request x WHERE x.tenant_id = NEW.tenant_id AND x.id = NEW.request_id FOR UPDATE;
  IF NOT FOUND OR NOT (r.state = 'pending' OR (NEW.decision = 'revoked' AND r.state = 'approved')) THEN
    RAISE EXCEPTION 'approval: no such request awaiting this decision' USING ERRCODE = '55000';
  END IF;
  IF NEW.decision = 'approved' THEN
    SELECT * INTO d FROM app.authz_decision x WHERE x.tenant_id = r.tenant_id AND x.id = r.decision_id;
    IF who = r.requester OR who = ANY (d.on_behalf_of) THEN
      RAISE EXCEPTION 'authorization denied: the person who asked cannot approve' USING ERRCODE = '42501';
    END IF;
    IF r.expires_at <= now() THEN
      RAISE EXCEPTION 'approval: the time to approve has passed' USING ERRCODE = '55000';
    END IF;
    IF r.claimed_by <> who AND r.claimed_until > now() THEN
      RAISE EXCEPTION 'approval: someone else is looking at it' USING ERRCODE = '55000';
    END IF;
  END IF;
  NEW.decided_by := who;
  NEW.mfa := app.current_mfa();
  NEW.fingerprint := r.fingerprint;
  NEW.created_at := now();
  RETURN NEW;
END
$$;
CREATE TRIGGER guard BEFORE INSERT OR UPDATE OR DELETE ON app.authz_vote FOR EACH ROW EXECUTE FUNCTION app.authz_vote_guard();

CREATE FUNCTION app.authz_vote_applies() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
BEGIN
  IF NEW.decision = 'rejected' THEN
    UPDATE app.authz_request SET state = 'rejected' WHERE tenant_id = NEW.tenant_id AND id = NEW.request_id;
  ELSIF NEW.decision = 'revoked' THEN
    UPDATE app.authz_request SET state = 'revoked' WHERE tenant_id = NEW.tenant_id AND id = NEW.request_id;
  ELSE
    UPDATE app.authz_request r SET state = 'approved' WHERE r.tenant_id = NEW.tenant_id AND r.id = NEW.request_id
      AND (SELECT count(DISTINCT v.decided_by) FROM app.authz_vote v WHERE v.tenant_id = NEW.tenant_id
           AND v.request_id = NEW.request_id AND v.decision = 'approved') >= r.required;
  END IF;
  RETURN NULL;
END
$$;
CREATE TRIGGER applies AFTER INSERT ON app.authz_vote FOR EACH ROW EXECUTE FUNCTION app.authz_vote_applies();

CREATE FUNCTION app.authz_grant_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
DECLARE
  who      uuid := app.current_principal();
  d        app.authz_decision;
  o        ai.authz_operation;
  blockers text[];
  used     uuid;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'grant: never removed' USING ERRCODE = '55000';
  END IF;
  IF TG_OP = 'INSERT' THEN
    PERFORM app.require('authorization.request');
    PERFORM pg_advisory_xact_lock(hashtextextended('authz_grant:' || NEW.decision_id::text, 0));
    SELECT * INTO d FROM app.authz_decision x WHERE x.tenant_id = NEW.tenant_id AND x.id = NEW.decision_id;
    IF NOT FOUND OR d.principal_id IS DISTINCT FROM who THEN
      RAISE EXCEPTION 'authorization denied: a grant is for your own decision' USING ERRCODE = '42501';
    END IF;
    SELECT * INTO o FROM ai.authz_operation x WHERE x.operation = d.operation;
    PERFORM app.require(o.permission); -- holds the authority lock, so a revocation waits or stops this
    IF d.require_mfa AND NOT app.current_mfa() THEN
      RAISE EXCEPTION 'step-up required: %', d.operation USING ERRCODE = '42501';
    END IF;
    IF d.expires_at <= now() AND NOT EXISTS (SELECT 1 FROM app.authz_request r WHERE r.tenant_id = d.tenant_id
         AND r.decision_id = d.id AND r.state = 'approved' AND r.expires_at > now()) THEN
      RAISE EXCEPTION 'grant: the decision has expired; ask again' USING ERRCODE = '55000';
    END IF;
    blockers := app.authz_blockers(d.tenant_id, d.id);
    IF cardinality(blockers) > 0 THEN
      RAISE EXCEPTION 'grant refused: %', array_to_string(blockers, ', ') USING ERRCODE = '55000';
    END IF;
    IF EXISTS (SELECT 1 FROM app.authz_grant g WHERE g.tenant_id = d.tenant_id AND g.decision_id = d.id
         AND g.revoked_at IS NULL AND (g.consumed_at IS NOT NULL OR g.expires_at > now())) THEN
      RAISE EXCEPTION 'grant: this decision already has one' USING ERRCODE = '55000';
    END IF;
    IF d.required_approvals > 0 AND d.resource_type <> 'action' THEN
      UPDATE app.authz_request SET state = 'consumed' WHERE tenant_id = d.tenant_id AND decision_id = d.id
        AND state = 'approved' RETURNING id INTO used;
      IF used IS NULL THEN
        RAISE EXCEPTION 'grant: that approval has been used; ask again' USING ERRCODE = '55000';
      END IF;
    END IF;
    NEW.principal_id := d.principal_id;
    NEW.operation := d.operation;
    NEW.resource_type := d.resource_type;
    NEW.resource_id := d.resource_id;
    NEW.fingerprint := d.fingerprint;
    NEW.issued_at := now();
    NEW.expires_at := now() + interval '5 minutes';
    NEW.consumed_at := NULL;
    NEW.consumed_for := NULL;
    NEW.revoked_at := NULL;
    NEW.revoked_reason := NULL;
    RETURN NEW;
  END IF;

  IF (NEW.id, NEW.decision_id, NEW.principal_id, NEW.operation, NEW.resource_type, NEW.resource_id, NEW.fingerprint, NEW.audience,
      NEW.issued_at, NEW.expires_at) IS DISTINCT FROM (OLD.id, OLD.decision_id, OLD.principal_id, OLD.operation,
      OLD.resource_type, OLD.resource_id, OLD.fingerprint, OLD.audience, OLD.issued_at, OLD.expires_at)
     OR OLD.revoked_at IS NOT NULL THEN
    RAISE EXCEPTION 'grant: it is not rewritten' USING ERRCODE = '55000';
  END IF;
  IF NEW.revoked_at IS NOT NULL THEN
    IF pg_trigger_depth() < 2 AND who IS DISTINCT FROM OLD.principal_id THEN
      PERFORM app.require('authorization.administer');
    END IF;
    NEW.revoked_at := now();
    NEW.consumed_at := OLD.consumed_at;
    NEW.consumed_for := OLD.consumed_for;
    RETURN NEW;
  END IF;
  IF OLD.consumed_at IS NOT NULL OR NEW.consumed_at IS NULL OR OLD.expires_at <= now() THEN
    RAISE EXCEPTION 'grant: already used or expired' USING ERRCODE = '55000';
  END IF;
  blockers := app.authz_blockers(OLD.tenant_id, OLD.decision_id);
  IF cardinality(blockers) > 0 THEN
    RAISE EXCEPTION 'grant refused: %', array_to_string(blockers, ', ') USING ERRCODE = '55000';
  END IF;
  NEW.consumed_at := now();
  RETURN NEW;
END
$$;
CREATE TRIGGER guard BEFORE INSERT OR UPDATE OR DELETE ON app.authz_grant
  FOR EACH ROW EXECUTE FUNCTION app.authz_grant_guard();

-- Withdrawing an approval also withdraws what it produced.
CREATE FUNCTION app.authz_request_revoked() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
BEGIN
  UPDATE app.authz_grant SET revoked_at = now(), revoked_reason = 'approval revoked'
    WHERE tenant_id = NEW.tenant_id AND decision_id = NEW.decision_id AND revoked_at IS NULL;
  RETURN NULL;
END
$$;
CREATE TRIGGER revoked AFTER UPDATE OF state ON app.authz_request
  FOR EACH ROW WHEN (NEW.state = 'revoked') EXECUTE FUNCTION app.authz_request_revoked();

-- ---- the contract for whatever performs an operation: check everything again and use the grant once --------------------------
CREATE FUNCTION app.authz_consume(p_grant uuid, p_operation text, p_resource_type text, p_resource_id text,
  p_fingerprint text, p_audience text) RETURNS text LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
DECLARE
  g        app.authz_grant;
  blockers text[];
BEGIN
  SELECT * INTO g FROM app.authz_grant x WHERE x.tenant_id = app.current_tenant() AND x.id = p_grant FOR UPDATE;
  IF NOT FOUND THEN RETURN 'no_grant'; END IF;
  IF (g.operation, g.resource_type, g.resource_id, g.fingerprint) IS DISTINCT FROM
     (p_operation, p_resource_type, p_resource_id, p_fingerprint) THEN RETURN 'different_operation'; END IF;
  IF g.audience IS DISTINCT FROM p_audience THEN RETURN 'wrong_audience'; END IF;
  IF g.revoked_at IS NOT NULL THEN RETURN 'revoked'; END IF;
  IF g.consumed_at IS NOT NULL THEN RETURN 'already_used'; END IF;
  IF g.expires_at <= now() THEN RETURN 'expired'; END IF;
  blockers := app.authz_blockers(g.tenant_id, g.decision_id);
  IF cardinality(blockers) > 0 THEN RETURN blockers[1]; END IF;
  UPDATE app.authz_grant SET consumed_at = now(), consumed_for = p_resource_id WHERE tenant_id = g.tenant_id AND id = g.id;
  RETURN 'consumed';
END
$$;

-- ---- the gate on external actions, when the workspace has switched it on ---------------------------------------------------
CREATE FUNCTION app.authz_action_ready(p_tenant uuid, p_operation_id uuid) RETURNS boolean LANGUAGE plpgsql STABLE
SET search_path = pg_catalog
AS $$
DECLARE
  o record;
BEGIN
  IF NOT coalesce((app.authz_current_rule(p_tenant, 'action.execute')).enforce, false) THEN
    RETURN true;
  END IF;
  SELECT x.state, x.payload_sha256, x.requested_by INTO o FROM app.operation x WHERE x.tenant_id = p_tenant AND x.id = p_operation_id;
  IF o.state = 'retrying' THEN
    -- The first attempt used the grant. A retry of the same send still needs it unrevoked and the requester still permitted.
    RETURN app.authz_holds(o.requested_by, 'action.request') AND EXISTS (SELECT 1 FROM app.authz_grant g
      WHERE g.tenant_id = p_tenant AND g.resource_type = 'action' AND g.resource_id = p_operation_id::text
        AND g.consumed_at IS NOT NULL AND g.revoked_at IS NULL AND g.fingerprint = o.payload_sha256);
  END IF;
  RETURN EXISTS (SELECT 1 FROM app.authz_grant g
    WHERE g.tenant_id = p_tenant AND g.resource_type = 'action' AND g.resource_id = p_operation_id::text
      AND g.audience = 'worker.operation' AND g.consumed_at IS NULL AND g.revoked_at IS NULL AND g.expires_at > now()
      AND g.fingerprint = o.payload_sha256 AND cardinality(app.authz_blockers(p_tenant, g.decision_id)) = 0);
END
$$;

CREATE FUNCTION app.authz_operation_gate() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
DECLARE
  grant_id uuid;
BEGIN
  IF NOT coalesce((app.authz_current_rule(OLD.tenant_id, 'action.execute')).enforce, false) THEN
    RETURN NEW;
  END IF;
  IF NOT app.authz_action_ready(OLD.tenant_id, OLD.id) THEN
    RETURN NULL; -- the action stays as it is until someone obtains a grant, or its approval window closes
  END IF;
  IF OLD.state = 'approved' THEN
    SELECT g.id INTO grant_id FROM app.authz_grant g
      WHERE g.tenant_id = OLD.tenant_id AND g.resource_type = 'action' AND g.resource_id = OLD.id::text
        AND g.audience = 'worker.operation' AND g.consumed_at IS NULL AND g.revoked_at IS NULL AND g.expires_at > now()
      ORDER BY g.issued_at DESC LIMIT 1;
    IF app.authz_consume(grant_id, 'action.execute', 'action', OLD.id::text, OLD.payload_sha256, 'worker.operation') <> 'consumed' THEN
      RETURN NULL;
    END IF;
  END IF;
  RETURN NEW;
END
$$;
-- Named to run after the action's own guard, and only when that guard still intends to send.
CREATE TRIGGER zz_authorization BEFORE UPDATE ON app.operation
  FOR EACH ROW WHEN (NEW.state = 'executing' AND OLD.state IN ('approved', 'retrying'))
  EXECUTE FUNCTION app.authz_operation_gate();

-- An approval holds only while the person who gave it may still give it: checked at the moment of sending, and refused the
-- way any other late refusal is.
CREATE FUNCTION app.approvers_still_permitted() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
BEGIN
  IF NEW.state = 'executing' AND (SELECT count(DISTINCT a.decided_by) FROM app.operation_approval a
        WHERE a.tenant_id = OLD.tenant_id AND a.operation_id = OLD.id AND a.decision = 'approved'
          AND a.payload_sha256 = OLD.payload_sha256 AND a.endpoint_sha256 = OLD.endpoint_sha256
          AND app.authz_holds(a.decided_by, 'action.approve')) < coalesce(OLD.approvals_required, 1) THEN
    NEW.state := CASE WHEN OLD.attempts = 0 THEN 'denied' ELSE 'unknown' END;
    NEW.outcome_code := CASE WHEN OLD.attempts = 0 THEN NULL ELSE 'retry_refused' END;
    NEW.refusals := NEW.refusals || 'approver_not_permitted'::text;
    NEW.attempts := OLD.attempts;
    NEW.claimed_at := OLD.claimed_at;
    NEW.started_at := OLD.started_at;
    NEW.finished_at := now();
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER y_approvers BEFORE UPDATE ON app.operation
  FOR EACH ROW WHEN (NEW.state = 'executing' AND OLD.state IN ('approved', 'retrying'))
  EXECUTE FUNCTION app.approvers_still_permitted();

-- ---- isolation ------------------------------------------------------------------------------------------------------------
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['authz_rule', 'authz_decision', 'authz_request', 'authz_vote', 'authz_grant'] LOOP
    EXECUTE format('ALTER TABLE app.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE app.%I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON app.%I FROM PUBLIC', t);
  END LOOP;
  FOREACH t IN ARRAY ARRAY['authz_rule', 'authz_request', 'authz_vote', 'authz_grant'] LOOP
    EXECUTE format('CREATE POLICY tenant_isolation ON app.%I TO mr_app USING (tenant_id = app.current_tenant()) WITH CHECK (tenant_id = app.current_tenant())', t);
  END LOOP;
END $$;
-- A decision is seen by whoever asked, by holders of authorization.read or approve, and by the worker (which has no principal).
CREATE POLICY tenant_isolation ON app.authz_decision TO mr_app
  USING (tenant_id = app.current_tenant() AND (app.current_principal() IS NULL OR principal_id = app.current_principal()
         OR app.decide('authorization.read') = 'ALLOW'))
  WITH CHECK (tenant_id = app.current_tenant());

GRANT SELECT, INSERT ON app.authz_rule, app.authz_decision, app.authz_request, app.authz_vote, app.authz_grant TO mr_app;
GRANT UPDATE (state, claimed_by, claimed_until) ON app.authz_request TO mr_app;
GRANT UPDATE (consumed_at, consumed_for, revoked_at, revoked_reason) ON app.authz_grant TO mr_app;
-- Counts for monitoring, and nothing that names a person or a resource.
GRANT SELECT (outcome, risk_level, evaluated_at) ON app.authz_decision TO mr_maintenance;
GRANT SELECT (state, expires_at) ON app.authz_request TO mr_maintenance;
GRANT SELECT (issued_at, consumed_at, revoked_at) ON app.authz_grant TO mr_maintenance;
CREATE POLICY counts ON app.authz_decision FOR SELECT TO mr_maintenance USING (true);
CREATE POLICY counts ON app.authz_request FOR SELECT TO mr_maintenance USING (true);
CREATE POLICY counts ON app.authz_grant FOR SELECT TO mr_maintenance USING (true);

COMMIT;
