-- migration: 004_media
-- domain: voice
-- purpose: MR-VCE Phase 4. Which audio stream may attach to which call, what speech services it may use, and what is kept
--   about it: counts, turn metadata and language decisions. Never audio, never words.
-- compatibility: expand
-- recovery: forward-only: leave the media process stopped and MR_VOICE_MEDIA_URL unset
-- tenant-impact: low
-- security-review: not yet reviewed. Adds functions callable by mr_ingress, used by a process reached from the internet.
-- Requires voice 001 to 003, governance 001, customer 001. Applied as a superuser. One transaction.

BEGIN;

ALTER TABLE app.voice_media
  ADD COLUMN stats      jsonb CHECK (octet_length(stats::text) <= 2048),
  ADD COLUMN end_reason text  CHECK (end_reason ~ '^[a-z_]{2,40}$');
-- one live stream a call: a second, replayed or stolen, is refused
CREATE UNIQUE INDEX voice_media_live ON app.voice_media (tenant_id, session_id) WHERE ended_at IS NULL;

CREATE FUNCTION app.voice_speech_config(p_tenant uuid, p_category text) RETURNS app.voice_provider_config
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT c.* FROM app.voice_provider_config c JOIN platform.voice_provider p ON p.code = c.provider
  WHERE c.tenant_id = p_tenant AND c.state = 'active' AND p.category = p_category AND p.state = 'enabled' AND p.health <> 'down'
  ORDER BY (p.health = 'degraded'), c.provider LIMIT 1
$$;

-- Whether answering with live audio could work at all. If not, the call goes where it went before.
CREATE FUNCTION app.voice_media_ready(p_config uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT EXISTS (SELECT 1 FROM app.voice_provider_config c WHERE c.id = p_config AND c.state = 'active'
    AND (app.voice_speech_config(c.tenant_id, 'speech_to_text')).id IS NOT NULL
    AND (app.voice_speech_config(c.tenant_id, 'text_to_speech')).id IS NOT NULL
    AND EXISTS (SELECT 1 FROM app.voice_offerable_languages()))
$$;

-- A stream asks to attach. The caller has already checked the token against this configuration's secret.
CREATE FUNCTION app.voice_media_open(p_config uuid, p_session uuid, p_call text, p_stream text)
RETURNS TABLE (stt_provider text, stt_ref text, tts_provider text, tts_ref text, languages text[], preferred jsonb)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
#variable_conflict use_column
DECLARE
  tenant uuid := app.voice_connection_tenant(p_config, false);
  s      app.voice_session;
  stt    app.voice_provider_config;
  tts    app.voice_provider_config;
BEGIN
  SELECT * INTO s FROM app.voice_session x WHERE x.tenant_id = tenant AND x.id = p_session AND x.config_id = p_config
    AND x.provider_ref = p_call FOR UPDATE;
  IF NOT FOUND OR s.state NOT IN ('initializing', 'ringing', 'connected', 'active', 'interrupted') THEN
    RAISE EXCEPTION 'media_not_allowed' USING ERRCODE = '55000';
  END IF;
  IF EXISTS (SELECT 1 FROM platform.voice_tenant g WHERE g.tenant_id = tenant AND (g.suspended OR NOT g.enabled)) THEN
    RAISE EXCEPTION 'voice_suspended' USING ERRCODE = '55000';
  END IF;
  -- turning speech into text is processing by a model
  IF s.customer_id IS NOT NULL AND coalesce((SELECT r.restricted FROM app.processing_restriction r WHERE r.tenant_id = tenant
       AND r.customer_id IN (SELECT app.governance_family(tenant, s.customer_id)) AND r.processing = 'ai_processing'
       ORDER BY r.seq DESC LIMIT 1), false) THEN
    RAISE EXCEPTION 'processing_restricted' USING ERRCODE = '55000';
  END IF;
  stt := app.voice_speech_config(tenant, 'speech_to_text');
  tts := app.voice_speech_config(tenant, 'text_to_speech');
  IF stt.id IS NULL OR tts.id IS NULL THEN RAISE EXCEPTION 'speech_not_configured' USING ERRCODE = '55000'; END IF;
  INSERT INTO app.voice_media (tenant_id, session_id, stream_ref, format)
  VALUES (tenant, p_session, p_stream, 'audio/x-mulaw;rate=8000;channels=1');
  RETURN QUERY SELECT stt.provider, stt.credential_ref, tts.provider, tts.credential_ref,
    ARRAY(SELECT o.language FROM app.voice_offerable_languages() o),
    -- what the customer's record says: verified is their preference, otherwise it is only what a record holds
    coalesce((SELECT jsonb_agg(jsonb_build_object('value', f.value, 'verified', f.verification = 'verified', 'at', f.recorded_at))
       FROM app.customer_fact f WHERE f.tenant_id = tenant AND f.attribute = 'preferred_language' AND f.superseded_at IS NULL
       AND f.value IS NOT NULL AND s.customer_id IS NOT NULL
       AND f.customer_id IN (SELECT app.governance_family(tenant, s.customer_id))), '[]')
    || coalesce((SELECT jsonb_build_array(jsonb_build_object('value', app.voice_policy(tenant) ->> 'defaultLanguage',
       'default', true, 'at', now())) WHERE app.voice_policy(tenant) ->> 'defaultLanguage' IS NOT NULL), '[]');
END
$$;

CREATE FUNCTION app.voice_media_session(p_config uuid, p_session uuid) RETURNS app.voice_session
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT s.* FROM app.voice_session s WHERE s.tenant_id = app.voice_connection_tenant(p_config, false)
    AND s.config_id = p_config AND s.id = p_session
$$;

CREATE FUNCTION app.voice_media_turn(p_config uuid, p_session uuid, p_speaker text, p_language text, p_provider text,
  p_model text, p_interrupted boolean) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE s app.voice_session;
BEGIN
  s := app.voice_media_session(p_config, p_session);
  IF s.id IS NULL OR s.state IN ('completed', 'failed', 'cancelled') OR p_speaker NOT IN ('customer', 'agent') THEN RETURN; END IF;
  PERFORM 1 FROM app.voice_session x WHERE x.tenant_id = s.tenant_id AND x.id = s.id FOR UPDATE;
  INSERT INTO app.voice_turn (tenant_id, session_id, seq, speaker, language, provider, model_version, interrupted)
  SELECT s.tenant_id, s.id, coalesce(max(t.seq), 0) + 1, p_speaker,
         CASE WHEN p_language ~ '^[a-z]{2,3}$' THEN p_language END, p_provider, left(p_model, 60), p_interrupted
  FROM app.voice_turn t WHERE t.tenant_id = s.tenant_id AND t.session_id = s.id;
  UPDATE app.voice_session x SET progressed_at = now() WHERE x.tenant_id = s.tenant_id AND x.id = s.id;
END
$$;

CREATE FUNCTION app.voice_media_language(p_config uuid, p_session uuid, p_language text, p_outcome text, p_source text,
  p_evidence jsonb, p_reason text, p_overrides integer) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE s app.voice_session;
BEGIN
  s := app.voice_media_session(p_config, p_session);
  IF s.id IS NULL OR p_language !~ '^[a-z]{2,3}$' THEN RETURN; END IF;
  IF p_outcome = 'selected' AND NOT EXISTS (SELECT 1 FROM app.voice_offerable_languages() o WHERE o.language = p_language) THEN
    RAISE EXCEPTION 'voice: that language is not qualified' USING ERRCODE = '55000';
  END IF;
  PERFORM 1 FROM app.voice_session x WHERE x.tenant_id = s.tenant_id AND x.id = s.id FOR UPDATE;
  INSERT INTO app.voice_language_decision (tenant_id, session_id, seq, language, outcome, source, evidence, reason, overrides)
  SELECT s.tenant_id, s.id, coalesce(max(d.seq), 0) + 1, p_language, p_outcome, p_source, p_evidence, p_reason, p_overrides
  FROM app.voice_language_decision d WHERE d.tenant_id = s.tenant_id AND d.session_id = s.id;
END
$$;

CREATE FUNCTION app.voice_media_close(p_config uuid, p_session uuid, p_stream text, p_reason text, p_stats jsonb) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE s app.voice_session;
BEGIN
  s := app.voice_media_session(p_config, p_session);
  UPDATE app.voice_media m SET ended_at = coalesce(m.ended_at, now()), end_reason = p_reason, stats = p_stats
  WHERE m.tenant_id = s.tenant_id AND m.session_id = s.id AND m.stream_ref = p_stream;
END
$$;

REVOKE ALL ON FUNCTION app.voice_speech_config(uuid, text), app.voice_media_ready(uuid),
  app.voice_media_open(uuid, uuid, text, text), app.voice_media_session(uuid, uuid),
  app.voice_media_turn(uuid, uuid, text, text, text, text, boolean),
  app.voice_media_language(uuid, uuid, text, text, text, jsonb, text, integer),
  app.voice_media_close(uuid, uuid, text, text, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.voice_media_ready(uuid) TO mr_ingress, mr_app;
GRANT EXECUTE ON FUNCTION app.voice_media_open(uuid, uuid, text, text),
  app.voice_media_turn(uuid, uuid, text, text, text, text, boolean),
  app.voice_media_language(uuid, uuid, text, text, text, jsonb, text, integer),
  app.voice_media_close(uuid, uuid, text, text, jsonb) TO mr_ingress;

COMMIT;
