-- migration: 003_case_history
-- domain: agent-runtime
-- purpose: a version of the support agent that may also read earlier approved replies; a handoff for a run that was never
--   admitted; due time and assignment of handoffs
-- compatibility: expand
-- recovery: forward-only: ai-admin set-agent support_reply 1 ACTIVE "why" returns to the first definition
-- tenant-impact: high
-- security-review: Phase 13; independent review pending
-- Requires agent-runtime 002. Applied as a superuser.

BEGIN;

-- The migration has no operator session, so the two operator checks are off for these two statements only.
ALTER TABLE ai.agent_version DISABLE TRIGGER operator_write;
ALTER TABLE ai.agent_version DISABLE TRIGGER record_change;
ALTER TABLE ai.agent DISABLE TRIGGER operator_write;
ALTER TABLE ai.agent DISABLE TRIGGER record_change;
INSERT INTO ai.agent_version (agent, version, purpose, tools, max_steps, max_duration_ms, reason)
SELECT 'support_reply', 2, 'support_reply',
       ARRAY['customer.context.read', 'case.history.read', 'knowledge.search', 'reply.propose'], 5, 120000,
       'adds earlier approved replies, written by the migration'
WHERE NOT EXISTS (SELECT 1 FROM ai.agent_version WHERE agent = 'support_reply' AND version >= 2);
-- Only where nobody has chosen another version.
UPDATE ai.agent SET version = 2, reason = 'adds earlier approved replies, written by the migration', updated_at = now()
WHERE agent = 'support_reply' AND version = 1 AND operator IS NULL
  -- never a version 2 that an operator wrote and has not switched to
  AND EXISTS (SELECT 1 FROM ai.agent_version WHERE agent = 'support_reply' AND version = 2 AND operator IS NULL);
ALTER TABLE ai.agent_version ENABLE TRIGGER operator_write;
ALTER TABLE ai.agent_version ENABLE TRIGGER record_change;
ALTER TABLE ai.agent ENABLE TRIGGER operator_write;
ALTER TABLE ai.agent ENABLE TRIGGER record_change;

-- ---- handoffs: also for a run that was never admitted, with a due time and an assignee ---------------------------------------
-- A refused run has no run row, so a handoff belongs to the task.
ALTER TABLE app.agent_handoff DROP CONSTRAINT agent_handoff_tenant_id_task_id_fkey;
ALTER TABLE app.agent_handoff ADD CONSTRAINT agent_handoff_task FOREIGN KEY (tenant_id, task_id) REFERENCES app.ai_task (tenant_id, id);
ALTER TABLE app.agent_handoff ADD COLUMN due_at timestamptz, ADD COLUMN assigned_to uuid;
-- NULL: no due time. The workspace chooses; there is no default.
ALTER TABLE app.agent_policy ADD COLUMN handoff_due_minutes integer CHECK (handoff_due_minutes >= 1);

CREATE OR REPLACE FUNCTION app.agent_handoff_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF pg_trigger_depth() < 2 THEN
      RAISE EXCEPTION 'handoff: opened only by a run ending' USING ERRCODE = '42501';
    END IF;
    NEW.assigned_to := NULL;
    NEW.due_at := (SELECT now() + make_interval(mins => p.handoff_due_minutes) FROM app.agent_policy p WHERE p.tenant_id = NEW.tenant_id);
    RETURN NEW;
  END IF;
  IF app.current_principal() IS NULL THEN
    RAISE EXCEPTION 'authorization denied: a handoff is worked by a person' USING ERRCODE = '42501';
  END IF;
  PERFORM app.require('ai.review');
  IF NEW.task_id <> OLD.task_id OR NEW.receipt_id <> OLD.receipt_id OR NEW.reason <> OLD.reason OR NEW.run_state <> OLD.run_state THEN
    RAISE EXCEPTION 'handoff: what was handed over is not rewritten' USING ERRCODE = '55000';
  END IF;
  IF NEW.state = OLD.state AND OLD.state <> 'resolved' THEN -- assignment and due time only
    IF NEW.assigned_to IS DISTINCT FROM OLD.assigned_to THEN
      -- taking it for oneself is review work; giving it to or taking it from someone else is not
      IF coalesce(NEW.assigned_to, OLD.assigned_to) <> app.current_principal()
         OR coalesce(OLD.assigned_to, app.current_principal()) <> app.current_principal() THEN
        PERFORM app.require('ai.administer');
      END IF;
      IF NEW.assigned_to IS NOT NULL AND NOT EXISTS (SELECT 1 FROM app.membership m
           WHERE m.tenant_id = NEW.tenant_id AND m.principal_id = NEW.assigned_to AND m.status = 'active') THEN
        RAISE EXCEPTION 'handoff: not a member of this workspace' USING ERRCODE = '23514';
      END IF;
    END IF;
    NEW.claimed_by := OLD.claimed_by;
    NEW.claimed_at := OLD.claimed_at;
    NEW.resolution := OLD.resolution;
    NEW.resolved_at := OLD.resolved_at;
    RETURN NEW;
  END IF;
  NEW.assigned_to := OLD.assigned_to;
  NEW.due_at := OLD.due_at;
  IF OLD.state = 'open' AND NEW.state = 'claimed' THEN
    NEW.claimed_by := app.current_principal();
    NEW.claimed_at := now();
    NEW.resolution := NULL;
  ELSIF OLD.state = 'claimed' AND NEW.state = 'resolved' THEN
    IF OLD.claimed_by <> app.current_principal() THEN
      PERFORM app.require('ai.administer');
    END IF;
    IF NEW.resolution IS NULL THEN
      RAISE EXCEPTION 'handoff: say what was done' USING ERRCODE = '23514';
    END IF;
    NEW.claimed_by := OLD.claimed_by;
    NEW.resolved_at := now();
  ELSE
    RAISE EXCEPTION 'handoff: % cannot become %', OLD.state, NEW.state USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END
$$;

CREATE FUNCTION app.agent_refusal_hands_off() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
BEGIN
  INSERT INTO app.agent_handoff (tenant_id, task_id, receipt_id, reason, run_state)
  VALUES (NEW.tenant_id, NEW.id, NEW.receipt_id, NEW.outcome, 'failed')
  ON CONFLICT (tenant_id, task_id) DO NOTHING;
  RETURN NULL;
END
$$;
CREATE TRIGGER agent_refusal_hands_off AFTER UPDATE OF status ON app.ai_task
  FOR EACH ROW WHEN (NEW.task = 'agent_reply' AND NEW.status = 'failed'
    AND NEW.outcome IN ('agent_disabled', 'agent_busy', 'agent_rate_limit'))
  EXECUTE FUNCTION app.agent_refusal_hands_off();

COMMIT;
