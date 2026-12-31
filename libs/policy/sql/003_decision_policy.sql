-- migration: 003_decision_policy
-- domain: policy
-- purpose: Phase 15. Versioned decision policies with a governed lifecycle (workspace and platform), their test evidence, and
--   a record of every decision. A decision grants nothing: no execution or approval rule reads these tables.
-- compatibility: expand
-- recovery: forward-only: revoke the decision_policy.* and decision.* role permissions to switch the capability off
-- tenant-impact: high
-- index-lock-ack: every index is on a table this migration creates, which is empty
-- security-review: Phase 15; independent review pending. The platform and maintenance roles may empty the facts of decisions
--   when their message is erased, and maintenance may count outcomes.
-- dynamic-sql-reviewed: policies and revokes for new tables, names fixed in the statement
-- Requires policy 001, identity 006, interaction 001, ai-runtime 001 and ai-runtime 003. Applied as a superuser.
-- The erasure trigger on app.inbound_receipt runs on every erasure of a message.

BEGIN;

INSERT INTO identity.permission (code, description, requires_mfa) VALUES
  ('decision_policy.read',    'See decision policies, their versions and test results', false),
  ('decision_policy.author',  'Write, validate and submit decision policies', false),
  ('decision_policy.approve', 'Approve a decision policy someone else wrote', true),
  ('decision_policy.publish', 'Publish, suspend and retire decision policies', true),
  ('decision.evaluate',       'Ask for a policy decision', false),
  ('decision.attest',         'Record a fact as verified by a person', false),
  ('decision.read',           'See decisions with their facts and rule trace', false);
INSERT INTO identity.role (name) VALUES ('policy_author'), ('policy_approver');
INSERT INTO identity.role_permission (role, permission)
  SELECT 'tenant_admin', code FROM identity.permission WHERE code LIKE 'decision%';
INSERT INTO identity.role_permission (role, permission) VALUES
  ('policy_author', 'decision_policy.read'), ('policy_author', 'decision_policy.author'),
  ('policy_approver', 'decision_policy.read'), ('policy_approver', 'decision_policy.approve'),
  ('policy_approver', 'decision_policy.publish'), ('policy_approver', 'decision.read'),
  ('support_agent', 'decision.evaluate');

-- ---- workspace policies ------------------------------------------------------------------------------------------------------
CREATE TABLE app.decision_policy_version (
  tenant_id      uuid        NOT NULL REFERENCES platform.tenant (id),
  policy_key     text        NOT NULL CHECK (policy_key ~ '^[a-z][a-z0-9_.-]{2,79}$'),
  version        integer     NOT NULL,
  state          text        NOT NULL DEFAULT 'draft' CHECK (state IN
                   ('draft', 'validated', 'review_pending', 'approved', 'published', 'suspended', 'retired')),
  decision_type  text        NOT NULL,
  layer          text        NOT NULL CHECK (layer IN ('jurisdiction', 'tenant', 'tenant_config')),
  document       jsonb       NOT NULL CHECK (octet_length(document::text) <= 64000),
  sha256         text        NOT NULL,
  effective_from timestamptz,
  effective_to   timestamptz,
  created_by     uuid        NOT NULL,
  edited_by      uuid        NOT NULL,
  created_at     timestamptz NOT NULL DEFAULT now(),
  approved_by    uuid,
  approved_at    timestamptz,
  published_by   uuid,
  published_at   timestamptz,
  suspended_by   uuid,
  reason         text        CHECK (length(reason) <= 1000), -- of the latest change of state
  PRIMARY KEY (tenant_id, policy_key, version),
  CHECK (effective_to IS NULL OR effective_from IS NULL OR effective_to > effective_from)
);
CREATE INDEX decision_policy_in_force ON app.decision_policy_version (tenant_id, decision_type)
  WHERE state IN ('published', 'suspended');

-- Who did what, kept.
CREATE TABLE app.decision_policy_event (
  tenant_id  uuid        NOT NULL REFERENCES platform.tenant (id),
  id         uuid        NOT NULL DEFAULT gen_random_uuid(),
  policy_key text        NOT NULL,
  version    integer     NOT NULL,
  from_state text,
  to_state   text        NOT NULL,
  sha256     text        NOT NULL,
  actor      uuid,
  reason     text,
  at         timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (tenant_id, id)
);
CREATE TRIGGER never_rewritten BEFORE UPDATE OR DELETE ON app.decision_policy_event FOR EACH ROW EXECUTE FUNCTION ai.never_changed();
CREATE FUNCTION app.decision_history_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
BEGIN
  IF pg_trigger_depth() < 2 THEN
    RAISE EXCEPTION 'decision policy: history is written by the lifecycle only' USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER from_lifecycle BEFORE INSERT ON app.decision_policy_event FOR EACH ROW EXECUTE FUNCTION app.decision_history_guard();

-- The result of running a version's own cases. Approval needs a passing one for exactly that text.
CREATE TABLE app.decision_policy_test_run (
  tenant_id      uuid        NOT NULL,
  id             uuid        NOT NULL DEFAULT gen_random_uuid(),
  policy_key     text        NOT NULL,
  version        integer     NOT NULL,
  sha256         text        NOT NULL,
  engine_version text        NOT NULL,
  passed         boolean     NOT NULL,
  report         jsonb       NOT NULL,
  run_by         uuid        NOT NULL,
  at             timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (tenant_id, id),
  FOREIGN KEY (tenant_id, policy_key, version) REFERENCES app.decision_policy_version (tenant_id, policy_key, version)
);
CREATE TRIGGER never_rewritten BEFORE UPDATE OR DELETE ON app.decision_policy_test_run FOR EACH ROW EXECUTE FUNCTION ai.never_changed();

CREATE FUNCTION app.decision_person(p_permission text) RETURNS uuid LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
BEGIN
  IF app.current_principal() IS NULL THEN
    RAISE EXCEPTION 'authorization denied: policies and decisions are made by a person' USING ERRCODE = '42501';
  END IF;
  PERFORM app.require(p_permission);
  RETURN app.current_principal();
END
$$;

CREATE FUNCTION app.decision_policy_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
DECLARE
  who uuid;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'decision policy: a version is never removed' USING ERRCODE = '55000';
  END IF;

  IF TG_OP = 'INSERT' THEN
    who := app.decision_person('decision_policy.author');
    PERFORM pg_advisory_xact_lock(hashtextextended('decision_policy:' || NEW.tenant_id::text, 0));
    NEW.version := 1 + coalesce((SELECT max(v.version) FROM app.decision_policy_version v
                                 WHERE v.tenant_id = NEW.tenant_id AND v.policy_key = NEW.policy_key), 0);
    NEW.state := 'draft';
    NEW.created_by := who;
    NEW.edited_by := who;
    NEW.created_at := now();
    NEW.effective_from := NULL;
    NEW.effective_to := NULL;
    NEW.approved_by := NULL;
    NEW.approved_at := NULL;
    NEW.published_by := NULL;
    NEW.published_at := NULL;
    NEW.suspended_by := NULL;
  ELSE
    IF (NEW.tenant_id, NEW.policy_key, NEW.version, NEW.created_by, NEW.created_at)
       IS DISTINCT FROM (OLD.tenant_id, OLD.policy_key, OLD.version, OLD.created_by, OLD.created_at) THEN
      RAISE EXCEPTION 'decision policy: a version keeps its identity' USING ERRCODE = '55000';
    END IF;

    -- Closing or reopening a predecessor, done by this trigger while publishing or retiring its successor.
    IF pg_trigger_depth() >= 2 AND NEW.state = OLD.state AND NEW.document = OLD.document THEN
      RETURN NEW;
    END IF;

    IF NEW.document IS DISTINCT FROM OLD.document THEN
      IF OLD.state <> 'draft' OR NEW.state <> 'draft' THEN
        RAISE EXCEPTION 'decision policy: only a draft is edited' USING ERRCODE = '55000';
      END IF;
      who := app.decision_person('decision_policy.author');
      NEW.edited_by := who;
    ELSIF OLD.state = 'draft' AND NEW.state = 'validated' THEN
      who := app.decision_person('decision_policy.author');
    ELSIF OLD.state = 'validated' AND NEW.state = 'review_pending' THEN
      who := app.decision_person('decision_policy.author');
    ELSIF OLD.state IN ('validated', 'review_pending') AND NEW.state = 'draft' THEN
      who := app.decision_person(CASE WHEN app.current_principal() IN (OLD.created_by, OLD.edited_by)
                                      THEN 'decision_policy.author' ELSE 'decision_policy.approve' END);
    ELSIF OLD.state = 'review_pending' AND NEW.state = 'approved' THEN
      who := app.decision_person('decision_policy.approve');
      IF who IN (OLD.created_by, OLD.edited_by) THEN
        RAISE EXCEPTION 'authorization denied: a policy is approved by someone else' USING ERRCODE = '42501';
      END IF;
      IF NOT EXISTS (SELECT 1 FROM app.decision_policy_test_run t WHERE t.tenant_id = OLD.tenant_id AND t.policy_key = OLD.policy_key
                     AND t.version = OLD.version AND t.sha256 = OLD.sha256 AND t.passed) THEN
        RAISE EXCEPTION 'decision policy: its test cases have not passed for this text' USING ERRCODE = '55000';
      END IF;
      NEW.approved_by := who;
      NEW.approved_at := now();
    ELSIF OLD.state = 'approved' AND NEW.state = 'published' THEN
      who := app.decision_person('decision_policy.publish');
      IF who IN (OLD.created_by, OLD.edited_by) THEN
        RAISE EXCEPTION 'authorization denied: a policy is published by someone else' USING ERRCODE = '42501';
      END IF;
      IF coalesce(btrim(NEW.reason), '') = '' THEN
        RAISE EXCEPTION 'decision policy: say why' USING ERRCODE = '23514';
      END IF;
      PERFORM pg_advisory_xact_lock(hashtextextended('decision_policy:' || OLD.tenant_id::text, 0));
      IF EXISTS (SELECT 1 FROM app.decision_policy_version v WHERE v.tenant_id = OLD.tenant_id AND v.policy_key = OLD.policy_key
                 AND v.version > OLD.version AND v.published_at IS NOT NULL) THEN
        RAISE EXCEPTION 'decision policy: a later version has been published; write a new one' USING ERRCODE = '55000';
      END IF;
      NEW.effective_from := greatest(coalesce(NEW.effective_from, now()), now()); -- never backdated
      IF EXISTS (SELECT 1 FROM app.decision_policy_version v WHERE v.tenant_id = OLD.tenant_id AND v.policy_key = OLD.policy_key
                 AND v.version <> OLD.version AND v.state IN ('published', 'suspended') AND v.effective_from >= NEW.effective_from) THEN
        RAISE EXCEPTION 'decision policy: another version is scheduled no earlier than this one' USING ERRCODE = '55000';
      END IF;
      NEW.published_by := who;
      NEW.published_at := now();
      UPDATE app.decision_policy_version v SET effective_to = NEW.effective_from
       WHERE v.tenant_id = OLD.tenant_id AND v.policy_key = OLD.policy_key AND v.version <> OLD.version
         AND v.state IN ('published', 'suspended') AND (v.effective_to IS NULL OR v.effective_to > NEW.effective_from);
    ELSIF OLD.state = 'published' AND NEW.state = 'suspended' THEN
      -- Emergency stop: one person, a reason, at once. Decisions that need it become unavailable, never permissive.
      who := app.decision_person('decision_policy.publish');
      IF length(btrim(coalesce(NEW.reason, ''))) < 10 THEN
        RAISE EXCEPTION 'decision policy: say why' USING ERRCODE = '23514';
      END IF;
      PERFORM pg_advisory_xact_lock(hashtextextended('decision_policy:' || OLD.tenant_id::text, 0));
      NEW.suspended_by := who;
    ELSIF OLD.state = 'suspended' AND NEW.state = 'published' THEN
      who := app.decision_person('decision_policy.publish');
      IF who = OLD.suspended_by THEN
        RAISE EXCEPTION 'authorization denied: a suspension is lifted by someone else' USING ERRCODE = '42501';
      END IF;
      PERFORM pg_advisory_xact_lock(hashtextextended('decision_policy:' || OLD.tenant_id::text, 0));
      NEW.suspended_by := NULL;
    ELSIF OLD.state IN ('approved', 'published', 'suspended') AND NEW.state = 'retired' THEN
      who := app.decision_person('decision_policy.publish');
      IF length(btrim(coalesce(NEW.reason, ''))) < 10 THEN
        RAISE EXCEPTION 'decision policy: say why' USING ERRCODE = '23514';
      END IF;
      PERFORM pg_advisory_xact_lock(hashtextextended('decision_policy:' || OLD.tenant_id::text, 0));
      -- Withdrawing a version before it starts gives its predecessor back.
      IF OLD.effective_from > now() THEN
        UPDATE app.decision_policy_version v SET effective_to = NULL
         WHERE v.tenant_id = OLD.tenant_id AND v.policy_key = OLD.policy_key AND v.version <> OLD.version
           AND v.state IN ('published', 'suspended') AND v.effective_to = OLD.effective_from;
      END IF;
    ELSE
      RAISE EXCEPTION 'decision policy: % cannot become %', OLD.state, NEW.state USING ERRCODE = '55000';
    END IF;

    -- What only the lifecycle sets is not taken from the statement.
    IF NOT (OLD.state = 'approved' AND NEW.state = 'published') THEN
      NEW.effective_from := OLD.effective_from;
      NEW.effective_to := OLD.effective_to;
      NEW.published_by := OLD.published_by;
      NEW.published_at := OLD.published_at;
    END IF;
    IF NOT (OLD.state = 'review_pending' AND NEW.state = 'approved') THEN
      NEW.approved_by := OLD.approved_by;
      NEW.approved_at := OLD.approved_at;
    END IF;
  END IF;

  IF NEW.document ->> 'key' IS DISTINCT FROM NEW.policy_key THEN
    RAISE EXCEPTION 'decision policy: the document names another policy' USING ERRCODE = '23514';
  END IF;
  NEW.decision_type := NEW.document ->> 'decisionType';
  NEW.layer := NEW.document ->> 'layer';
  NEW.sha256 := encode(sha256(convert_to(NEW.document::text, 'UTF8')), 'hex');
  RETURN NEW;
END
$$;
CREATE TRIGGER guard BEFORE INSERT OR UPDATE OR DELETE ON app.decision_policy_version
  FOR EACH ROW EXECUTE FUNCTION app.decision_policy_guard();

CREATE FUNCTION app.decision_policy_recorded() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.state = OLD.state AND NEW.sha256 = OLD.sha256 THEN
      RETURN NULL;
    END IF;
  END IF;
  INSERT INTO app.decision_policy_event (tenant_id, policy_key, version, from_state, to_state, sha256, actor, reason)
  VALUES (NEW.tenant_id, NEW.policy_key, NEW.version, CASE WHEN TG_OP = 'UPDATE' THEN OLD.state END, NEW.state, NEW.sha256,
          app.current_principal(), NEW.reason);
  RETURN NULL;
END
$$;
CREATE TRIGGER recorded AFTER INSERT OR UPDATE ON app.decision_policy_version
  FOR EACH ROW EXECUTE FUNCTION app.decision_policy_recorded();

CREATE FUNCTION app.decision_test_run_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
BEGIN
  NEW.run_by := app.decision_person('decision_policy.author');
  NEW.at := clock_timestamp();
  RETURN NEW;
END
$$;
CREATE TRIGGER guard BEFORE INSERT ON app.decision_policy_test_run FOR EACH ROW EXECUTE FUNCTION app.decision_test_run_guard();

-- ---- platform policies: written and published by operators, two different ones. ----------------------------------------------
CREATE TABLE ai.platform_policy_version (
  policy_key     text        NOT NULL CHECK (policy_key ~ '^[a-z][a-z0-9_.-]{2,79}$'),
  version        integer     NOT NULL,
  state          text        NOT NULL DEFAULT 'draft' CHECK (state IN ('draft', 'published', 'suspended', 'retired')),
  decision_type  text        NOT NULL,
  layer          text        NOT NULL CHECK (layer IN ('platform_mandatory', 'platform', 'jurisdiction')),
  document       jsonb       NOT NULL CHECK (octet_length(document::text) <= 64000),
  sha256         text        NOT NULL,
  effective_from timestamptz,
  effective_to   timestamptz,
  author         uuid        NOT NULL,
  operator       uuid        NOT NULL, -- who made the latest change
  reason         text        NOT NULL CHECK (length(btrim(reason)) >= 10),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (policy_key, version)
);

CREATE FUNCTION ai.platform_policy_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('decision_policy:platform', 0));
  NEW.updated_at := now();
  IF TG_OP = 'INSERT' THEN
    NEW.version := 1 + coalesce((SELECT max(v.version) FROM ai.platform_policy_version v WHERE v.policy_key = NEW.policy_key), 0);
    NEW.state := 'draft';
    NEW.author := NEW.operator;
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
  IF OLD.state = 'draft' AND NEW.state = 'published' THEN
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
    -- the acting operator goes on the predecessor too: operator_write authenticates whoever the row names
    UPDATE ai.platform_policy_version v SET effective_to = NEW.effective_from, operator = NEW.operator
     WHERE v.policy_key = OLD.policy_key AND v.version <> OLD.version AND v.state IN ('published', 'suspended')
       AND (v.effective_to IS NULL OR v.effective_to > NEW.effective_from);
    RETURN NEW;
  END IF;
  IF NOT ((OLD.state = 'published' AND NEW.state = 'suspended') OR (OLD.state = 'suspended' AND NEW.state = 'published'
          AND NEW.operator <> OLD.operator) OR (OLD.state IN ('draft', 'published', 'suspended') AND NEW.state = 'retired')) THEN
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
CREATE TRIGGER operator_write BEFORE INSERT OR UPDATE ON ai.platform_policy_version FOR EACH ROW EXECUTE FUNCTION ai.operator_write();
CREATE TRIGGER platform_guard BEFORE INSERT OR UPDATE ON ai.platform_policy_version FOR EACH ROW EXECUTE FUNCTION ai.platform_policy_guard();
CREATE TRIGGER record_change AFTER INSERT OR UPDATE ON ai.platform_policy_version FOR EACH ROW EXECUTE FUNCTION ai.record_change();
CREATE TRIGGER never_removed BEFORE DELETE ON ai.platform_policy_version FOR EACH ROW EXECUTE FUNCTION ai.never_changed();
REVOKE ALL ON ai.platform_policy_version FROM PUBLIC;
GRANT SELECT ON ai.platform_policy_version TO mr_app, mr_platform;
GRANT INSERT, UPDATE ON ai.platform_policy_version TO mr_platform;

-- ---- decisions ------------------------------------------------------------------------------------------------------------
CREATE TABLE app.decision_record (
  tenant_id       uuid        NOT NULL REFERENCES platform.tenant (id),
  id              uuid        NOT NULL DEFAULT gen_random_uuid(),
  idempotency_key text        NOT NULL CHECK (idempotency_key ~ '^[A-Za-z0-9_.:-]{8,200}$'),
  fingerprint     text        NOT NULL CHECK (fingerprint ~ '^[0-9a-f]{64}$'),
  decision_type   text        NOT NULL,
  subject_type    text        NOT NULL CHECK (subject_type ~ '^[a-z_]{2,40}$'),
  subject_id      text        NOT NULL CHECK (subject_id ~ '^[A-Za-z0-9._:/#-]{1,100}$'),
  receipt_id      uuid, -- the message it came from, so that erasing the message erases the facts
  outcome         text        NOT NULL CHECK (outcome IN ('APPROVED_BY_POLICY', 'REJECTED_BY_POLICY', 'CONDITIONALLY_ELIGIBLE',
                    'REQUIRES_ADDITIONAL_EVIDENCE', 'REQUIRES_HUMAN_REVIEW', 'INDETERMINATE', 'NOT_APPLICABLE', 'POLICY_CONFLICT',
                    'POLICY_UNAVAILABLE', 'EVALUATION_ERROR')),
  reason_codes    text[]      NOT NULL,
  conditions      text[]      NOT NULL,
  policies        jsonb       NOT NULL, -- owner, key, version, sha256 of every policy considered
  context         jsonb       NOT NULL,
  facts           jsonb       NOT NULL,
  facts_sha256    text        NOT NULL,
  trace           jsonb       NOT NULL, -- rule ids and fact names; no fact values
  engine_version  text        NOT NULL,
  environment     jsonb       NOT NULL,
  requested_by    uuid        NOT NULL,
  correlation_id  uuid        NOT NULL,
  causation_id    uuid,
  evaluated_at    timestamptz NOT NULL,
  record_sha256   text        NOT NULL,
  PRIMARY KEY (tenant_id, id),
  UNIQUE (tenant_id, idempotency_key)
);
CREATE INDEX decision_record_recent ON app.decision_record (tenant_id, decision_type, evaluated_at DESC);
CREATE INDEX decision_record_receipt ON app.decision_record (tenant_id, receipt_id) WHERE receipt_id IS NOT NULL;

-- What the record hashes. The facts enter by their own digest, so that erasing them leaves the record checkable.
CREATE FUNCTION app.decision_digest(r app.decision_record) RETURNS text LANGUAGE sql STABLE SET search_path = pg_catalog
AS $$
  SELECT encode(sha256(convert_to(jsonb_build_array(r.fingerprint, r.decision_type, r.subject_type, r.subject_id, r.outcome,
    r.reason_codes, r.conditions, r.policies, r.facts_sha256, r.trace, r.engine_version, r.requested_by,
    extract(epoch FROM r.evaluated_at))::text, 'UTF8')), 'hex')
$$;

CREATE FUNCTION app.decision_record_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
DECLARE
  p       jsonb;
  emptied app.decision_record;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'decision: a record is never removed' USING ERRCODE = '55000';
  END IF;
  IF TG_OP = 'UPDATE' THEN
    -- The one change: the facts are emptied when their message is erased.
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
  -- Every version named must be this workspace's or the platform's, in force now, with that text.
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
  NEW.facts_sha256 := encode(sha256(convert_to(NEW.facts::text, 'UTF8')), 'hex');
  NEW.record_sha256 := app.decision_digest(NEW);
  RETURN NEW;
END
$$;
CREATE TRIGGER guard BEFORE INSERT OR UPDATE OR DELETE ON app.decision_record
  FOR EACH ROW EXECUTE FUNCTION app.decision_record_guard();

-- Named to run after the guard. Takes the per-message lock erasure takes, and refuses a message whose content is gone.
CREATE TRIGGER with_content BEFORE INSERT ON app.decision_record
  FOR EACH ROW WHEN (NEW.receipt_id IS NOT NULL) EXECUTE FUNCTION app.require_content();

CREATE FUNCTION app.decision_facts_erased() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('receipt_erasure:' || OLD.tenant_id::text || ':' || OLD.id::text, 0));
  UPDATE app.decision_record SET facts = '[]'::jsonb WHERE tenant_id = OLD.tenant_id AND receipt_id = OLD.id;
  RETURN NULL;
END
$$;
CREATE TRIGGER decision_erased AFTER UPDATE OF body ON app.inbound_receipt
  FOR EACH ROW WHEN (OLD.body IS NOT NULL AND NEW.body IS NULL) EXECUTE FUNCTION app.decision_facts_erased();

-- ---- isolation ------------------------------------------------------------------------------------------------------------
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['decision_policy_version', 'decision_policy_event', 'decision_policy_test_run', 'decision_record'] LOOP
    EXECUTE format('ALTER TABLE app.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE app.%I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON app.%I TO mr_app USING (tenant_id = app.current_tenant()) WITH CHECK (tenant_id = app.current_tenant())', t);
    EXECUTE format('REVOKE ALL ON app.%I FROM PUBLIC', t);
  END LOOP;
END $$;
GRANT SELECT, INSERT ON app.decision_policy_version, app.decision_policy_event, app.decision_policy_test_run, app.decision_record TO mr_app;
GRANT UPDATE ON app.decision_policy_version TO mr_app;
-- Erasing a message runs the trigger above as whoever erased it. The guard writes the row, so the grant can only empty.
GRANT UPDATE (facts) ON app.decision_record TO mr_app, mr_platform, mr_maintenance;
GRANT SELECT (tenant_id, receipt_id) ON app.decision_record TO mr_platform, mr_maintenance;
GRANT SELECT (outcome, evaluated_at) ON app.decision_record TO mr_maintenance;
CREATE POLICY erases ON app.decision_record TO mr_platform, mr_maintenance USING (true) WITH CHECK (true);

COMMIT;
