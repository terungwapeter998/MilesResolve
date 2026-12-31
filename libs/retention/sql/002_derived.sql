-- migration: 002_derived
-- domain: platform kernel
-- purpose: the ai_content period also covers kept answers, conversation summaries and the words of suggested operations
-- compatibility: contract
-- destructive-approved: owner request for phases 12-13 (purge jobs); nothing is removed until an operator sets a period
-- recovery: forward-only: purged content cannot be restored; setting the period back to off stops further removal
-- tenant-impact: high
-- security-review: mirrors 001_retention; independent review pending
-- Requires retention 001, ai-runtime 012 and execution 002. Applied as a superuser.

BEGIN;

DROP TRIGGER guard ON app.operation_suggestion;
CREATE TRIGGER guard BEFORE INSERT OR DELETE ON app.operation_suggestion
  FOR EACH ROW EXECUTE FUNCTION app.operation_suggestion_guard();
CREATE TRIGGER guard_update BEFORE UPDATE ON app.operation_suggestion
  FOR EACH ROW WHEN (current_user <> 'mr_maintenance') EXECUTE FUNCTION app.operation_suggestion_guard();
CREATE TRIGGER guard_purge BEFORE UPDATE ON app.operation_suggestion
  FOR EACH ROW WHEN (current_user = 'mr_maintenance') EXECUTE FUNCTION retention.empty_guard('payload');

GRANT SELECT (id, created_at) ON app.operation_suggestion TO mr_maintenance;
GRANT SELECT (task, model, prompt_version, input_sha256, created_at) ON app.ai_response_cache TO mr_maintenance;
GRANT SELECT (created_at) ON app.ai_summary TO mr_maintenance;

CREATE FUNCTION retention.purge_derived(p_batch integer) RETURNS integer LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
DECLARE
  old   timestamptz := retention.cutoff('ai_content');
  total integer := 0;
  n     integer;
BEGIN
  IF old IS NULL THEN
    RETURN 0;
  END IF;
  DELETE FROM app.ai_response_cache t WHERE (t.tenant_id, t.task, t.model, t.prompt_version, t.input_sha256) IN (
    SELECT x.tenant_id, x.task, x.model, x.prompt_version, x.input_sha256 FROM app.ai_response_cache x
    WHERE x.created_at < old
      AND NOT EXISTS (SELECT 1 FROM app.content_hold h WHERE h.tenant_id = x.tenant_id AND h.receipt_id = x.receipt_id AND h.released_at IS NULL)
    LIMIT p_batch);
  GET DIAGNOSTICS n = ROW_COUNT;
  total := total + n;
  DELETE FROM app.ai_summary t WHERE (t.tenant_id, t.task_id) IN (
    SELECT x.tenant_id, x.task_id FROM app.ai_summary x
    WHERE x.created_at < old
      AND NOT EXISTS (SELECT 1 FROM app.ai_summary_source s JOIN app.content_hold h
                        ON h.tenant_id = s.tenant_id AND h.receipt_id = s.receipt_id AND h.released_at IS NULL
                      WHERE s.tenant_id = x.tenant_id AND s.task_id = x.task_id)
    LIMIT p_batch);
  GET DIAGNOSTICS n = ROW_COUNT;
  total := total + n;
  UPDATE app.operation_suggestion t SET payload = NULL WHERE (t.tenant_id, t.id) IN (
    SELECT x.tenant_id, x.id FROM app.operation_suggestion x
    WHERE x.payload IS NOT NULL AND x.created_at < old
      AND NOT EXISTS (SELECT 1 FROM app.content_hold h WHERE h.tenant_id = x.tenant_id AND h.receipt_id = x.receipt_id AND h.released_at IS NULL)
    LIMIT p_batch);
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN total + n;
END
$$;
REVOKE ALL ON FUNCTION retention.purge_derived(integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION retention.purge_derived(integer) TO mr_maintenance;

COMMIT;
