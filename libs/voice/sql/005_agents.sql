-- migration: 005_agents
-- domain: voice
-- purpose: MR-VCE Phase 5. A voice agent is a configuration: identity, immutable versions, testing, staging, approval,
--   publication, rollback and suspension are the configuration platform's. This adds the simulation results a version must
--   have to be promoted, the gate that requires them, and which agent a live call runs under.
-- compatibility: expand
-- recovery: forward-only: suspend the agent, or revoke config.publish to stop all publication
-- tenant-impact: medium
-- security-review: not yet reviewed
-- Requires voice 001 to 004, configuration 001, knowledge 001. Applied as a superuser. One transaction.

BEGIN;

ALTER TABLE app.config_definition DROP CONSTRAINT config_definition_kind_check;
ALTER TABLE app.config_definition ADD CONSTRAINT config_definition_kind_check
  CHECK (kind IN ('workflow', 'sla_targets', 'policy_parameters', 'voice_policy', 'voice_agent')) NOT VALID;
ALTER TABLE app.config_definition VALIDATE CONSTRAINT config_definition_kind_check;

-- which release a call is on: fixed when its audio starts, so a publication mid-call changes nothing
ALTER TABLE app.voice_session
  ADD COLUMN agent_config  uuid,
  ADD COLUMN agent_version integer,
  ADD FOREIGN KEY (tenant_id, agent_config) REFERENCES app.config_definition (tenant_id, id);

SET ROLE mr_owner;
CREATE TABLE app.voice_agent_evaluation (
  tenant_id  uuid        NOT NULL,
  seq        bigint      GENERATED ALWAYS AS IDENTITY,
  version_id uuid        NOT NULL,
  sha256     text        NOT NULL,
  suite      text        NOT NULL CHECK (length(suite) <= 40),
  passed     boolean     NOT NULL,
  results    jsonb       NOT NULL CHECK (jsonb_typeof(results) = 'object' AND octet_length(results::text) <= 65536),
  run_by     uuid        NOT NULL,
  at         timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, seq),
  FOREIGN KEY (tenant_id, version_id) REFERENCES app.config_version (tenant_id, id)
);
CREATE INDEX voice_agent_evaluation_version ON app.voice_agent_evaluation (tenant_id, version_id, seq DESC);
RESET ROLE;

ALTER TABLE app.voice_agent_evaluation ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.voice_agent_evaluation FORCE ROW LEVEL SECURITY;
CREATE POLICY readable ON app.voice_agent_evaluation FOR SELECT TO mr_app
  USING (tenant_id = app.current_tenant() AND (SELECT app.config_may_read()));
REVOKE ALL ON app.voice_agent_evaluation FROM PUBLIC;
GRANT SELECT ON app.voice_agent_evaluation TO mr_app; -- written only through the function below: append only

CREATE FUNCTION app.voice_record_evaluation(p_version uuid, p_sha text, p_suite text, p_passed boolean, p_results jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE tenant uuid := app.current_tenant();
BEGIN
  PERFORM app.require('config.author');
  IF NOT EXISTS (SELECT 1 FROM app.config_version v JOIN app.config_definition d ON d.tenant_id = v.tenant_id AND d.id = v.config_id
                 WHERE v.tenant_id = tenant AND v.id = p_version AND v.sha256 = p_sha AND v.state = 'submitted'
                   AND d.kind = 'voice_agent') THEN
    RAISE EXCEPTION 'voice: only a submitted agent version is evaluated' USING ERRCODE = '55000';
  END IF;
  INSERT INTO app.voice_agent_evaluation (tenant_id, version_id, sha256, suite, passed, results, run_by)
  VALUES (tenant, p_version, p_sha, p_suite, p_passed, p_results, app.current_principal());
END
$$;

-- Runs after the deployment's own guard has fixed the version and its hash.
CREATE FUNCTION app.voice_agent_gate() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  agent jsonb;
  last  app.voice_agent_evaluation;
BEGIN
  IF NEW.action = 'suspend' OR NEW.environment = 'testing' OR NOT EXISTS (SELECT 1 FROM app.config_definition d
       WHERE d.tenant_id = NEW.tenant_id AND d.id = NEW.config_id AND d.kind = 'voice_agent') THEN
    RETURN NEW;
  END IF;
  SELECT v.compiled INTO agent FROM app.config_version v WHERE v.tenant_id = NEW.tenant_id AND v.id = NEW.version_id;
  -- a rollback returns to a release that already passed, and must not wait on a changed suite
  IF NEW.action = 'publish' THEN
    SELECT * INTO last FROM app.voice_agent_evaluation e WHERE e.tenant_id = NEW.tenant_id AND e.version_id = NEW.version_id
      ORDER BY e.seq DESC LIMIT 1;
    IF last.seq IS NULL OR NOT last.passed OR last.sha256 <> NEW.sha256 OR last.suite <> 'voice-agent-2' THEN
      RAISE EXCEPTION 'deployment: this agent version has not passed the current simulation suite' USING ERRCODE = '55000';
    END IF;
  END IF;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements_text(agent -> 'knowledge') k
             WHERE NOT EXISTS (SELECT 1 FROM app.knowledge_version v WHERE v.tenant_id = NEW.tenant_id AND v.document_id::text = k.value
                               AND v.audience = 'customer' AND app.knowledge_is_current(v))) THEN
    RAISE EXCEPTION 'deployment: a knowledge document it uses is not published for customers' USING ERRCODE = '55000';
  END IF;
  IF NEW.environment = 'production' THEN
    IF EXISTS (SELECT 1 FROM jsonb_array_elements_text(agent -> 'languages') l
               WHERE l.value NOT IN (SELECT o.language FROM app.voice_offerable_languages() o)) THEN
      RAISE EXCEPTION 'deployment: a language it speaks is not qualified' USING ERRCODE = '55000';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM platform.voice_provider p WHERE p.code = agent #>> '{speech,speechToText}'
                   AND p.category = 'speech_to_text' AND p.state = 'enabled')
       OR NOT EXISTS (SELECT 1 FROM platform.voice_provider p WHERE p.code = agent #>> '{speech,textToSpeech}'
                   AND p.category = 'text_to_speech' AND p.state = 'enabled') THEN
      RAISE EXCEPTION 'deployment: its speech providers are not enabled' USING ERRCODE = '55000';
    END IF;
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER zz_voice_agent_gate BEFORE INSERT ON app.config_deployment
  FOR EACH ROW EXECUTE FUNCTION app.voice_agent_gate();

-- The agent of a live call. No row: the workspace names none. A row without a hash: it names one that may not run, because
-- it is unpublished or suspended. Asked again before every reply, so a suspension is not waited out.
CREATE FUNCTION app.voice_media_agent(p_config uuid, p_session uuid)
RETURNS TABLE (name text, version integer, sha256 text, compiled jsonb)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
#variable_conflict use_column
DECLARE
  s      app.voice_session;
  wanted text;
  agent  uuid;
  live   integer;
BEGIN
  s := app.voice_media_session(p_config, p_session);
  IF s.id IS NULL THEN RETURN; END IF;
  wanted := app.voice_policy(s.tenant_id) ->> 'agent';
  IF wanted IS NULL THEN RETURN; END IF;
  SELECT d.id INTO agent FROM app.config_definition d WHERE d.tenant_id = s.tenant_id AND d.kind = 'voice_agent' AND d.name = wanted;
  live := app.config_active(s.tenant_id, agent, 'production');
  IF live IS NULL THEN
    RETURN QUERY SELECT wanted, NULL::integer, NULL::text, NULL::jsonb;
    RETURN;
  END IF;
  IF s.agent_version IS NULL THEN
    UPDATE app.voice_session x SET agent_config = agent, agent_version = live WHERE x.tenant_id = s.tenant_id AND x.id = s.id;
    s.agent_config := agent;
    s.agent_version := live;
  END IF;
  RETURN QUERY SELECT wanted, v.version, v.sha256, v.compiled FROM app.config_version v
    WHERE v.tenant_id = s.tenant_id AND v.config_id = s.agent_config AND v.version = s.agent_version;
END
$$;

REVOKE ALL ON FUNCTION app.voice_record_evaluation(uuid, text, text, boolean, jsonb), app.voice_agent_gate(),
  app.voice_media_agent(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.voice_record_evaluation(uuid, text, text, boolean, jsonb) TO mr_app;
GRANT EXECUTE ON FUNCTION app.voice_media_agent(uuid, uuid) TO mr_ingress;

COMMIT;
