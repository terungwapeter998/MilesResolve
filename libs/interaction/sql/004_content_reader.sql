-- migration: 004_content_reader
-- domain: BC-03 interaction
-- purpose: a login that can read one tenant's accepted messages and nothing else, for work that needs their text
-- compatibility: expand
-- recovery: reversible: drop the policy, revoke the grants, drop the role
-- tenant-impact: high
-- security-review: docs/engineering/ai-infrastructure threat model; independent review pending
-- Requires interaction 001. The application role still cannot read message content.

BEGIN;

CREATE ROLE mr_content LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEROLE NOCREATEDB;
GRANT USAGE ON SCHEMA app, app_verify TO mr_content;
GRANT EXECUTE ON FUNCTION app.current_tenant(), app_verify.verify_tenant(text), app_verify.verify_active_tenant(text) TO mr_content;
CREATE POLICY content_reader ON app.inbound_receipt FOR SELECT TO mr_content USING (tenant_id = app.current_tenant());
GRANT SELECT (tenant_id, id, status, content_type, body) ON app.inbound_receipt TO mr_content;

COMMIT;
