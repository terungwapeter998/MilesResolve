-- migration: 009_quota_spend_capability
-- domain: BC-07 ai-runtime
-- purpose: an optional daily request quota per workspace; a record of what evaluations and probes spend; which declared
--   capabilities have evidence; a route may only name registered models
-- compatibility: expand
-- recovery: reversible: restore app.ai_attempt_guard from 006, drop the view, table, trigger and column
-- tenant-impact: low
-- security-review: Phase 12 gates G09, G23, G26, G31; independent review pending
-- Requires ai-runtime 008. Applied as a superuser.

BEGIN;

ALTER TABLE app.ai_policy ADD COLUMN max_requests_per_day integer CHECK (max_requests_per_day BETWEEN 0 AND 100000); -- NULL: no quota

CREATE FUNCTION ai.route_registered() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM unnest(NEW.models) u(id) WHERE NOT EXISTS (SELECT 1 FROM ai.model m WHERE m.id = u.id)) THEN
    RAISE EXCEPTION 'route: names a model that is not registered' USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER registered BEFORE INSERT ON ai.route FOR EACH ROW EXECUTE FUNCTION ai.route_registered();

-- Platform spend: real, billed requests that belong to no workspace.
CREATE TABLE ai.evaluation_spend (
  id            bigint      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  model         text        NOT NULL REFERENCES ai.model (id),
  task          text        NOT NULL CHECK (length(task) <= 40),
  purpose       text        NOT NULL CHECK (purpose IN ('evaluation', 'probe')),
  requests      integer     NOT NULL CHECK (requests >= 1),
  input_tokens  bigint      NOT NULL CHECK (input_tokens >= 0),
  output_tokens bigint      NOT NULL CHECK (output_tokens >= 0),
  cost_micros   bigint      NOT NULL CHECK (cost_micros >= 0),
  unreported    integer     NOT NULL CHECK (unreported >= 0), -- requests whose usage the provider did not give
  operator      uuid        NOT NULL,
  at            timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER operator_write BEFORE INSERT ON ai.evaluation_spend FOR EACH ROW EXECUTE FUNCTION ai.operator_write();
CREATE TRIGGER never_rewritten BEFORE UPDATE OR DELETE ON ai.evaluation_spend FOR EACH ROW EXECUTE FUNCTION ai.never_changed();
GRANT SELECT, INSERT ON ai.evaluation_spend TO mr_platform;

-- Declared is what somebody typed; verified is what a passed evaluation exercised. No evaluation exercises tools.
CREATE VIEW ai.model_capability AS
  SELECT m.id AS model, c.capability,
         c.capability IN ('text', 'structured_output') AND EXISTS (SELECT 1 FROM ai.evaluation e WHERE e.model = m.id AND e.passed) AS verified
  FROM ai.model m CROSS JOIN LATERAL unnest(m.capabilities) AS c(capability);
GRANT SELECT ON ai.model_capability TO mr_app, mr_platform;

CREATE OR REPLACE FUNCTION app.ai_attempt_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
DECLARE
  p     app.ai_policy;
  spent bigint;
BEGIN
  IF app.current_principal() IS NOT NULL THEN
    RAISE EXCEPTION 'authorization denied: model requests are made by the system' USING ERRCODE = '42501';
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF OLD.outcome IS NOT NULL OR NEW.tenant_id <> OLD.tenant_id OR NEW.task_id <> OLD.task_id OR NEW.model <> OLD.model
       OR NEW.reserved_micros <> OLD.reserved_micros OR NEW.started_at <> OLD.started_at
       OR NEW.pricing_version IS DISTINCT FROM OLD.pricing_version
       OR NEW.input_micros_per_mtok IS DISTINCT FROM OLD.input_micros_per_mtok
       OR NEW.output_micros_per_mtok IS DISTINCT FROM OLD.output_micros_per_mtok THEN
      RAISE EXCEPTION 'attempt: settled once' USING ERRCODE = '55000';
    END IF;
    RETURN NEW;
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('ai_budget:' || NEW.tenant_id::text, 0));
  SELECT * INTO p FROM app.ai_policy WHERE tenant_id = NEW.tenant_id;
  IF NOT coalesce(p.enabled, false) THEN
    RAISE EXCEPTION 'ai_disabled' USING ERRCODE = '55000';
  END IF;
  -- Checked again here, as late as possible: the model was chosen a moment or several tries ago.
  IF NOT EXISTS (
    SELECT 1 FROM ai.model m JOIN ai.provider v ON v.id = m.provider
    WHERE m.id = NEW.model AND m.state = 'ACTIVE' AND v.state = 'ACTIVE' AND m.provider = ANY (p.providers)
      AND (p.max_retention_days IS NULL OR coalesce(m.retention_days <= p.max_retention_days, false))
      AND (cardinality(p.regions) = 0 OR coalesce(m.region = ANY (p.regions), false))
      AND coalesce((SELECT array_position(ARRAY['public', 'personal', 'sensitive'], t.routing ->> 'classification') FROM app.ai_task t
                    WHERE t.tenant_id = NEW.tenant_id AND t.id = NEW.task_id), 3)
          <= least(array_position(ARRAY['public', 'personal', 'sensitive'], p.max_classification),
                   array_position(ARRAY['public', 'personal', 'sensitive'], m.max_classification))
  ) THEN
    RAISE EXCEPTION 'model_not_allowed' USING ERRCODE = '55000';
  END IF;
  SELECT coalesce(sum(coalesce(a.cost_micros, a.reserved_micros)), 0) INTO spent FROM app.ai_attempt a
    WHERE a.tenant_id = NEW.tenant_id AND a.started_at >= date_trunc('month', now());
  IF NEW.reserved_micros > p.max_request_micros OR spent + NEW.reserved_micros > p.monthly_budget_micros THEN
    RAISE EXCEPTION 'budget_exceeded' USING ERRCODE = '55000';
  END IF;
  IF (SELECT count(*) FROM app.ai_attempt a WHERE a.tenant_id = NEW.tenant_id AND a.outcome IS NULL
        AND a.started_at > now() - interval '5 minutes') >= p.max_concurrent THEN
    RAISE EXCEPTION 'concurrency_limit' USING ERRCODE = '55000';
  END IF;
  IF p.max_requests_per_day IS NOT NULL AND (SELECT count(*) FROM app.ai_attempt a WHERE a.tenant_id = NEW.tenant_id
        AND a.started_at > now() - interval '1 day') >= p.max_requests_per_day THEN
    RAISE EXCEPTION 'quota_exceeded' USING ERRCODE = '55000';
  END IF;
  NEW.started_at := now();
  NEW.outcome := NULL;
  NEW.cost_micros := NULL;
  -- what this attempt is costed with, whatever the registry says later
  SELECT m.pricing_version, m.input_micros_per_mtok, m.output_micros_per_mtok
    INTO NEW.pricing_version, NEW.input_micros_per_mtok, NEW.output_micros_per_mtok FROM ai.model m WHERE m.id = NEW.model;
  RETURN NEW;
END
$$;

COMMIT;
