-- migration: 005_attempt_price
-- domain: BC-07 ai-runtime
-- purpose: an attempt keeps the price it was costed with, and a model's price cannot change under the same version name
-- compatibility: expand
-- recovery: reversible: restore app.ai_attempt_guard from 001, drop the price_versioned trigger and the three columns
-- tenant-impact: low
-- security-review: Phase 12 forensic finding F3; independent review pending
-- Requires ai-runtime 004. Applied as a superuser; the replaced function keeps its owner. Attempts made before this have no price.

BEGIN;

ALTER TABLE app.ai_attempt ADD COLUMN pricing_version text,
  ADD COLUMN input_micros_per_mtok bigint CHECK (input_micros_per_mtok >= 0),
  ADD COLUMN output_micros_per_mtok bigint CHECK (output_micros_per_mtok >= 0);

CREATE FUNCTION ai.price_is_versioned() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
BEGIN
  IF (NEW.input_micros_per_mtok, NEW.output_micros_per_mtok) IS DISTINCT FROM (OLD.input_micros_per_mtok, OLD.output_micros_per_mtok)
     AND NEW.pricing_version IS NOT DISTINCT FROM OLD.pricing_version THEN
    RAISE EXCEPTION 'model: a new price needs a new pricing version' USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER price_versioned BEFORE UPDATE ON ai.model FOR EACH ROW EXECUTE FUNCTION ai.price_is_versioned();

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
  IF NOT EXISTS (SELECT 1 FROM ai.model m WHERE m.id = NEW.model AND m.state = 'ACTIVE' AND m.provider = ANY (p.providers)) THEN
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
