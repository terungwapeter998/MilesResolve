-- migration: 006_provider_registry
-- domain: BC-07 ai-runtime
-- purpose: a registry of providers that an operator can turn off as a whole, and a last check of the tenant's rules before
--   each request
-- compatibility: expand
-- recovery: reversible: restore app.ai_attempt_guard from 005 and drop ai.provider
-- tenant-impact: high
-- security-review: Phase 12 forensic findings F5 and F9; independent review pending
-- dynamic-sql-reviewed: none
-- Requires ai-runtime 005. Applied as a superuser; the replaced function keeps its owner.
-- A provider with a model already ACTIVE stays usable. Any other starts REGISTERED, which receives nothing.

BEGIN;

CREATE TABLE ai.provider (
  id         text        PRIMARY KEY CHECK (id IN ('openai', 'anthropic', 'gemini')),
  state      text        NOT NULL DEFAULT 'REGISTERED' CHECK (state IN ('REGISTERED', 'ACTIVE', 'DISABLED', 'RETIRED')),
  reason     text        NOT NULL CHECK (length(btrim(reason)) >= 10),
  operator   uuid,       -- empty only for the rows this migration writes
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO ai.provider (id, state, reason)
SELECT p.id, CASE WHEN EXISTS (SELECT 1 FROM ai.model m WHERE m.provider = p.id AND m.state = 'ACTIVE') THEN 'ACTIVE' ELSE 'REGISTERED' END,
       'written when the registry was created'
FROM unnest(ARRAY['openai', 'anthropic', 'gemini']) AS p(id);

CREATE FUNCTION ai.provider_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
BEGIN
  IF NEW.id <> OLD.id OR OLD.state = 'RETIRED' THEN
    RAISE EXCEPTION 'provider: retired is final, and another provider is another row' USING ERRCODE = '55000';
  END IF;
  IF NEW.state = 'REGISTERED' AND OLD.state <> 'REGISTERED' THEN
    RAISE EXCEPTION 'provider: it cannot become unused again; disable it' USING ERRCODE = '55000';
  END IF;
  IF NEW.state = 'ACTIVE' AND NOT EXISTS (SELECT 1 FROM ai.evaluation e JOIN ai.model m ON m.id = e.model
                                          WHERE m.provider = NEW.id AND e.passed) THEN
    RAISE EXCEPTION 'provider: activation needs a model of its own with a passed evaluation' USING ERRCODE = '55000';
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END
$$;
CREATE TRIGGER operator_write BEFORE UPDATE ON ai.provider FOR EACH ROW EXECUTE FUNCTION ai.operator_write();
CREATE TRIGGER provider_guard BEFORE UPDATE ON ai.provider FOR EACH ROW EXECUTE FUNCTION ai.provider_guard();
CREATE TRIGGER record_change AFTER UPDATE ON ai.provider FOR EACH ROW EXECUTE FUNCTION ai.record_change();
CREATE TRIGGER never_removed BEFORE DELETE ON ai.provider FOR EACH ROW EXECUTE FUNCTION ai.never_changed();
GRANT SELECT ON ai.provider TO mr_app, mr_platform;
GRANT UPDATE ON ai.provider TO mr_platform;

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
