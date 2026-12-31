-- migration: 004_decision_operations
-- domain: policy
-- purpose: Phase 15. Decisions are removed by age and their facts emptied on customer erasure; platform policies are
--   approved before they are published; speed, missing facts, simulation use and policy changes can be counted.
-- compatibility: expand
-- recovery: forward-only: turn the 'decisions' retention period off to stop removal
-- tenant-impact: high
-- security-review: Phase 15; independent review pending. The maintenance role may delete decisions that a retention period
--   an operator set has expired, and may count policy events and simulations across workspaces.
-- Requires policy 003, customer 002 and evaluation 002 (which last set the retention classes). Applied as a superuser.

BEGIN;

-- ---- removal by age ------------------------------------------------------------------------------------------------------
ALTER TABLE retention.setting DROP CONSTRAINT setting_class_check;
ALTER TABLE retention.setting ADD CONSTRAINT setting_class_check
  CHECK (class IN ('ai_content', 'audit', 'events', 'sessions', 'idempotency', 'evaluation', 'decisions'));

ALTER TABLE app.decision_record ADD COLUMN duration_ms integer CHECK (duration_ms >= 0);
ALTER TABLE app.decision_record ADD COLUMN missing_facts integer;

CREATE OR REPLACE FUNCTION app.decision_record_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
DECLARE
  p       jsonb;
  emptied app.decision_record;
BEGIN
  IF TG_OP = 'DELETE' THEN
    -- only what the operator's retention period has expired, and nothing of a workspace with a legal hold
    IF retention.expired('decisions', OLD.evaluated_at) AND NOT retention.held(OLD.tenant_id) THEN
      RETURN OLD;
    END IF;
    RAISE EXCEPTION 'decision: a record is removed only when its retention period has passed' USING ERRCODE = '55000';
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF pg_trigger_depth() < 2 THEN
      RAISE EXCEPTION 'decision: a record is never rewritten' USING ERRCODE = '55000';
    END IF;
    emptied := OLD;
    emptied.facts := '[]'::jsonb;
    RETURN emptied;
  END IF;

  NEW.requested_by := app.decision_person('decision.evaluate');
  NEW.evaluated_at := date_trunc('milliseconds', now());
  IF jsonb_typeof(NEW.policies) <> 'array' OR jsonb_typeof(NEW.facts) <> 'array' THEN
    RAISE EXCEPTION 'decision: policies and facts are lists' USING ERRCODE = '23514';
  END IF;
  FOR p IN SELECT * FROM jsonb_array_elements(NEW.policies) LOOP
    IF p ->> 'owner' = 'platform' THEN
      PERFORM 1 FROM ai.platform_policy_version v WHERE v.policy_key = p ->> 'key' AND v.version = (p ->> 'version')::integer
        AND v.sha256 = p ->> 'sha256' AND v.state IN ('published', 'suspended') AND v.effective_from <= now()
        AND (v.effective_to IS NULL OR v.effective_to > now());
    ELSE
      PERFORM 1 FROM app.decision_policy_version v WHERE v.tenant_id = NEW.tenant_id AND v.policy_key = p ->> 'key'
        AND v.version = (p ->> 'version')::integer AND v.sha256 = p ->> 'sha256' AND v.state IN ('published', 'suspended')
        AND v.effective_from <= now() AND (v.effective_to IS NULL OR v.effective_to > now());
    END IF;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'decision: a policy version named is not in force' USING ERRCODE = '55000';
    END IF;
  END LOOP;
  IF NEW.receipt_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM app.inbound_receipt r WHERE r.tenant_id = NEW.tenant_id
       AND r.id = NEW.receipt_id) THEN
    RAISE EXCEPTION 'decision: no such message' USING ERRCODE = '23514';
  END IF;
  NEW.missing_facts := CASE WHEN jsonb_typeof(NEW.trace -> 'missing') = 'array' THEN jsonb_array_length(NEW.trace -> 'missing') ELSE 0 END;
  NEW.facts_sha256 := encode(sha256(convert_to(NEW.facts::text, 'UTF8')), 'hex');
  NEW.record_sha256 := app.decision_digest(NEW);
  RETURN NEW;
END
$$;

CREATE FUNCTION retention.purge_decisions(p_batch integer) RETURNS integer LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
DECLARE
  old timestamptz := retention.cutoff('decisions');
  n   integer;
BEGIN
  IF old IS NULL THEN
    RETURN 0;
  END IF;
  DELETE FROM app.decision_record t WHERE (t.tenant_id, t.id) IN (
    SELECT x.tenant_id, x.id FROM app.decision_record x
    WHERE x.evaluated_at < old AND NOT retention.held(x.tenant_id) LIMIT p_batch);
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END
$$;
REVOKE ALL ON FUNCTION retention.purge_decisions(integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION retention.purge_decisions(integer) TO mr_maintenance;
GRANT SELECT (tenant_id, id), DELETE ON app.decision_record TO mr_maintenance; -- the guard decides what may go

-- ---- customer erasure ----------------------------------------------------------------------------------------------------
-- Decisions about the customer, or about a message linked to them, lose their facts. A held message keeps them.
CREATE FUNCTION app.decision_customer_erased() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
DECLARE
  family uuid[];
BEGIN
  WITH RECURSIVE f AS (
    SELECT NEW.customer_id AS id
    UNION SELECT c.id FROM app.customer_entity c JOIN f ON c.merged_into = f.id WHERE c.tenant_id = NEW.tenant_id
  ) SELECT array_agg(id) INTO family FROM f;
  UPDATE app.decision_record d SET facts = '[]'::jsonb
   WHERE d.tenant_id = NEW.tenant_id
     AND ((d.subject_type = 'customer' AND d.subject_id IN (SELECT x::text FROM unnest(family) AS x))
          OR d.receipt_id IN (SELECT i.receipt_id FROM app.interaction_customer i
                              WHERE i.tenant_id = NEW.tenant_id AND i.customer_id = ANY (family)))
     AND NOT EXISTS (SELECT 1 FROM app.content_hold h WHERE h.tenant_id = d.tenant_id AND h.receipt_id = d.receipt_id
                     AND h.released_at IS NULL);
  RETURN NULL;
END
$$;
-- Triggers run by name: this one before erase_apply, which forgets what was merged into the customer.
CREATE TRIGGER decision_erasure AFTER INSERT ON app.customer_erasure
  FOR EACH ROW EXECUTE FUNCTION app.decision_customer_erased();

-- ---- platform policies are approved before they are published ----------------------------------------------------------
ALTER TABLE ai.platform_policy_version DROP CONSTRAINT platform_policy_version_state_check;
ALTER TABLE ai.platform_policy_version ADD CONSTRAINT platform_policy_version_state_check
  CHECK (state IN ('draft', 'approved', 'published', 'suspended', 'retired'));
ALTER TABLE ai.platform_policy_version ADD COLUMN approved_by uuid;
ALTER TABLE ai.platform_policy_version ADD COLUMN approved_at timestamptz;

CREATE OR REPLACE FUNCTION ai.platform_policy_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('decision_policy:platform', 0));
  NEW.updated_at := now();
  IF TG_OP = 'INSERT' THEN
    NEW.version := 1 + coalesce((SELECT max(v.version) FROM ai.platform_policy_version v WHERE v.policy_key = NEW.policy_key), 0);
    NEW.state := 'draft';
    NEW.author := NEW.operator;
    NEW.approved_by := NULL;
    NEW.approved_at := NULL;
    NEW.effective_from := NULL;
    NEW.effective_to := NULL;
    NEW.decision_type := NEW.document ->> 'decisionType';
    NEW.layer := NEW.document ->> 'layer';
    NEW.sha256 := encode(sha256(convert_to(NEW.document::text, 'UTF8')), 'hex');
    IF NEW.document ->> 'key' IS DISTINCT FROM NEW.policy_key THEN
      RAISE EXCEPTION 'platform policy: the document names another policy' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;
  IF (NEW.policy_key, NEW.version, NEW.document, NEW.sha256, NEW.decision_type, NEW.layer, NEW.author)
     IS DISTINCT FROM (OLD.policy_key, OLD.version, OLD.document, OLD.sha256, OLD.decision_type, OLD.layer, OLD.author) THEN
    RAISE EXCEPTION 'platform policy: a version is not edited; write a new one' USING ERRCODE = '55000';
  END IF;
  IF pg_trigger_depth() >= 2 AND NEW.state = OLD.state THEN
    RETURN NEW;
  END IF;
  IF OLD.state = 'draft' AND NEW.state = 'approved' THEN
    IF NEW.operator = OLD.author THEN
      RAISE EXCEPTION 'authorization denied: a platform policy is approved by someone else' USING ERRCODE = '42501';
    END IF;
    NEW.approved_by := NEW.operator;
    NEW.approved_at := now();
    NEW.effective_from := NULL;
    NEW.effective_to := NULL;
    RETURN NEW;
  END IF;
  NEW.approved_by := OLD.approved_by;
  NEW.approved_at := OLD.approved_at;
  IF OLD.state = 'approved' AND NEW.state = 'published' THEN
    IF NEW.operator = OLD.author THEN
      RAISE EXCEPTION 'authorization denied: a platform policy is published by someone else' USING ERRCODE = '42501';
    END IF;
    IF EXISTS (SELECT 1 FROM ai.platform_policy_version v WHERE v.policy_key = OLD.policy_key AND v.version > OLD.version
               AND v.effective_from IS NOT NULL) THEN
      RAISE EXCEPTION 'platform policy: a later version has been published; write a new one' USING ERRCODE = '55000';
    END IF;
    NEW.effective_from := greatest(coalesce(NEW.effective_from, now()), now());
    IF EXISTS (SELECT 1 FROM ai.platform_policy_version v WHERE v.policy_key = OLD.policy_key AND v.version <> OLD.version
               AND v.state IN ('published', 'suspended') AND v.effective_from >= NEW.effective_from) THEN
      RAISE EXCEPTION 'platform policy: another version is scheduled no earlier than this one' USING ERRCODE = '55000';
    END IF;
    UPDATE ai.platform_policy_version v SET effective_to = NEW.effective_from, operator = NEW.operator
     WHERE v.policy_key = OLD.policy_key AND v.version <> OLD.version AND v.state IN ('published', 'suspended')
       AND (v.effective_to IS NULL OR v.effective_to > NEW.effective_from);
    RETURN NEW;
  END IF;
  IF NOT ((OLD.state = 'published' AND NEW.state = 'suspended') OR (OLD.state = 'suspended' AND NEW.state = 'published'
          AND NEW.operator <> OLD.operator) OR (OLD.state IN ('draft', 'approved', 'published', 'suspended') AND NEW.state = 'retired')) THEN
    RAISE EXCEPTION 'platform policy: % cannot become %', OLD.state, NEW.state USING ERRCODE = '55000';
  END IF;
  NEW.effective_from := OLD.effective_from;
  NEW.effective_to := OLD.effective_to;
  IF NEW.state = 'retired' AND OLD.effective_from > now() THEN
    UPDATE ai.platform_policy_version v SET effective_to = NULL, operator = NEW.operator
     WHERE v.policy_key = OLD.policy_key AND v.version <> OLD.version AND v.state IN ('published', 'suspended')
       AND v.effective_to = OLD.effective_from;
  END IF;
  RETURN NEW;
END
$$;

-- ---- what can be counted --------------------------------------------------------------------------------------------------
-- Who asked "what if": a count of use, never the scenario.
CREATE TABLE app.decision_simulation (
  tenant_id uuid        NOT NULL REFERENCES platform.tenant (id),
  id        uuid        NOT NULL DEFAULT gen_random_uuid(),
  kind      text        NOT NULL CHECK (kind IN ('simulate', 'impact', 'replay')),
  actor     uuid        NOT NULL,
  at        timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, id)
);
CREATE FUNCTION app.decision_simulation_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
BEGIN
  NEW.actor := app.decision_person('decision_policy.read');
  IF NEW.kind = 'replay' THEN
    PERFORM app.require('decision.read');
  END IF;
  NEW.at := now();
  RETURN NEW;
END
$$;
CREATE TRIGGER guard BEFORE INSERT ON app.decision_simulation FOR EACH ROW EXECUTE FUNCTION app.decision_simulation_guard();
CREATE TRIGGER never_rewritten BEFORE UPDATE OR DELETE ON app.decision_simulation FOR EACH ROW EXECUTE FUNCTION ai.never_changed();
ALTER TABLE app.decision_simulation ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.decision_simulation FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON app.decision_simulation TO mr_app
  USING (tenant_id = app.current_tenant()) WITH CHECK (tenant_id = app.current_tenant());
REVOKE ALL ON app.decision_simulation FROM PUBLIC;
GRANT SELECT, INSERT ON app.decision_simulation TO mr_app;

GRANT SELECT (duration_ms, missing_facts) ON app.decision_record TO mr_maintenance;
GRANT SELECT (kind, at) ON app.decision_simulation TO mr_maintenance;
CREATE POLICY monitoring ON app.decision_simulation FOR SELECT TO mr_maintenance USING (true);
GRANT SELECT (to_state, at) ON app.decision_policy_event TO mr_maintenance;
CREATE POLICY monitoring ON app.decision_policy_event FOR SELECT TO mr_maintenance USING (true);
GRANT USAGE ON SCHEMA ai TO mr_maintenance;
GRANT SELECT (state, updated_at) ON ai.platform_policy_version TO mr_maintenance;

COMMIT;
