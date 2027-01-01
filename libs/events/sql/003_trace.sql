-- migration: 003_trace
-- domain: events
-- purpose: Phase 27. An event remembers the trace of the request or event that caused it, so that one id follows a piece of
--   work into the background. A trace id is not a business record and grants nothing.
-- compatibility: expand
-- recovery: forward-only: drop the default; the column may stay empty
-- tenant-impact: low
-- security-review: not yet reviewed. The setting is chosen by the application; it labels logs and is never used to decide.
-- index-lock-ack: adds a nullable column without a rewrite; no index
-- Applied as a superuser. One transaction.

BEGIN;

ALTER TABLE app.event ADD COLUMN trace_id text;
ALTER TABLE app.event ALTER COLUMN trace_id SET DEFAULT nullif(current_setting('app.trace_id', true), '');

-- Carries the trace of the event being handled into the transaction, so events it causes have it too.
CREATE FUNCTION app.adopt_trace(p_event uuid) RETURNS text LANGUAGE sql SECURITY INVOKER SET search_path = pg_catalog AS $$
  SELECT set_config('app.trace_id', coalesce((SELECT trace_id FROM app.event
    WHERE tenant_id = app.current_tenant() AND id = p_event), ''), true)
$$;
REVOKE ALL ON FUNCTION app.adopt_trace(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.adopt_trace(uuid) TO mr_app;

COMMIT;
