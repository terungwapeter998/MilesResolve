-- migration: 011_two_person_publication
-- domain: BC-07 ai-runtime
-- purpose: optional two-person approval for publishing models, routes and prompts: one operator proposes exactly what is to be
--   published, a different one writes it. Off until an operator switches it on.
-- compatibility: expand
-- recovery: reversible: drop the two_person triggers, functions and the two tables
-- tenant-impact: low
-- security-review: independent review pending
-- Requires ai-runtime 010. Applied as a superuser.
-- The approval is the publishing statement itself: the database accepts it only when a pending proposal by another operator has
-- the same content, and marks that proposal used in the same transaction. Turning things off never needs two people.

BEGIN;

CREATE TABLE ai.two_person (
  id         boolean     PRIMARY KEY DEFAULT true CHECK (id), -- one row
  required   boolean     NOT NULL,
  reason     text        NOT NULL CHECK (length(btrim(reason)) >= 10),
  operator   uuid,       -- empty only for the row this migration writes
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO ai.two_person (required, reason) VALUES (false, 'off until an operator switches it on');

CREATE TABLE ai.publication_proposal (
  id          bigint      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  kind        text        NOT NULL CHECK (kind IN ('model', 'route', 'prompt', 'agent_version', 'two_person')),
  content     jsonb       NOT NULL CHECK (octet_length(content::text) <= 32000),
  reason      text        NOT NULL CHECK (length(btrim(reason)) >= 10),
  proposed_by uuid        NOT NULL,
  proposed_at timestamptz NOT NULL DEFAULT now(),
  state       text        NOT NULL DEFAULT 'pending' CHECK (state IN ('pending', 'approved', 'rejected')),
  decided_by  uuid,
  decided_at  timestamptz,
  CHECK (state <> 'approved' OR decided_by IS DISTINCT FROM proposed_by)
);

CREATE FUNCTION ai.publication_proposal_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM events.authenticate_operator(NEW.proposed_by);
    NEW.state := 'pending';
    NEW.decided_by := NULL;
    NEW.decided_at := NULL;
    NEW.proposed_at := now();
    RETURN NEW;
  END IF;
  IF OLD.state <> 'pending' OR NEW.state = 'pending' OR NEW.kind <> OLD.kind OR NEW.content <> OLD.content
     OR NEW.reason <> OLD.reason OR NEW.proposed_by <> OLD.proposed_by OR NEW.proposed_at <> OLD.proposed_at THEN
    RAISE EXCEPTION 'proposal: decided once, and not rewritten' USING ERRCODE = '55000';
  END IF;
  -- Approved only from inside the statement that publishes it.
  IF NEW.state = 'approved' AND pg_trigger_depth() < 2 THEN
    RAISE EXCEPTION 'proposal: approving is publishing what was proposed' USING ERRCODE = '42501';
  END IF;
  PERFORM events.authenticate_operator(NEW.decided_by);
  NEW.decided_at := now();
  RETURN NEW;
END
$$;
CREATE TRIGGER guard BEFORE INSERT OR UPDATE ON ai.publication_proposal FOR EACH ROW EXECUTE FUNCTION ai.publication_proposal_guard();
CREATE TRIGGER never_removed BEFORE DELETE ON ai.publication_proposal FOR EACH ROW EXECUTE FUNCTION ai.never_changed();

CREATE FUNCTION ai.use_approval(p_kind text, p_content jsonb, p_approver uuid) RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
DECLARE
  proposal bigint;
BEGIN
  IF NOT coalesce((SELECT t.required FROM ai.two_person t), true) THEN
    RETURN;
  END IF;
  SELECT p.id INTO proposal FROM ai.publication_proposal p
  WHERE p.kind = p_kind AND p.state = 'pending' AND p.proposed_by IS DISTINCT FROM p_approver
    AND jsonb_strip_nulls(p.content) = jsonb_strip_nulls(p_content)
  ORDER BY p.id LIMIT 1 FOR UPDATE;
  IF proposal IS NULL THEN
    RAISE EXCEPTION 'two_person: another operator must propose exactly this first' USING ERRCODE = '55000';
  END IF;
  UPDATE ai.publication_proposal SET state = 'approved', decided_by = p_approver WHERE id = proposal;
END
$$;

-- What of a model is approved. The command line builds its proposals with this same function, so the two cannot differ.
CREATE FUNCTION ai.model_config(m ai.model) RETURNS jsonb LANGUAGE sql STABLE SET search_path = pg_catalog
AS $$
  SELECT jsonb_build_object('id', m.id, 'state', m.state, 'capabilities', m.capabilities, 'max_output_tokens', m.max_output_tokens,
    'timeout_ms', m.timeout_ms, 'input_micros_per_mtok', m.input_micros_per_mtok,
    'output_micros_per_mtok', m.output_micros_per_mtok, 'pricing_version', m.pricing_version, 'retention_days', m.retention_days,
    'region', m.region, 'max_classification', m.max_classification, 'max_input_tokens', m.max_input_tokens)
$$;

CREATE FUNCTION ai.two_person_publish() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
BEGIN
  IF TG_TABLE_NAME = 'prompt' THEN
    PERFORM ai.use_approval('prompt', jsonb_build_object('task', NEW.task, 'version', NEW.version, 'system', NEW.system), NEW.operator);
  ELSIF TG_TABLE_NAME = 'route' THEN -- the version number is not part of what is approved: it is taken when written
    PERFORM ai.use_approval('route', jsonb_build_object('task', NEW.task, 'prompt_version', NEW.prompt_version, 'models', NEW.models),
      NEW.operator);
  ELSIF TG_TABLE_NAME = 'model' THEN
    -- Only what puts a model into use, or changes one that is in use.
    IF NEW.state IN ('APPROVED', 'ACTIVE')
       AND (ai.model_config(NEW) IS DISTINCT FROM ai.model_config(OLD)) THEN
      PERFORM ai.use_approval('model', ai.model_config(NEW), NEW.operator);
    END IF;
  ELSIF TG_TABLE_NAME = 'two_person' THEN
    IF OLD.required AND NOT NEW.required THEN
      PERFORM ai.use_approval('two_person', jsonb_build_object('required', false), NEW.operator);
    END IF;
    NEW.updated_at := now();
  END IF;
  RETURN NEW;
END
$$;
-- "two_person" sorts after operator_write, so the operator has been authenticated by the time this runs.
CREATE TRIGGER two_person BEFORE INSERT ON ai.prompt FOR EACH ROW EXECUTE FUNCTION ai.two_person_publish();
CREATE TRIGGER two_person BEFORE INSERT ON ai.route FOR EACH ROW EXECUTE FUNCTION ai.two_person_publish();
CREATE TRIGGER two_person BEFORE UPDATE ON ai.model FOR EACH ROW EXECUTE FUNCTION ai.two_person_publish();
CREATE TRIGGER operator_write BEFORE UPDATE ON ai.two_person FOR EACH ROW EXECUTE FUNCTION ai.operator_write();
CREATE TRIGGER two_person BEFORE UPDATE ON ai.two_person FOR EACH ROW EXECUTE FUNCTION ai.two_person_publish();
CREATE TRIGGER record_change AFTER UPDATE ON ai.two_person FOR EACH ROW EXECUTE FUNCTION ai.record_change();
CREATE TRIGGER never_removed BEFORE DELETE ON ai.two_person FOR EACH ROW EXECUTE FUNCTION ai.never_changed();

GRANT SELECT, UPDATE ON ai.two_person TO mr_platform;
GRANT SELECT, INSERT, UPDATE ON ai.publication_proposal TO mr_platform;

COMMIT;
