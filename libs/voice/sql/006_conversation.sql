-- migration: 006_conversation
-- domain: voice
-- purpose: MR-VCE Phase 6. The conversation on a call, apart from the call itself: its state, the problems by category and
--   status, and for every reply where it came from. Never what was said.
-- compatibility: expand
-- recovery: forward-only: leave the media process without model keys and no conversation starts
-- tenant-impact: medium
-- security-review: not yet reviewed. Adds functions callable by mr_ingress.
-- Requires voice 005, ai-runtime 014, knowledge 005. Applied as a superuser. One transaction.

BEGIN;

SET ROLE mr_owner;
CREATE TABLE app.voice_conversation (
  tenant_id     uuid        NOT NULL,
  id            uuid        NOT NULL DEFAULT gen_random_uuid(),
  session_id    uuid        NOT NULL,
  agent_config  uuid        NOT NULL,
  agent_version integer     NOT NULL,
  state         text        NOT NULL DEFAULT 'waiting_for_customer' CHECK (state IN ('waiting_for_customer', 'processing',
                  'delivering', 'interrupted', 'escalation_required', 'completed', 'failed')),
  state_version integer     NOT NULL DEFAULT 1,
  turns         integer     NOT NULL DEFAULT 0,
  problems      jsonb       NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(problems) = 'array' AND octet_length(problems::text) <= 2048),
  started_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, id),
  UNIQUE (tenant_id, session_id),
  FOREIGN KEY (tenant_id, session_id) REFERENCES app.voice_session (tenant_id, id)
);
CREATE TABLE app.voice_response (
  tenant_id       uuid        NOT NULL,
  seq             bigint      GENERATED ALWAYS AS IDENTITY,
  conversation_id uuid        NOT NULL,
  turn            integer     NOT NULL,
  ai_request_id   uuid,       -- app.ai_live_request: the model, its cost and outcome
  language        text        NOT NULL CHECK (language ~ '^[a-z]{2,3}$'),
  passages        jsonb       NOT NULL DEFAULT '[]' CHECK (octet_length(passages::text) <= 2048), -- version and passage ids
  outcome         text        NOT NULL CHECK (outcome IN ('spoken', 'superseded', 'rejected', 'failed', 'escalated')),
  reason          text        CHECK (reason ~ '^[a-z_]{1,40}$'),
  uncertainty     text        CHECK (uncertainty IN ('none', 'speech', 'meaning', 'knowledge', 'business_state')),
  capability      text        CHECK (capability ~ '^[a-z_]{1,60}:(allow|confirm|escalate|deny)$'),
  at              timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, seq),
  FOREIGN KEY (tenant_id, conversation_id) REFERENCES app.voice_conversation (tenant_id, id)
);
RESET ROLE;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['voice_conversation', 'voice_response'] LOOP
    EXECUTE format('ALTER TABLE app.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE app.%I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON app.%I FROM PUBLIC', t);
    EXECUTE format($p$CREATE POLICY readable ON app.%I FOR SELECT TO mr_app
      USING (tenant_id = app.current_tenant() AND app.decide('voice.read') IN ('ALLOW', 'REQUIRE_STEP_UP'))$p$, t);
    EXECUTE format('GRANT SELECT ON app.%I TO mr_app', t);
  END LOOP;
END
$$;

-- Opens (or finds) the conversation of a call that has a running agent. Answers whether there is a person to pass the
-- caller to, so that nobody is promised one who does not exist.
CREATE FUNCTION app.voice_conversation_open(p_config uuid, p_session uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  s app.voice_session;
BEGIN
  s := app.voice_media_session(p_config, p_session);
  IF s.id IS NULL OR s.agent_version IS NULL OR s.state IN ('completed', 'failed', 'cancelled') THEN
    RAISE EXCEPTION 'conversation_not_allowed' USING ERRCODE = '55000';
  END IF;
  INSERT INTO app.voice_conversation (tenant_id, session_id, agent_config, agent_version)
  VALUES (s.tenant_id, s.id, s.agent_config, s.agent_version) ON CONFLICT (tenant_id, session_id) DO NOTHING;
  RETURN app.voice_policy(s.tenant_id) ->> 'forwardTo' IS NOT NULL;
END
$$;

CREATE FUNCTION app.voice_conversation_move(p_config uuid, p_session uuid, p_state text, p_turns integer, p_problems jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE s app.voice_session;
BEGIN
  s := app.voice_media_session(p_config, p_session);
  -- a finished conversation stays finished, and a late write from an earlier turn changes nothing
  UPDATE app.voice_conversation c SET state = p_state, turns = p_turns, problems = p_problems,
    state_version = c.state_version + 1, updated_at = now()
  WHERE c.tenant_id = s.tenant_id AND c.session_id = s.id AND c.state NOT IN ('completed', 'failed') AND c.turns <= p_turns;
END
$$;

CREATE FUNCTION app.voice_conversation_reply(p_config uuid, p_session uuid, p_turn integer, p_request uuid, p_language text,
  p_passages jsonb, p_outcome text, p_reason text, p_uncertainty text, p_capability text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE s app.voice_session;
BEGIN
  s := app.voice_media_session(p_config, p_session);
  INSERT INTO app.voice_response (tenant_id, conversation_id, turn, ai_request_id, language, passages, outcome, reason,
    uncertainty, capability)
  SELECT c.tenant_id, c.id, p_turn, p_request, p_language, p_passages, p_outcome, p_reason, p_uncertainty, p_capability
  FROM app.voice_conversation c WHERE c.tenant_id = s.tenant_id AND c.session_id = s.id;
END
$$;

-- The model is the one the release names, never one the caller of this chooses.
CREATE FUNCTION app.voice_model_admit(p_config uuid, p_session uuid, p_input_tokens integer)
RETURNS TABLE (request_id uuid, provider text, model_id text, max_output_tokens integer, timeout_ms integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
#variable_conflict use_column
DECLARE
  s     app.voice_session;
  model text;
BEGIN
  s := app.voice_media_session(p_config, p_session);
  IF s.id IS NULL OR s.state IN ('completed', 'failed', 'cancelled')
     OR app.config_active(s.tenant_id, s.agent_config, 'production') IS NULL THEN
    RAISE EXCEPTION 'conversation_not_allowed' USING ERRCODE = '55000';
  END IF;
  SELECT (v.compiled #>> '{model,provider}') || ':' || (v.compiled #>> '{model,model}') INTO model FROM app.config_version v
  WHERE v.tenant_id = s.tenant_id AND v.config_id = s.agent_config AND v.version = s.agent_version;
  RETURN QUERY SELECT * FROM app.ai_live_admit(s.tenant_id, s.id, model, p_input_tokens);
END
$$;

CREATE FUNCTION app.voice_model_settle(p_config uuid, p_session uuid, p_request uuid, p_outcome text, p_input integer,
  p_output integer) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE s app.voice_session;
BEGIN
  s := app.voice_media_session(p_config, p_session);
  PERFORM app.ai_live_settle(s.tenant_id, p_request, p_outcome, p_input, p_output);
END
$$;

-- Passages from the documents the release names, and no others.
CREATE FUNCTION app.voice_knowledge(p_config uuid, p_session uuid, p_query text)
RETURNS TABLE (passage_id uuid, version_id uuid, title text, body text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
#variable_conflict use_column
DECLARE
  s         app.voice_session;
  documents uuid[];
BEGIN
  s := app.voice_media_session(p_config, p_session);
  IF s.id IS NULL OR s.agent_version IS NULL THEN RETURN; END IF;
  SELECT ARRAY(SELECT k::uuid FROM jsonb_array_elements_text(v.compiled -> 'knowledge') k) INTO documents FROM app.config_version v
  WHERE v.tenant_id = s.tenant_id AND v.config_id = s.agent_config AND v.version = s.agent_version;
  RETURN QUERY SELECT * FROM app.knowledge_live_search(s.tenant_id, documents, p_query);
END
$$;

REVOKE ALL ON FUNCTION app.voice_conversation_open(uuid, uuid), app.voice_conversation_move(uuid, uuid, text, integer, jsonb),
  app.voice_conversation_reply(uuid, uuid, integer, uuid, text, jsonb, text, text, text, text),
  app.voice_model_admit(uuid, uuid, integer), app.voice_model_settle(uuid, uuid, uuid, text, integer, integer),
  app.voice_knowledge(uuid, uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.voice_conversation_open(uuid, uuid), app.voice_conversation_move(uuid, uuid, text, integer, jsonb),
  app.voice_conversation_reply(uuid, uuid, integer, uuid, text, jsonb, text, text, text, text),
  app.voice_model_admit(uuid, uuid, integer), app.voice_model_settle(uuid, uuid, uuid, text, integer, integer),
  app.voice_knowledge(uuid, uuid, text) TO mr_ingress;

COMMIT;
