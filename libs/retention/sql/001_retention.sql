-- migration: 001_retention
-- domain: platform kernel
-- purpose: retention periods for AI data, audit records, events, ended sessions and finished idempotency records, set by an operator and applied by the maintenance role; no period is set by this migration
-- compatibility: contract
-- destructive-approved: owner request for phases 12-13 (purge jobs); nothing is removed until an operator sets a period
-- recovery: forward-only: purged rows cannot be restored; setting a period back to off stops further removal
-- tenant-impact: high
-- security-review: the append-only guards gain one exception (mr_maintenance, only past a set period, never for a tenant or message on legal hold); independent review pending
-- index-lock-ack: the two new indexes on app.event and app.event_delivery lock writes while they are built
-- Requires every earlier migration. Applied as a superuser. One transaction: all or nothing.
--
-- Deliberately not purged: app.ai_event (a hash chain: removing old rows would make app.ai_ledger_broken_at report damage),
-- app.ai_task and app.ai_attempt (budget and cost accounting), ai.change, and records of erasure and of operator actions on
-- holds. Customer records and message content have their own periods (app.customer_retention, inbound_connection).

BEGIN;

CREATE SCHEMA retention AUTHORIZATION mr_owner;
REVOKE ALL ON SCHEMA retention FROM PUBLIC;
GRANT USAGE ON SCHEMA retention TO mr_platform, mr_maintenance;
GRANT USAGE ON SCHEMA identity, platform TO mr_maintenance;

SET ROLE mr_owner;

-- No row, or NULL days, means nothing of that class is ever removed.
CREATE TABLE retention.setting (
  class      text        PRIMARY KEY CHECK (class IN ('ai_content', 'audit', 'events', 'sessions', 'idempotency')),
  days       integer     CHECK (days BETWEEN 1 AND 36500),
  operator   uuid        NOT NULL,
  reason     text        NOT NULL CHECK (length(btrim(reason)) >= 20),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE retention.change (
  id       bigint      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  at       timestamptz NOT NULL DEFAULT now(),
  db_user  text        NOT NULL DEFAULT session_user,
  class    text        NOT NULL,
  days     integer,
  operator uuid        NOT NULL,
  reason   text        NOT NULL
);

CREATE FUNCTION retention.setting_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'retention: a setting is turned off, not removed' USING ERRCODE = '55000';
  END IF;
  PERFORM events.authenticate_operator(NEW.operator);
  NEW.updated_at := now();
  RETURN NEW;
END
$$;
-- after the row, so that an upsert is recorded once
CREATE FUNCTION retention.setting_record() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
BEGIN
  INSERT INTO retention.change (class, days, operator, reason) VALUES (NEW.class, NEW.days, NEW.operator, NEW.reason);
  RETURN NULL;
END
$$;
CREATE TRIGGER record AFTER INSERT OR UPDATE ON retention.setting FOR EACH ROW EXECUTE FUNCTION retention.setting_record();
CREATE TRIGGER guard BEFORE INSERT OR UPDATE OR DELETE ON retention.setting
  FOR EACH ROW EXECUTE FUNCTION retention.setting_guard();
CREATE TRIGGER never_rewritten BEFORE UPDATE OR DELETE ON retention.change
  FOR EACH ROW EXECUTE FUNCTION events.append_only();

CREATE FUNCTION retention.cutoff(p_class text) RETURNS timestamptz LANGUAGE sql STABLE SET search_path = pg_catalog
AS $$ SELECT now() - make_interval(days => s.days) FROM retention.setting s WHERE s.class = p_class AND s.days IS NOT NULL $$;

CREATE FUNCTION retention.expired(p_class text, p_at timestamptz) RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog
AS $$ SELECT coalesce(p_at < retention.cutoff(p_class), false) $$;

-- A workspace with any legal hold keeps all of its audit records and events until the hold is released.
CREATE FUNCTION retention.held(p_tenant uuid) RETURNS boolean LANGUAGE plpgsql STABLE SET search_path = pg_catalog
AS $$
BEGIN
  RETURN p_tenant IS NOT NULL AND EXISTS (SELECT 1 FROM app.content_hold h WHERE h.tenant_id = p_tenant AND h.released_at IS NULL);
END
$$;

RESET ROLE;

-- The one way a row leaves an append-only table. TG_ARGV: the class and the column its age is counted from.
CREATE FUNCTION retention.remove_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
DECLARE
  r jsonb := to_jsonb(OLD);
BEGIN
  IF current_user = 'mr_maintenance' AND retention.expired(TG_ARGV[0], (r ->> TG_ARGV[1])::timestamptz)
     AND NOT retention.held((r ->> 'tenant_id')::uuid) AND (TG_TABLE_NAME <> 'event_delivery' OR r ->> 'state' IN ('processed', 'skipped')) THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION '%: rows are removed only by retention, after the period that was set', TG_TABLE_NAME USING ERRCODE = '55000';
END
$$;

DROP TRIGGER security_event_rows ON app.security_event;
CREATE TRIGGER security_event_rows BEFORE UPDATE ON app.security_event
  FOR EACH ROW EXECUTE FUNCTION app.security_event_guard();
CREATE TRIGGER retention_remove BEFORE DELETE ON app.security_event
  FOR EACH ROW EXECUTE FUNCTION retention.remove_guard('audit', 'occurred_at');

DROP TRIGGER security_log_rows ON identity.security_log;
CREATE TRIGGER security_log_rows BEFORE UPDATE ON identity.security_log
  FOR EACH ROW EXECUTE FUNCTION identity.security_log_guard();
CREATE TRIGGER retention_remove BEFORE DELETE ON identity.security_log
  FOR EACH ROW EXECUTE FUNCTION retention.remove_guard('audit', 'occurred_at');

DROP TRIGGER admin_change_rows ON identity.admin_change;
CREATE TRIGGER admin_change_rows BEFORE UPDATE ON identity.admin_change
  FOR EACH ROW EXECUTE FUNCTION identity.admin_change_guard();
CREATE TRIGGER retention_remove BEFORE DELETE ON identity.admin_change
  FOR EACH ROW EXECUTE FUNCTION retention.remove_guard('audit', 'at');

DROP TRIGGER no_delete ON app.context_access;
CREATE TRIGGER retention_remove BEFORE DELETE ON app.context_access
  FOR EACH ROW EXECUTE FUNCTION retention.remove_guard('audit', 'at');

DROP TRIGGER append_only ON app.content_access;
CREATE TRIGGER append_only BEFORE UPDATE ON app.content_access FOR EACH ROW EXECUTE FUNCTION events.append_only();
CREATE TRIGGER retention_remove BEFORE DELETE ON app.content_access
  FOR EACH ROW EXECUTE FUNCTION retention.remove_guard('audit', 'at');

DROP TRIGGER kept ON app.knowledge_retrieval;
CREATE TRIGGER kept BEFORE UPDATE ON app.knowledge_retrieval FOR EACH ROW EXECUTE FUNCTION app.knowledge_never_changed();
CREATE TRIGGER retention_remove BEFORE DELETE ON app.knowledge_retrieval
  FOR EACH ROW EXECUTE FUNCTION retention.remove_guard('audit', 'created_at');

DROP TRIGGER append_only ON app.event;
CREATE TRIGGER append_only BEFORE UPDATE ON app.event FOR EACH ROW EXECUTE FUNCTION events.append_only();
CREATE TRIGGER retention_remove BEFORE DELETE ON app.event
  FOR EACH ROW EXECUTE FUNCTION retention.remove_guard('events', 'recorded_at');

DROP TRIGGER append_only ON app.event_replay;
CREATE TRIGGER append_only BEFORE UPDATE ON app.event_replay FOR EACH ROW EXECUTE FUNCTION events.append_only();
CREATE TRIGGER retention_remove BEFORE DELETE ON app.event_replay
  FOR EACH ROW EXECUTE FUNCTION retention.remove_guard('events', 'at');

DROP TRIGGER delivery_guard ON app.event_delivery;
CREATE TRIGGER delivery_guard BEFORE INSERT OR UPDATE ON app.event_delivery
  FOR EACH ROW EXECUTE FUNCTION events.delivery_guard();
CREATE TRIGGER retention_remove BEFORE DELETE ON app.event_delivery
  FOR EACH ROW EXECUTE FUNCTION retention.remove_guard('events', 'created_at');

DROP TRIGGER session_guard ON identity.session;
CREATE TRIGGER session_guard BEFORE UPDATE ON identity.session FOR EACH ROW EXECUTE FUNCTION identity.session_guard();
CREATE TRIGGER retention_remove BEFORE DELETE ON identity.session
  FOR EACH ROW EXECUTE FUNCTION retention.remove_guard('sessions', 'absolute_expires_at');

-- completed_at is NULL while work is in progress or its outcome unknown, so those are never removed
DROP TRIGGER idempotency_guard ON app.idempotency_record;
CREATE TRIGGER idempotency_guard BEFORE UPDATE ON app.idempotency_record
  FOR EACH ROW EXECUTE FUNCTION app.idempotency_guard();
CREATE TRIGGER retention_remove BEFORE DELETE ON app.idempotency_record
  FOR EACH ROW EXECUTE FUNCTION retention.remove_guard('idempotency', 'completed_at');

-- ---- model output ------------------------------------------------------------------------------------------------------------
-- The maintenance role empties model output and nothing else: when its message is erased (a trigger calls), or past the period.
CREATE FUNCTION retention.empty_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
DECLARE
  o jsonb := to_jsonb(OLD);
  n jsonb := to_jsonb(NEW);
  c text := TG_ARGV[0];
BEGIN
  IF (o -> c) <> 'null'::jsonb AND (n -> c) = 'null'::jsonb
     AND (n - ARRAY[c, 'has_' || c]) = (o - ARRAY[c, 'has_' || c])
     AND (pg_trigger_depth() >= 2
          OR (retention.expired('ai_content', (o ->> 'created_at')::timestamptz)
              AND NOT EXISTS (SELECT 1 FROM app.content_hold h WHERE h.tenant_id = (o ->> 'tenant_id')::uuid
                              AND h.receipt_id = (o ->> 'receipt_id')::uuid AND h.released_at IS NULL))) THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION '%: only its content can be emptied', TG_TABLE_NAME USING ERRCODE = '55000';
END
$$;

DROP TRIGGER guard ON app.ai_proposal;
CREATE TRIGGER guard BEFORE INSERT ON app.ai_proposal FOR EACH ROW EXECUTE FUNCTION app.ai_proposal_guard();
CREATE TRIGGER guard_update BEFORE UPDATE ON app.ai_proposal
  FOR EACH ROW WHEN (current_user <> 'mr_maintenance') EXECUTE FUNCTION app.ai_proposal_guard();
CREATE TRIGGER guard_purge BEFORE UPDATE ON app.ai_proposal
  FOR EACH ROW WHEN (current_user = 'mr_maintenance') EXECUTE FUNCTION retention.empty_guard('payload');

DROP TRIGGER guard ON app.interpretation;
CREATE TRIGGER guard BEFORE INSERT OR DELETE ON app.interpretation FOR EACH ROW EXECUTE FUNCTION app.interpretation_guard();
CREATE TRIGGER guard_update BEFORE UPDATE ON app.interpretation
  FOR EACH ROW WHEN (current_user <> 'mr_maintenance') EXECUTE FUNCTION app.interpretation_guard();
CREATE TRIGGER guard_purge BEFORE UPDATE ON app.interpretation
  FOR EACH ROW WHEN (current_user = 'mr_maintenance') EXECUTE FUNCTION retention.empty_guard('result');

DROP TRIGGER guard ON app.interpretation_correction;
CREATE TRIGGER guard BEFORE INSERT OR DELETE ON app.interpretation_correction
  FOR EACH ROW EXECUTE FUNCTION app.interpretation_correction_guard();
CREATE TRIGGER guard_update BEFORE UPDATE ON app.interpretation_correction
  FOR EACH ROW WHEN (current_user <> 'mr_maintenance') EXECUTE FUNCTION app.interpretation_correction_guard();
CREATE TRIGGER guard_purge BEFORE UPDATE ON app.interpretation_correction
  FOR EACH ROW WHEN (current_user = 'mr_maintenance') EXECUTE FUNCTION retention.empty_guard('result');

-- ---- what the maintenance role may see and remove: keys and ages only, never words --------------------------------------------
GRANT SELECT (class, days) ON retention.setting TO mr_maintenance;
GRANT SELECT, INSERT (class, days, operator, reason), UPDATE (days, operator, reason) ON retention.setting TO mr_platform;
GRANT SELECT, INSERT (class, days, operator, reason) ON retention.change TO mr_platform;
REVOKE ALL ON FUNCTION retention.cutoff(text), retention.expired(text, timestamptz), retention.held(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION retention.cutoff(text), retention.expired(text, timestamptz), retention.held(uuid) TO mr_maintenance;

GRANT SELECT (tenant_id, id, occurred_at), DELETE ON app.security_event TO mr_maintenance;
GRANT SELECT (tenant_id, id, occurred_at), DELETE ON identity.security_log TO mr_maintenance;
GRANT SELECT (tenant_id, id, at), DELETE ON identity.admin_change TO mr_maintenance;
GRANT SELECT (tenant_id, id, at), DELETE ON app.context_access, app.content_access TO mr_maintenance;
GRANT SELECT (tenant_id, id, created_at), DELETE ON app.knowledge_retrieval TO mr_maintenance;
GRANT SELECT (tenant_id, id, recorded_at, causation_id), DELETE ON app.event TO mr_maintenance;
GRANT SELECT (tenant_id, consumer, event_id, state, created_at), DELETE ON app.event_delivery TO mr_maintenance;
GRANT SELECT (tenant_id, id, event_id, at), DELETE ON app.event_replay TO mr_maintenance;
GRANT SELECT (id, absolute_expires_at), DELETE ON identity.session TO mr_maintenance;
GRANT SELECT (tenant_id, operation, key, completed_at), DELETE ON app.idempotency_record TO mr_maintenance;

GRANT SELECT (id, created_at) ON app.ai_proposal TO mr_maintenance;
GRANT SELECT (tenant_id, id, receipt_id, has_result, created_at), UPDATE (result) ON app.interpretation TO mr_maintenance;
GRANT SELECT (tenant_id, id, receipt_id, has_result, created_at), UPDATE (result) ON app.interpretation_correction TO mr_maintenance;
GRANT SELECT (tenant_id, proposal_id, state) ON app.action TO mr_maintenance;

CREATE POLICY retention_seen ON app.security_event FOR SELECT TO mr_maintenance USING (true);
CREATE POLICY retention_remove ON app.security_event FOR DELETE TO mr_maintenance USING (retention.expired('audit', occurred_at));
CREATE POLICY retention_seen ON identity.security_log FOR SELECT TO mr_maintenance USING (true);
CREATE POLICY retention_remove ON identity.security_log FOR DELETE TO mr_maintenance USING (retention.expired('audit', occurred_at));
CREATE POLICY retention_seen ON app.context_access FOR SELECT TO mr_maintenance USING (true);
CREATE POLICY retention_remove ON app.context_access FOR DELETE TO mr_maintenance USING (retention.expired('audit', at));
CREATE POLICY retention_seen ON app.content_access FOR SELECT TO mr_maintenance USING (true);
CREATE POLICY retention_remove ON app.content_access FOR DELETE TO mr_maintenance USING (retention.expired('audit', at));
CREATE POLICY retention_seen ON app.knowledge_retrieval FOR SELECT TO mr_maintenance USING (true);
CREATE POLICY retention_remove ON app.knowledge_retrieval FOR DELETE TO mr_maintenance USING (retention.expired('audit', created_at));
CREATE POLICY retention_seen ON app.event FOR SELECT TO mr_maintenance USING (true);
CREATE POLICY retention_remove ON app.event FOR DELETE TO mr_maintenance USING (retention.expired('events', recorded_at));
CREATE POLICY retention_seen ON app.event_delivery FOR SELECT TO mr_maintenance USING (true);
CREATE POLICY retention_remove ON app.event_delivery FOR DELETE TO mr_maintenance USING (retention.expired('events', created_at));
CREATE POLICY retention_seen ON app.event_replay FOR SELECT TO mr_maintenance USING (true);
CREATE POLICY retention_remove ON app.event_replay FOR DELETE TO mr_maintenance USING (retention.expired('events', at));
CREATE POLICY retention_seen ON identity.session FOR SELECT TO mr_maintenance USING (true);
CREATE POLICY retention_remove ON identity.session FOR DELETE TO mr_maintenance USING (retention.expired('sessions', absolute_expires_at));
CREATE POLICY retention_seen ON app.idempotency_record FOR SELECT TO mr_maintenance USING (true);
CREATE POLICY retention_remove ON app.idempotency_record FOR DELETE TO mr_maintenance USING (retention.expired('idempotency', completed_at));

CREATE INDEX event_causation ON app.event (tenant_id, causation_id) WHERE causation_id IS NOT NULL;
CREATE INDEX event_delivery_of ON app.event_delivery (tenant_id, event_id);

-- One batch of one class. Returns how many rows were removed or emptied; nothing when no period is set.
CREATE FUNCTION retention.purge(p_class text, p_batch integer) RETURNS integer LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
DECLARE
  old   timestamptz := retention.cutoff(p_class);
  total integer := 0;
  n     integer;
  ids   uuid[];
BEGIN
  IF old IS NULL THEN
    RETURN 0;
  END IF;
  IF p_class = 'ai_content' THEN
    -- a draft that a send still refers to is kept until the send has ended
    UPDATE app.ai_proposal p SET payload = NULL WHERE (p.tenant_id, p.id) IN (
      SELECT x.tenant_id, x.id FROM app.ai_proposal x
      WHERE x.has_payload AND x.created_at < old
        AND NOT EXISTS (SELECT 1 FROM app.content_hold h WHERE h.tenant_id = x.tenant_id AND h.receipt_id = x.receipt_id AND h.released_at IS NULL)
        AND NOT EXISTS (SELECT 1 FROM app.action a WHERE a.tenant_id = x.tenant_id AND a.proposal_id = x.id
                        AND a.state IN ('awaiting_approval', 'approved', 'executing', 'unknown'))
      LIMIT p_batch);
    GET DIAGNOSTICS n = ROW_COUNT;
    total := total + n;
    UPDATE app.interpretation p SET result = NULL WHERE (p.tenant_id, p.id) IN (
      SELECT x.tenant_id, x.id FROM app.interpretation x
      WHERE x.has_result AND x.created_at < old
        AND NOT EXISTS (SELECT 1 FROM app.content_hold h WHERE h.tenant_id = x.tenant_id AND h.receipt_id = x.receipt_id AND h.released_at IS NULL)
      LIMIT p_batch);
    GET DIAGNOSTICS n = ROW_COUNT;
    total := total + n;
    UPDATE app.interpretation_correction p SET result = NULL WHERE (p.tenant_id, p.id) IN (
      SELECT x.tenant_id, x.id FROM app.interpretation_correction x
      WHERE x.has_result AND x.created_at < old
        AND NOT EXISTS (SELECT 1 FROM app.content_hold h WHERE h.tenant_id = x.tenant_id AND h.receipt_id = x.receipt_id AND h.released_at IS NULL)
      LIMIT p_batch);
    GET DIAGNOSTICS n = ROW_COUNT;
    total := total + n;
  ELSIF p_class = 'audit' THEN
    DELETE FROM app.security_event t WHERE (t.tenant_id, t.id) IN (SELECT x.tenant_id, x.id FROM app.security_event x
      WHERE x.occurred_at < old AND NOT retention.held(x.tenant_id) LIMIT p_batch);
    GET DIAGNOSTICS n = ROW_COUNT;
    total := total + n;
    DELETE FROM identity.security_log t WHERE t.id IN (SELECT x.id FROM identity.security_log x
      WHERE x.occurred_at < old AND NOT retention.held(x.tenant_id) LIMIT p_batch);
    GET DIAGNOSTICS n = ROW_COUNT;
    total := total + n;
    DELETE FROM identity.admin_change t WHERE t.id IN (SELECT x.id FROM identity.admin_change x
      WHERE x.at < old AND NOT retention.held(x.tenant_id) LIMIT p_batch);
    GET DIAGNOSTICS n = ROW_COUNT;
    total := total + n;
    DELETE FROM app.context_access t WHERE (t.tenant_id, t.id) IN (SELECT x.tenant_id, x.id FROM app.context_access x
      WHERE x.at < old AND NOT retention.held(x.tenant_id) LIMIT p_batch);
    GET DIAGNOSTICS n = ROW_COUNT;
    total := total + n;
    DELETE FROM app.content_access t WHERE (t.tenant_id, t.id) IN (SELECT x.tenant_id, x.id FROM app.content_access x
      WHERE x.at < old AND NOT retention.held(x.tenant_id) LIMIT p_batch);
    GET DIAGNOSTICS n = ROW_COUNT;
    total := total + n;
    DELETE FROM app.knowledge_retrieval t WHERE (t.tenant_id, t.id) IN (SELECT x.tenant_id, x.id FROM app.knowledge_retrieval x
      WHERE x.created_at < old AND NOT retention.held(x.tenant_id) LIMIT p_batch);
    GET DIAGNOSTICS n = ROW_COUNT;
    total := total + n;
  ELSIF p_class = 'events' THEN
    -- only events whose work has all finished and that caused nothing still kept; event and deliveries go together, so
    -- that a backfill cannot deliver a kept event a second time
    SELECT array_agg(y.id) INTO ids FROM (
      SELECT e.id FROM app.event e
      WHERE e.recorded_at < old AND NOT retention.held(e.tenant_id)
        AND NOT EXISTS (SELECT 1 FROM app.event c WHERE c.tenant_id = e.tenant_id AND c.causation_id = e.id)
        AND NOT EXISTS (SELECT 1 FROM app.event_delivery d WHERE d.tenant_id = e.tenant_id AND d.event_id = e.id
                        AND (d.state NOT IN ('processed', 'skipped') OR d.created_at >= old))
        AND NOT EXISTS (SELECT 1 FROM app.event_replay r WHERE r.tenant_id = e.tenant_id AND r.event_id = e.id AND r.at >= old)
      LIMIT p_batch) y;
    IF ids IS NOT NULL THEN
      DELETE FROM app.event_replay t WHERE t.event_id = ANY (ids);
      DELETE FROM app.event_delivery t WHERE t.event_id = ANY (ids);
      DELETE FROM app.event t WHERE t.id = ANY (ids);
      GET DIAGNOSTICS total = ROW_COUNT;
    END IF;
  ELSIF p_class = 'sessions' THEN
    DELETE FROM identity.session t WHERE t.id IN (SELECT x.id FROM identity.session x WHERE x.absolute_expires_at < old LIMIT p_batch);
    GET DIAGNOSTICS total = ROW_COUNT;
  ELSIF p_class = 'idempotency' THEN
    DELETE FROM app.idempotency_record t WHERE (t.tenant_id, t.operation, t.key) IN (
      SELECT x.tenant_id, x.operation, x.key FROM app.idempotency_record x
      WHERE x.completed_at < old AND NOT retention.held(x.tenant_id) LIMIT p_batch);
    GET DIAGNOSTICS total = ROW_COUNT;
  END IF;
  RETURN total;
END
$$;
REVOKE ALL ON FUNCTION retention.purge(text, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION retention.purge(text, integer) TO mr_maintenance;

COMMIT;
