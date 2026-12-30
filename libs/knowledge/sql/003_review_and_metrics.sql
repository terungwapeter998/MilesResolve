-- migration: 003_review_and_metrics
-- domain: BC-06 knowledge
-- purpose: an append-only review-by date for a document, and what the worker may count for metrics
-- compatibility: expand
-- recovery: reversible: drop the table, the maintenance_counts policies and the grants to mr_maintenance
-- tenant-impact: high
-- security-review: mr_maintenance counts across tenants and reads no text; independent review pending
-- dynamic-sql-reviewed: none; EXECUTE appears only as a trigger clause
-- index-lock-ack: new table, nothing to block
-- Requires knowledge 001. A document is never updated, so a new date is a new row and the latest one holds.

BEGIN;

CREATE TABLE app.knowledge_review (
  tenant_id   uuid        NOT NULL,
  id          uuid        NOT NULL DEFAULT gen_random_uuid(),
  seq         bigint      GENERATED ALWAYS AS IDENTITY,
  document_id uuid        NOT NULL,
  review_by   date        NOT NULL,
  set_by      uuid        NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, id),
  FOREIGN KEY (tenant_id, document_id) REFERENCES app.knowledge_document (tenant_id, id)
);
CREATE INDEX knowledge_review_of ON app.knowledge_review (tenant_id, document_id, seq);

CREATE FUNCTION app.knowledge_review_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
BEGIN
  NEW.set_by := app.knowledge_person('knowledge.write');
  NEW.created_at := now();
  RETURN NEW;
END
$$;
CREATE TRIGGER guard BEFORE INSERT ON app.knowledge_review FOR EACH ROW EXECUTE FUNCTION app.knowledge_review_guard();
CREATE TRIGGER kept BEFORE UPDATE OR DELETE ON app.knowledge_review
  FOR EACH ROW EXECUTE FUNCTION app.knowledge_never_changed();

ALTER TABLE app.knowledge_review ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.knowledge_review FORCE ROW LEVEL SECURITY;
REVOKE ALL ON app.knowledge_review FROM PUBLIC;
GRANT SELECT, INSERT ON app.knowledge_review TO mr_app;
CREATE POLICY tenant_insert ON app.knowledge_review FOR INSERT TO mr_app WITH CHECK (tenant_id = app.current_tenant());
CREATE POLICY readable ON app.knowledge_review FOR SELECT TO mr_app
  USING (tenant_id = app.current_tenant() AND (SELECT app.decide('knowledge.read')) = 'ALLOW');

GRANT SELECT (tenant_id, id, document_id, state, effective_until, replaced_from, created_at) ON app.knowledge_version TO mr_maintenance;
GRANT SELECT (tenant_id, document_id, seq, review_by) ON app.knowledge_review TO mr_maintenance;
GRANT SELECT (tenant_id, created_at, passages) ON app.knowledge_retrieval TO mr_maintenance;
CREATE POLICY maintenance_counts ON app.knowledge_version FOR SELECT TO mr_maintenance USING (true);
CREATE POLICY maintenance_counts ON app.knowledge_review FOR SELECT TO mr_maintenance USING (true);
CREATE POLICY maintenance_counts ON app.knowledge_retrieval FOR SELECT TO mr_maintenance USING (true);

COMMIT;
