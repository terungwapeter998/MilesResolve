-- migration: 008_state_transitions
-- domain: BC-07 ai-runtime
-- purpose: the states a model and a task may move between, enforced by the database
-- compatibility: expand
-- recovery: reversible: drop the two triggers and their functions
-- tenant-impact: low
-- security-review: Phase 12 forensic finding F13; independent review pending
-- Requires ai-runtime 007. These run beside the existing guards, which decide who may write.

BEGIN;

CREATE FUNCTION ai.model_transition() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
BEGIN
  IF NOT NEW.state = ANY (CASE OLD.state
       WHEN 'DISCOVERED' THEN ARRAY['CONFIGURED', 'DISABLED', 'REVOKED']
       WHEN 'CONFIGURED' THEN ARRAY['EVALUATING', 'APPROVED', 'DISABLED', 'REVOKED']
       WHEN 'EVALUATING' THEN ARRAY['CONFIGURED', 'APPROVED', 'DISABLED', 'REVOKED']
       WHEN 'APPROVED'   THEN ARRAY['ACTIVE', 'EVALUATING', 'DISABLED', 'DEPRECATED', 'REVOKED']
       WHEN 'ACTIVE'     THEN ARRAY['DEGRADED', 'DISABLED', 'DEPRECATED', 'REVOKED']
       WHEN 'DEGRADED'   THEN ARRAY['ACTIVE', 'DISABLED', 'DEPRECATED', 'REVOKED']
       -- not EVALUATING: from there APPROVED would skip the fresh-evidence check below
       WHEN 'DISABLED'   THEN ARRAY['APPROVED', 'REVOKED']
       WHEN 'DEPRECATED' THEN ARRAY['DISABLED', 'REVOKED']
       ELSE ARRAY[]::text[] -- REVOKED, and any state added without a line here, goes nowhere
     END) THEN
    RAISE EXCEPTION 'model: % cannot become %', OLD.state, NEW.state USING ERRCODE = '55000';
  END IF;
  -- Coming back from disabled needs evidence gathered since, not whatever passed before the trouble.
  IF OLD.state = 'DISABLED' AND NEW.state = 'APPROVED'
     AND NOT EXISTS (SELECT 1 FROM ai.evaluation e WHERE e.model = NEW.id AND e.passed AND e.at > OLD.updated_at) THEN
    RAISE EXCEPTION 'model: re-enabling needs an evaluation passed after it was disabled' USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER model_transition BEFORE UPDATE ON ai.model
  FOR EACH ROW WHEN (OLD.state IS DISTINCT FROM NEW.state) EXECUTE FUNCTION ai.model_transition();

-- A task is claimed before it is finished. Running to queued is a task that found no free slot.
CREATE FUNCTION app.ai_task_transition() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
BEGIN
  IF NOT (OLD.status = 'queued' AND NEW.status = 'running'
          OR OLD.status = 'running' AND NEW.status IN ('queued', 'succeeded', 'failed', 'denied')) THEN
    RAISE EXCEPTION 'task: % cannot become %', OLD.status, NEW.status USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER transition BEFORE UPDATE ON app.ai_task
  FOR EACH ROW WHEN (OLD.status IS DISTINCT FROM NEW.status) EXECUTE FUNCTION app.ai_task_transition();

COMMIT;
