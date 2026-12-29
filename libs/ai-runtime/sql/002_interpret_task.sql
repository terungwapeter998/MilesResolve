-- migration: 002_interpret_task
-- domain: BC-07 ai-runtime
-- purpose: the interpret task, its automatic switch, and a generation so that a message can be processed again
-- compatibility: expand
-- recovery: forward-only: once a second generation exists the old unique key cannot return; turn automatic_interpretation off
-- tenant-impact: high
-- security-review: Phase 10 slice 1 design; independent review pending
-- dynamic-sql-reviewed: none
-- index-lock-ack: ai_task is new in the previous migration and holds no production data
-- Requires ai-runtime 001. Applied as a superuser; the replaced function keeps its owner.

BEGIN;

ALTER TABLE ai.prompt DROP CONSTRAINT prompt_task_check;
ALTER TABLE ai.prompt ADD CONSTRAINT prompt_task_check CHECK (task IN ('triage', 'reply_draft', 'interpret'));
ALTER TABLE app.ai_task DROP CONSTRAINT ai_task_task_check;
ALTER TABLE app.ai_task ADD CONSTRAINT ai_task_task_check CHECK (task IN ('triage', 'reply_draft', 'interpret'));

ALTER TABLE app.ai_task ADD COLUMN generation integer NOT NULL DEFAULT 0 CHECK (generation >= 0);
ALTER TABLE app.ai_task DROP CONSTRAINT ai_task_tenant_id_task_receipt_id_key;
ALTER TABLE app.ai_task ADD CONSTRAINT ai_task_generation_key UNIQUE (tenant_id, task, receipt_id, generation);

ALTER TABLE app.ai_policy ADD COLUMN automatic_interpretation boolean NOT NULL DEFAULT false;

CREATE OR REPLACE FUNCTION app.ai_task_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND app.current_principal() IS NOT NULL THEN
    RAISE EXCEPTION 'authorization denied: a task is run by the system' USING ERRCODE = '42501';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF app.current_principal() IS NOT NULL THEN
      PERFORM app.require('ai.use');
    END IF;
    IF NEW.status <> 'queued' THEN
      RAISE EXCEPTION 'task: starts queued' USING ERRCODE = '55000';
    END IF;
    NEW.requested_by := app.current_principal();
  ELSIF NEW.tenant_id <> OLD.tenant_id OR NEW.task <> OLD.task OR NEW.receipt_id <> OLD.receipt_id
        OR NEW.generation <> OLD.generation OR OLD.status IN ('succeeded', 'failed', 'denied') THEN
    RAISE EXCEPTION 'task: a finished task is not reopened' USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END
$$;

COMMIT;
