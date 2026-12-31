-- migration: 002_operation_policy
-- domain: policy
-- purpose: Phase 15. Further action types beyond reply.send: a closed registry with typed arguments, operator-configured
--   endpoints, versioned workspace rules with no default ceiling, and a record of every decision. No rule means denied.
-- compatibility: expand
-- recovery: forward-only: set every row of ai.operation_type to DISABLED to stop every request and send
-- tenant-impact: high
-- security-review: Phase 15; independent review pending
-- dynamic-sql-reviewed: policies and revokes for three new tables, names fixed in the statement
-- Requires policy 001. Applied as a superuser. app.operation is created by execution 002; it is only read at run time.

BEGIN;

-- ---- the registry. Types and their arguments are changed by a reviewed migration; an operator only switches them on and off. --
CREATE TABLE ai.operation_type (
  operation  text        PRIMARY KEY CHECK (operation ~ '^[a-z_]+[.][a-z_]+$' AND operation <> 'reply.send'),
  fields     jsonb       NOT NULL CHECK (jsonb_typeof(fields) = 'object'),
  state      text        NOT NULL CHECK (state IN ('ACTIVE', 'DISABLED')),
  reason     text        NOT NULL CHECK (length(btrim(reason)) >= 10),
  operator   uuid,
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO ai.operation_type (operation, fields, state, reason) VALUES
  ('refund.request', '{
     "orderReference": {"kind": "reference", "required": true},
     "amountMinor":    {"kind": "money",     "required": true},
     "currency":       {"kind": "currency",  "required": true},
     "reasonCode":     {"kind": "enum",      "required": true, "values": ["damaged", "not_received", "duplicate_charge", "service_failure", "other"]},
     "note":           {"kind": "text",      "required": false, "max": 500}}',
   'DISABLED', 'off until an operator enables it'),
  ('account.change_request', '{
     "accountReference": {"kind": "reference", "required": true},
     "field":            {"kind": "enum",      "required": true, "values": ["email", "phone", "postal_address", "name"]},
     "newValue":         {"kind": "text",      "required": true, "max": 300},
     "note":             {"kind": "text",      "required": false, "max": 500}}',
   'DISABLED', 'off until an operator enables it');

CREATE FUNCTION ai.operation_type_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
BEGIN
  IF (NEW.operation, NEW.fields) IS DISTINCT FROM (OLD.operation, OLD.fields) THEN
    RAISE EXCEPTION 'operation type: its name and arguments are changed by a migration' USING ERRCODE = '55000';
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END
$$;
CREATE TRIGGER guard BEFORE UPDATE ON ai.operation_type FOR EACH ROW EXECUTE FUNCTION ai.operation_type_guard();
CREATE TRIGGER operator_write BEFORE INSERT OR UPDATE ON ai.operation_type FOR EACH ROW EXECUTE FUNCTION ai.operator_write();
CREATE TRIGGER record_change AFTER INSERT OR UPDATE ON ai.operation_type FOR EACH ROW EXECUTE FUNCTION ai.record_change();
CREATE TRIGGER never_removed BEFORE DELETE ON ai.operation_type FOR EACH ROW EXECUTE FUNCTION ai.never_changed();
GRANT SELECT ON ai.operation_type TO mr_app, mr_platform;
GRANT UPDATE (state, reason, operator, updated_at) ON ai.operation_type TO mr_platform;

-- ---- closed argument check: unknown keys, missing required keys and wrong types are all refused. -----------------------------
CREATE FUNCTION app.operation_arguments_valid(p_fields jsonb, p_args jsonb) RETURNS boolean LANGUAGE plpgsql IMMUTABLE
SET search_path = pg_catalog
AS $$
DECLARE
  k text;
  v jsonb;
  f jsonb;
  s text;
BEGIN
  IF p_args IS NULL OR jsonb_typeof(p_args) <> 'object' THEN
    RETURN false;
  END IF;
  FOR k, v IN SELECT e.key, e.value FROM jsonb_each(p_args) e LOOP
    f := p_fields -> k;
    IF f IS NULL THEN
      RETURN false;
    END IF;
    s := p_args ->> k;
    IF f ->> 'kind' = 'money' THEN
      IF jsonb_typeof(v) <> 'number' OR s !~ '^[1-9][0-9]{0,14}$' THEN RETURN false; END IF;
    ELSIF jsonb_typeof(v) <> 'string' THEN
      RETURN false;
    ELSIF f ->> 'kind' = 'currency' THEN
      IF s !~ '^[A-Z]{3}$' THEN RETURN false; END IF;
    ELSIF f ->> 'kind' = 'reference' THEN
      IF s !~ '^[A-Za-z0-9._:/#-]{1,100}$' THEN RETURN false; END IF;
    ELSIF f ->> 'kind' = 'enum' THEN
      IF NOT (f -> 'values') ? s THEN RETURN false; END IF;
    ELSIF f ->> 'kind' = 'text' THEN
      IF length(btrim(s)) = 0 OR length(s) > (f ->> 'max')::integer THEN RETURN false; END IF;
    ELSE
      RETURN false;
    END IF;
  END LOOP;
  RETURN NOT EXISTS (SELECT 1 FROM jsonb_each(p_fields) e WHERE (e.value ->> 'required')::boolean AND NOT p_args ? e.key);
END
$$;

-- ---- where each workspace's requests of each type go. Operator-configured. -------------------------------------------------
CREATE TABLE app.operation_endpoint (
  tenant_id    uuid        NOT NULL REFERENCES platform.tenant (id),
  operation    text        NOT NULL REFERENCES ai.operation_type (operation),
  url          text        NOT NULL CHECK (url ~ '^https://[a-z0-9.-]+(:[0-9]{2,5})?(/[A-Za-z0-9._~/-]*)?$' AND length(url) <= 500),
  secret_ref   text        NOT NULL CHECK (secret_ref ~ '^[A-Za-z0-9/_.-]{1,200}$' AND secret_ref !~ '\.\.'),
  -- idempotent: the operator states that the receiver acts once per idempotency-key. Only then is anything sent twice.
  idempotent   boolean     NOT NULL,
  max_attempts integer     NOT NULL CHECK (max_attempts BETWEEN 1 AND 10),
  state        text        NOT NULL CHECK (state IN ('ACTIVE', 'DISABLED')),
  reason       text        NOT NULL CHECK (length(btrim(reason)) >= 10),
  operator     uuid        NOT NULL,
  updated_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, operation),
  CHECK (idempotent OR max_attempts = 1)
);
CREATE TRIGGER operator_write BEFORE INSERT OR UPDATE ON app.operation_endpoint FOR EACH ROW EXECUTE FUNCTION ai.operator_write();
CREATE TRIGGER record_change AFTER INSERT OR UPDATE ON app.operation_endpoint FOR EACH ROW EXECUTE FUNCTION ai.record_change();
CREATE TRIGGER never_removed BEFORE DELETE ON app.operation_endpoint FOR EACH ROW EXECUTE FUNCTION ai.never_changed();

-- ---- a workspace's rule per type: versioned, never edited. The highest version applies; none means denied. ----------------
CREATE TABLE app.operation_rule (
  tenant_id            uuid        NOT NULL REFERENCES platform.tenant (id),
  operation            text        NOT NULL REFERENCES ai.operation_type (operation),
  version              integer     NOT NULL,
  enabled              boolean     NOT NULL,
  max_amount_minor     bigint      CHECK (max_amount_minor > 0),
  currency             text        CHECK (currency ~ '^[A-Z]{3}$'),
  approvals_required   integer     NOT NULL CHECK (approvals_required BETWEEN 1 AND 5),
  approval_ttl_minutes integer     NOT NULL CHECK (approval_ttl_minutes BETWEEN 5 AND 10080),
  max_per_day          integer     NOT NULL CHECK (max_per_day BETWEEN 0 AND 10000),
  reason               text        NOT NULL CHECK (length(btrim(reason)) >= 10),
  created_by           uuid        NOT NULL,
  created_at           timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, operation, version)
);
CREATE FUNCTION app.operation_rule_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
DECLARE
  has_money boolean;
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'operation rule: a version is never edited or removed' USING ERRCODE = '55000';
  END IF;
  IF app.current_principal() IS NULL THEN
    RAISE EXCEPTION 'authorization denied: a rule is changed by a person' USING ERRCODE = '42501';
  END IF;
  PERFORM app.require('policy.manage');
  SELECT EXISTS (SELECT 1 FROM jsonb_each(t.fields) e WHERE e.value ->> 'kind' = 'money') INTO has_money
    FROM ai.operation_type t WHERE t.operation = NEW.operation;
  IF has_money IS NULL THEN
    RAISE EXCEPTION 'operation rule: no such type' USING ERRCODE = '23514';
  END IF;
  IF has_money AND (NEW.max_amount_minor IS NULL OR NEW.currency IS NULL) THEN
    RAISE EXCEPTION 'operation rule: state the largest amount and its currency' USING ERRCODE = '23514';
  END IF;
  IF NOT has_money THEN
    NEW.max_amount_minor := NULL;
    NEW.currency := NULL;
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('operation_rule:' || NEW.tenant_id::text || ':' || NEW.operation, 0));
  NEW.version := 1 + coalesce((SELECT max(r.version) FROM app.operation_rule r
                               WHERE r.tenant_id = NEW.tenant_id AND r.operation = NEW.operation), 0);
  NEW.created_by := app.current_principal();
  NEW.created_at := now();
  RETURN NEW;
END
$$;
CREATE TRIGGER guard BEFORE INSERT OR UPDATE OR DELETE ON app.operation_rule FOR EACH ROW EXECUTE FUNCTION app.operation_rule_guard();

CREATE TABLE app.operation_decision (
  tenant_id    uuid        NOT NULL REFERENCES platform.tenant (id),
  id           uuid        NOT NULL DEFAULT gen_random_uuid(),
  operation_id uuid        NOT NULL,
  stage        text        NOT NULL CHECK (stage IN ('request', 'execute')),
  effect       text        NOT NULL CHECK (effect IN ('DENY', 'REQUIRE_APPROVAL', 'PROCEED')),
  refusals     text[]      NOT NULL,
  rule_version integer,
  created_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, id)
);
CREATE TRIGGER never_rewritten BEFORE UPDATE OR DELETE ON app.operation_decision FOR EACH ROW EXECUTE FUNCTION ai.never_changed();

-- ---- the decision, used at request and again before every send. -----------------------------------------------------------
CREATE FUNCTION app.operation_refusals(p_tenant uuid, p_operation text, p_args jsonb, p_id uuid) RETURNS text[] LANGUAGE plpgsql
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
          AND o.state IN ('executing', 'retrying', 'succeeded', 'unknown') AND o.started_at > now() - interval '1 day') >= rule.max_per_day THEN
      r := r || 'daily_limit'::text;
    END IF;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM app.operation_endpoint e WHERE e.tenant_id = p_tenant AND e.operation = p_operation AND e.state = 'ACTIVE') THEN
    r := r || 'no_destination'::text;
  END IF;
  RETURN r;
END
$$;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['operation_endpoint', 'operation_rule', 'operation_decision'] LOOP
    EXECUTE format('ALTER TABLE app.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE app.%I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON app.%I TO mr_app USING (tenant_id = app.current_tenant()) WITH CHECK (tenant_id = app.current_tenant())', t);
    EXECUTE format('REVOKE ALL ON app.%I FROM PUBLIC', t);
  END LOOP;
END $$;
CREATE POLICY operator_manages ON app.operation_endpoint TO mr_platform USING (true) WITH CHECK (true);
GRANT SELECT ON app.operation_endpoint TO mr_app;
GRANT SELECT, INSERT, UPDATE ON app.operation_endpoint TO mr_platform;
GRANT SELECT, INSERT ON app.operation_rule, app.operation_decision TO mr_app;

COMMIT;
