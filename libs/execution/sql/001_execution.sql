-- migration: 001_execution
-- domain: execution
-- purpose: Phase 18. One outbound action at a time: requested by a person, sent at most once, its outcome recorded as
--   known or unknown. No content is stored here; the text is read from the approved draft.
-- compatibility: expand
-- recovery: forward-only: disable 'reply.send' in ai.action_type to stop every send
-- tenant-impact: high
-- security-review: Phase 18; independent review pending
-- dynamic-sql-reviewed: none
-- Requires policy 001. Applied as a superuser.

BEGIN;

CREATE TABLE app.action (
  tenant_id       uuid        NOT NULL REFERENCES platform.tenant (id),
  id              uuid        NOT NULL DEFAULT gen_random_uuid(),
  kind            text        NOT NULL DEFAULT 'reply.send' CHECK (kind IN ('reply.send')),
  proposal_id     uuid        NOT NULL,
  receipt_id      uuid        NOT NULL,
  connection_id   uuid        NOT NULL,
  content_sha256  text        NOT NULL CHECK (content_sha256 ~ '^[0-9a-f]{64}$'),
  endpoint_sha256 text        NOT NULL CHECK (endpoint_sha256 ~ '^[0-9a-f]{64}$'),
  state           text        NOT NULL CHECK (state IN
                    ('denied', 'awaiting_approval', 'approved', 'rejected', 'cancelled', 'expired', 'executing', 'succeeded', 'failed', 'unknown')),
  refusals        text[]      NOT NULL DEFAULT '{}',
  policy_version  integer,
  requested_by    uuid        NOT NULL,
  request_reason  text        NOT NULL CHECK (length(btrim(request_reason)) >= 10),
  outcome_code    text        CHECK (outcome_code ~ '^[a-z0-9_]{1,40}$'),
  provider_status integer     CHECK (provider_status BETWEEN 100 AND 599),
  reconciled_by   uuid,
  reconciliation  text        CHECK (length(btrim(reconciliation)) BETWEEN 10 AND 1000),
  created_at      timestamptz NOT NULL DEFAULT now(),
  started_at      timestamptz,
  finished_at     timestamptz,
  PRIMARY KEY (tenant_id, id),
  FOREIGN KEY (tenant_id, proposal_id) REFERENCES app.ai_proposal (tenant_id, id)
);
-- One send per draft, unless the earlier one is known not to have gone.
-- index-lock-ack: new table, nothing to block
CREATE UNIQUE INDEX action_one_live ON app.action (tenant_id, proposal_id)
  WHERE state NOT IN ('denied', 'rejected', 'cancelled', 'expired', 'failed');
-- index-lock-ack: new table, nothing to block
CREATE INDEX action_queue ON app.action (state, created_at) WHERE state IN ('awaiting_approval', 'approved', 'executing');

CREATE FUNCTION app.action_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
DECLARE
  who    uuid := app.current_principal();
  pr     record;
  dest   record;
  ok     record;       -- app.approval does not exist yet when this is created
  refuse text[];
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF who IS NULL THEN
      RAISE EXCEPTION 'authorization denied: a send is asked for by a person' USING ERRCODE = '42501';
    END IF;
    PERFORM app.require('action.request');
    SELECT p.receipt_id, encode(sha256(convert_to(p.payload ->> 'reply', 'UTF8')), 'hex') AS digest INTO pr
      FROM app.ai_proposal p WHERE p.tenant_id = NEW.tenant_id AND p.id = NEW.proposal_id;
    IF NOT FOUND OR pr.digest IS NULL THEN
      RAISE EXCEPTION 'action: no such draft with text' USING ERRCODE = '55000';
    END IF;
    SELECT i.connection_id, encode(sha256(convert_to(coalesce(e.url || ' ' || e.secret_ref, ''), 'UTF8')), 'hex') AS digest INTO dest
      FROM app.inbound_receipt i LEFT JOIN app.delivery_endpoint e ON e.tenant_id = i.tenant_id AND e.connection_id = i.connection_id
      WHERE i.tenant_id = NEW.tenant_id AND i.id = pr.receipt_id;
    refuse := app.send_refusals(NEW.tenant_id, NEW.proposal_id, NEW.id);
    NEW.receipt_id := pr.receipt_id;
    NEW.connection_id := dest.connection_id;
    NEW.content_sha256 := pr.digest;
    NEW.endpoint_sha256 := dest.digest;
    NEW.requested_by := who;
    NEW.refusals := refuse;
    NEW.state := CASE WHEN cardinality(refuse) = 0 THEN 'awaiting_approval' ELSE 'denied' END;
    NEW.policy_version := (SELECT max(p.version) FROM app.send_policy p WHERE p.tenant_id = NEW.tenant_id);
    NEW.outcome_code := NULL;
    NEW.provider_status := NULL;
    NEW.reconciled_by := NULL;
    NEW.reconciliation := NULL;
    NEW.created_at := now();
    NEW.started_at := NULL;
    NEW.finished_at := NULL;
    RETURN NEW;
  END IF;

  IF (NEW.proposal_id, NEW.receipt_id, NEW.connection_id, NEW.content_sha256, NEW.endpoint_sha256, NEW.requested_by, NEW.kind, NEW.created_at)
     IS DISTINCT FROM
     (OLD.proposal_id, OLD.receipt_id, OLD.connection_id, OLD.content_sha256, OLD.endpoint_sha256, OLD.requested_by, OLD.kind, OLD.created_at) THEN
    RAISE EXCEPTION 'action: what was asked for is not rewritten' USING ERRCODE = '55000';
  END IF;

  IF OLD.state = 'awaiting_approval' AND NEW.state IN ('approved', 'rejected') THEN
    IF pg_trigger_depth() < 2 THEN
      RAISE EXCEPTION 'authorization denied: only an approval record decides' USING ERRCODE = '42501';
    END IF;
  ELSIF OLD.state IN ('awaiting_approval', 'approved') AND NEW.state = 'cancelled' THEN
    IF who IS NULL THEN
      RAISE EXCEPTION 'authorization denied: a send is cancelled by a person' USING ERRCODE = '42501';
    END IF;
    PERFORM app.require(CASE WHEN who = OLD.requested_by THEN 'action.request' ELSE 'action.approve' END);
    NEW.finished_at := now();
  ELSIF OLD.state IN ('awaiting_approval', 'approved') AND NEW.state = 'expired' AND who IS NULL THEN
    NEW.finished_at := now();
  ELSIF OLD.state = 'approved' AND NEW.state = 'executing' AND who IS NULL THEN
    -- Everything is checked again at the last moment. A send that no longer qualifies is refused, not left waiting.
    PERFORM pg_advisory_xact_lock(hashtextextended('send_claim:' || OLD.tenant_id::text, 0));
    refuse := app.send_refusals(OLD.tenant_id, OLD.proposal_id, OLD.id);
    SELECT * INTO ok FROM app.approval a WHERE a.tenant_id = OLD.tenant_id AND a.action_id = OLD.id ORDER BY a.seq DESC LIMIT 1;
    IF NOT FOUND OR ok.decision <> 'approved' OR ok.content_sha256 <> OLD.content_sha256 OR ok.endpoint_sha256 <> OLD.endpoint_sha256 THEN
      refuse := refuse || 'no_approval'::text;
    ELSIF ok.expires_at <= now() THEN
      refuse := refuse || 'approval_expired'::text;
    ELSIF ok.policy_version IS DISTINCT FROM (SELECT max(p.version) FROM app.send_policy p WHERE p.tenant_id = OLD.tenant_id) THEN
      refuse := refuse || 'policy_changed'::text;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM app.ai_proposal p WHERE p.tenant_id = OLD.tenant_id AND p.id = OLD.proposal_id
                   AND encode(sha256(convert_to(p.payload ->> 'reply', 'UTF8')), 'hex') = OLD.content_sha256) THEN
      refuse := refuse || 'content_changed'::text;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM app.delivery_endpoint e WHERE e.tenant_id = OLD.tenant_id AND e.connection_id = OLD.connection_id
                   AND encode(sha256(convert_to(e.url || ' ' || e.secret_ref, 'UTF8')), 'hex') = OLD.endpoint_sha256) THEN
      refuse := refuse || 'destination_changed'::text;
    END IF;
    IF cardinality(refuse) = 0 THEN
      NEW.started_at := now();
    ELSE
      NEW.state := 'denied';
      NEW.finished_at := now();
    END IF;
    NEW.refusals := refuse;
  ELSIF OLD.state = 'executing' AND NEW.state IN ('succeeded', 'failed', 'unknown') AND who IS NULL THEN
    NEW.started_at := OLD.started_at;
    NEW.finished_at := now();
  ELSIF OLD.state = 'unknown' AND NEW.state IN ('succeeded', 'failed') THEN
    IF who IS NULL THEN
      RAISE EXCEPTION 'authorization denied: an unknown outcome is settled by a person' USING ERRCODE = '42501';
    END IF;
    PERFORM app.require('action.approve');
    IF NEW.reconciliation IS NULL THEN
      RAISE EXCEPTION 'action: say how the outcome was established' USING ERRCODE = '23514';
    END IF;
    NEW.reconciled_by := who;
  ELSE
    RAISE EXCEPTION 'action: % cannot become %', OLD.state, NEW.state USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER guard BEFORE INSERT OR UPDATE ON app.action FOR EACH ROW EXECUTE FUNCTION app.action_guard();

CREATE FUNCTION app.action_decided() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO app.policy_decision (tenant_id, action_id, stage, effect, refusals, policy_version)
    VALUES (NEW.tenant_id, NEW.id, 'request', CASE WHEN NEW.state = 'denied' THEN 'DENY' ELSE 'REQUIRE_APPROVAL' END,
            NEW.refusals, NEW.policy_version);
  ELSIF OLD.state = 'approved' AND NEW.state IN ('executing', 'denied') THEN
    INSERT INTO app.policy_decision (tenant_id, action_id, stage, effect, refusals, policy_version)
    VALUES (NEW.tenant_id, NEW.id, 'execute', CASE WHEN NEW.state = 'denied' THEN 'DENY' ELSE 'PROCEED' END,
            NEW.refusals, NEW.policy_version);
  END IF;
  RETURN NULL;
END
$$;
CREATE TRIGGER decided AFTER INSERT OR UPDATE ON app.action FOR EACH ROW EXECUTE FUNCTION app.action_decided();
CREATE TRIGGER never_removed BEFORE DELETE ON app.action FOR EACH ROW EXECUTE FUNCTION ai.never_changed();
CREATE TRIGGER record_new AFTER INSERT ON app.action FOR EACH ROW EXECUTE FUNCTION app.ai_record('action.requested');
CREATE TRIGGER record AFTER UPDATE ON app.action FOR EACH ROW EXECUTE FUNCTION app.ai_record('action.changed');

ALTER TABLE app.action ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.action FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON app.action TO mr_app USING (tenant_id = app.current_tenant()) WITH CHECK (tenant_id = app.current_tenant());
CREATE POLICY queue_discovery ON app.action FOR SELECT TO mr_maintenance USING (true);
REVOKE ALL ON app.action FROM PUBLIC;
GRANT SELECT, INSERT, UPDATE ON app.action TO mr_app;
GRANT SELECT (tenant_id, state, created_at, started_at) ON app.action TO mr_maintenance;

COMMIT;
