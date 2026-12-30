-- migration: 003_manual_decisions_export_undo
-- domain: BC-04 customer
-- purpose: a person's link of a message is recorded as such; data exports are recorded; a reassignment can be undone
-- compatibility: expand
-- recovery: reversible: drop the undo table and its function, restore the two earlier check constraints while no row needs the new values
-- tenant-impact: high
-- security-review: not yet reviewed
-- Requires customer 001.

BEGIN;

ALTER TABLE app.identity_decision DROP CONSTRAINT identity_decision_outcome_check;
ALTER TABLE app.identity_decision ADD CONSTRAINT identity_decision_outcome_check CHECK (outcome IN (
  'EXACT_VERIFIED_MATCH', 'DETERMINISTIC_MATCH', 'NEW_CUSTOMER', 'PROBABLE_MATCH', 'POSSIBLE_MATCH', 'CONFLICT', 'NO_MATCH',
  'INSUFFICIENT_EVIDENCE', 'MANUAL_LINK'));
ALTER TABLE app.context_access DROP CONSTRAINT context_access_purpose_check;
ALTER TABLE app.context_access ADD CONSTRAINT context_access_purpose_check
  CHECK (purpose IN ('support', 'identity_review', 'ai_assist', 'export'));

CREATE TABLE app.customer_reassignment_undo (
  tenant_id       uuid        NOT NULL,
  reassignment_id uuid        NOT NULL,
  reason          text        NOT NULL CHECK (length(btrim(reason)) >= 20),
  actor           uuid        NOT NULL,
  at              timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, reassignment_id), -- once
  FOREIGN KEY (tenant_id, reassignment_id) REFERENCES app.customer_reassignment (tenant_id, id)
);

CREATE FUNCTION identity_resolution.undo_reassignment() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
DECLARE
  r app.customer_reassignment%ROWTYPE;
  m app.customer_merge%ROWTYPE;
BEGIN
  SELECT * INTO r FROM app.customer_reassignment x WHERE x.tenant_id = NEW.tenant_id AND x.id = NEW.reassignment_id;
  SELECT * INTO m FROM app.customer_merge x WHERE x.tenant_id = NEW.tenant_id AND x.id = r.merge_id;
  IF TG_WHEN = 'AFTER' THEN
    PERFORM identity_resolution.move(NEW.tenant_id, jsonb_build_object('identifiers', to_jsonb(r.identifiers),
      'facts', to_jsonb(r.facts), 'relationships', to_jsonb(r.relationships), 'interactions', to_jsonb(r.interactions)),
      m.source_id, m.survivor_id);
    UPDATE app.customer_entity SET state = state WHERE tenant_id = NEW.tenant_id AND id IN (m.source_id, m.survivor_id);
    RETURN NULL;
  END IF;
  NEW.actor := identity_resolution.person('customer.merge');
  NEW.at := now();
  IF r.id IS NULL THEN
    RAISE EXCEPTION 'undo: no such reassignment' USING ERRCODE = '55000';
  END IF;
  PERFORM 1 FROM app.customer_entity c WHERE c.tenant_id = NEW.tenant_id AND c.id IN (m.source_id, m.survivor_id) ORDER BY c.id FOR UPDATE;
  IF (SELECT count(*) FROM app.customer_entity c
      WHERE c.tenant_id = NEW.tenant_id AND c.id IN (m.source_id, m.survivor_id) AND c.state = 'active') <> 2 THEN
    RAISE EXCEPTION 'undo: both customers must be active' USING ERRCODE = '55000';
  END IF;
  IF (SELECT count(*) FROM app.customer_identifier i WHERE i.tenant_id = NEW.tenant_id AND i.id = ANY (r.identifiers)
        AND i.customer_id = m.source_id AND i.state <> 'unlinked') <> cardinality(r.identifiers)
     OR (SELECT count(*) FROM app.customer_fact f WHERE f.tenant_id = NEW.tenant_id AND f.id = ANY (r.facts)
        AND f.customer_id = m.source_id AND f.superseded_at IS NULL) <> cardinality(r.facts)
     OR (SELECT count(*) FROM app.customer_relationship x WHERE x.tenant_id = NEW.tenant_id AND x.id = ANY (r.relationships)
        AND m.source_id IN (x.person_id, x.organisation_id) AND x.ended_at IS NULL) <> cardinality(r.relationships)
     OR (SELECT count(*) FROM app.interaction_customer x WHERE x.tenant_id = NEW.tenant_id AND x.receipt_id = ANY (r.interactions)
        AND x.customer_id = m.source_id) <> cardinality(r.interactions) THEN
    RAISE EXCEPTION 'undo: something that was moved has changed since' USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER undo_check BEFORE INSERT ON app.customer_reassignment_undo FOR EACH ROW EXECUTE FUNCTION identity_resolution.undo_reassignment();
CREATE TRIGGER undo_apply AFTER INSERT ON app.customer_reassignment_undo FOR EACH ROW EXECUTE FUNCTION identity_resolution.undo_reassignment();
CREATE TRIGGER no_update BEFORE UPDATE OR DELETE ON app.customer_reassignment_undo
  FOR EACH ROW EXECUTE FUNCTION identity_resolution.never_removed();
CREATE TRIGGER no_truncate BEFORE TRUNCATE ON app.customer_reassignment_undo
  FOR EACH STATEMENT EXECUTE FUNCTION identity_resolution.never_removed();

ALTER TABLE app.customer_reassignment_undo ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.customer_reassignment_undo FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON app.customer_reassignment_undo TO mr_app
  USING (tenant_id = app.current_tenant()) WITH CHECK (tenant_id = app.current_tenant());
REVOKE ALL ON app.customer_reassignment_undo FROM PUBLIC;
REVOKE ALL ON FUNCTION identity_resolution.undo_reassignment() FROM PUBLIC;
GRANT SELECT, INSERT (tenant_id, reassignment_id, reason) ON app.customer_reassignment_undo TO mr_app;

COMMIT;
