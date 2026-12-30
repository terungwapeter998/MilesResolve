-- Phase 12. Platform, provider and model spend limits; request counts per provider; invoice comparisons; cancelling a
-- queued task. Expands only. Counting starts when this is applied: earlier requests are not back-filled.
-- Recovery: drop the trigger app.ai_attempt.spend to stop counting and enforcing; restore app.ai_task_guard from 002.

-- Running totals, so that a limit over all workspaces needs no query that reads across them.
CREATE TABLE ai.spend (
  scope  text    NOT NULL CHECK (scope ~ '^(platform|provider:[a-z]{2,20}|model:.{1,120})$'),
  month  date    NOT NULL,
  micros bigint  NOT NULL DEFAULT 0 CHECK (micros >= 0),
  PRIMARY KEY (scope, month)
);
CREATE TABLE ai.provider_hour (
  provider text        NOT NULL,
  hour     timestamptz NOT NULL,
  outcome  text        NOT NULL,
  requests integer     NOT NULL DEFAULT 0,
  PRIMARY KEY (provider, hour, outcome)
);
-- NULL is "no limit". A limit is changed, never deleted.
CREATE TABLE ai.spend_limit (
  scope          text        PRIMARY KEY CHECK (scope ~ '^(platform|provider:[a-z]{2,20}|model:.{1,120})$'),
  monthly_micros bigint      CHECK (monthly_micros >= 0),
  reason         text        NOT NULL CHECK (length(btrim(reason)) >= 10),
  operator       uuid        NOT NULL,
  updated_at     timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE ai.reconciliation (
  id              bigint      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  provider        text        NOT NULL,
  month           date        NOT NULL,
  invoice_micros  bigint      NOT NULL CHECK (invoice_micros >= 0),
  recorded_micros bigint      NOT NULL CHECK (recorded_micros >= 0),
  note            text        NOT NULL CHECK (length(btrim(note)) >= 10),
  operator        uuid        NOT NULL,
  at              timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER operator_write BEFORE INSERT OR UPDATE ON ai.spend_limit FOR EACH ROW EXECUTE FUNCTION ai.operator_write();
CREATE TRIGGER record_change AFTER INSERT OR UPDATE ON ai.spend_limit FOR EACH ROW EXECUTE FUNCTION ai.record_change();
CREATE TRIGGER never_removed BEFORE DELETE ON ai.spend_limit FOR EACH ROW EXECUTE FUNCTION ai.never_changed();
CREATE TRIGGER operator_write BEFORE INSERT ON ai.reconciliation FOR EACH ROW EXECUTE FUNCTION ai.operator_write();
CREATE TRIGGER never_rewritten BEFORE UPDATE OR DELETE ON ai.reconciliation FOR EACH ROW EXECUTE FUNCTION ai.never_changed();
GRANT SELECT ON ai.spend, ai.provider_hour, ai.reconciliation TO mr_platform;
GRANT SELECT ON ai.spend_limit TO mr_platform;
GRANT INSERT, UPDATE ON ai.spend_limit TO mr_platform;
GRANT INSERT ON ai.reconciliation TO mr_platform;

-- Runs as its owner: the application may cause these totals to move but cannot write or read them.
-- The upsert locks the row until commit, so two requests cannot both take the last of a limit. Scopes are always taken in
-- the same order, which is what keeps this from deadlocking.
CREATE FUNCTION app.ai_attempt_count() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog
AS $$
DECLARE
  maker   text := split_part(NEW.model, ':', 1);
  scope_  text;
  total   bigint;
  ceiling bigint;
  change  bigint;
  month_  date := date_trunc('month', NEW.started_at)::date;
BEGIN
  IF TG_OP = 'INSERT' THEN
    change := NEW.reserved_micros;
  ELSIF OLD.outcome IS NULL AND NEW.outcome IS NOT NULL THEN
    change := NEW.cost_micros - NEW.reserved_micros;
    INSERT INTO ai.provider_hour AS h (provider, hour, outcome, requests)
      VALUES (maker, date_trunc('hour', now()), NEW.outcome, 1)
      ON CONFLICT (provider, hour, outcome) DO UPDATE SET requests = h.requests + 1;
  ELSE
    RETURN NULL;
  END IF;
  FOREACH scope_ IN ARRAY ARRAY['platform', 'provider:' || maker, 'model:' || NEW.model] LOOP
    INSERT INTO ai.spend AS s (scope, month, micros) VALUES (scope_, month_, greatest(change, 0))
      ON CONFLICT (scope, month) DO UPDATE SET micros = greatest(s.micros + change, 0) RETURNING s.micros INTO total;
    IF TG_OP = 'INSERT' THEN
      SELECT l.monthly_micros INTO ceiling FROM ai.spend_limit l WHERE l.scope = scope_;
      IF ceiling IS NOT NULL AND total > ceiling THEN
        RAISE EXCEPTION 'spend_limit' USING ERRCODE = '55000';
      END IF;
    END IF;
  END LOOP;
  RETURN NULL;
END
$$;
REVOKE ALL ON FUNCTION app.ai_attempt_count() FROM PUBLIC;
CREATE TRIGGER spend AFTER INSERT OR UPDATE ON app.ai_attempt FOR EACH ROW EXECUTE FUNCTION app.ai_attempt_count();

-- A person may take back a task that has not started.
CREATE OR REPLACE FUNCTION app.ai_task_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND app.current_principal() IS NOT NULL THEN
    PERFORM app.require('ai.use');
    IF NOT (OLD.status = 'queued' AND NEW.status = 'denied' AND NEW.outcome = 'cancelled'
            AND NEW.tenant_id = OLD.tenant_id AND NEW.task = OLD.task AND NEW.receipt_id = OLD.receipt_id
            AND NEW.generation = OLD.generation AND NEW.requested_by IS NOT DISTINCT FROM OLD.requested_by
            AND NEW.routing = OLD.routing) THEN
      RAISE EXCEPTION 'authorization denied: a task is run by the system' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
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
