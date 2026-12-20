-- Reference schema for verifying the tenant isolation design (ADR-003).
-- It is a test fixture, not the product schema. Synthetic data only.
CREATE ROLE mr_owner NOLOGIN NOSUPERUSER NOBYPASSRLS;
CREATE ROLE mr_app LOGIN NOSUPERUSER NOBYPASSRLS;
CREATE ROLE mr_dispatcher LOGIN NOSUPERUSER NOBYPASSRLS;

CREATE SCHEMA app AUTHORIZATION mr_owner;
GRANT USAGE ON SCHEMA app TO mr_app, mr_dispatcher;
SET ROLE mr_owner;

-- nullif matters: after a transaction-local setting ends, the setting reads as '' and not NULL.
CREATE FUNCTION app.current_tenant() RETURNS uuid LANGUAGE sql STABLE
AS $$ SELECT nullif(current_setting('app.tenant_id', true), '')::uuid $$;

CREATE TABLE app.customer (
  tenant_id uuid NOT NULL,
  id uuid NOT NULL,
  email text NOT NULL,
  PRIMARY KEY (tenant_id, id),
  UNIQUE (tenant_id, email)
);

CREATE TABLE app.support_case (
  tenant_id uuid NOT NULL,
  id uuid NOT NULL,
  customer_id uuid NOT NULL,
  PRIMARY KEY (tenant_id, id),
  FOREIGN KEY (tenant_id, customer_id) REFERENCES app.customer (tenant_id, id)
);

CREATE TABLE app.business_intent (
  tenant_id uuid NOT NULL,
  id uuid NOT NULL,
  resource text NOT NULL,
  action text NOT NULL,
  is_open boolean NOT NULL DEFAULT true,
  PRIMARY KEY (tenant_id, id)
);
CREATE UNIQUE INDEX one_open_intent ON app.business_intent (tenant_id, resource, action) WHERE is_open;

CREATE TABLE app.ledger (
  tenant_id uuid NOT NULL,
  seq bigint NOT NULL,
  entry text NOT NULL,
  PRIMARY KEY (tenant_id, seq)
);

CREATE TABLE app.outbox (
  tenant_id uuid NOT NULL,
  id uuid NOT NULL,
  payload_ref text NOT NULL,
  claimed boolean NOT NULL DEFAULT false,
  PRIMARY KEY (tenant_id, id)
);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['customer', 'support_case', 'business_intent', 'ledger', 'outbox'] LOOP
    EXECUTE format('ALTER TABLE app.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE app.%I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON app.%I TO mr_app '
      'USING (tenant_id = app.current_tenant()) WITH CHECK (tenant_id = app.current_tenant())', t);
  END LOOP;
END $$;

GRANT SELECT, INSERT, UPDATE, DELETE ON app.customer, app.support_case, app.business_intent TO mr_app;
GRANT SELECT, INSERT ON app.ledger TO mr_app;
GRANT SELECT, INSERT ON app.outbox TO mr_app;

-- The dispatcher reads the envelope of every tenant and nothing else.
GRANT SELECT (tenant_id, id, claimed), UPDATE (claimed) ON app.outbox TO mr_dispatcher;
CREATE POLICY dispatcher_read ON app.outbox FOR SELECT TO mr_dispatcher USING (true);
CREATE POLICY dispatcher_claim ON app.outbox FOR UPDATE TO mr_dispatcher USING (true) WITH CHECK (true);

RESET ROLE;

INSERT INTO app.customer VALUES
  ('aaaaaaaa-0000-0000-0000-000000000000', 'a0000000-0000-0000-0000-000000000001', 'one@a.example'),
  ('bbbbbbbb-0000-0000-0000-000000000000', 'b0000000-0000-0000-0000-000000000001', 'one@b.example');
INSERT INTO app.ledger VALUES
  ('aaaaaaaa-0000-0000-0000-000000000000', 1, 'a'),
  ('bbbbbbbb-0000-0000-0000-000000000000', 1, 'b');
INSERT INTO app.outbox (tenant_id, id, payload_ref) VALUES
  ('aaaaaaaa-0000-0000-0000-000000000000', 'a0000000-0000-0000-0000-000000000009', 'ref-a'),
  ('bbbbbbbb-0000-0000-0000-000000000000', 'b0000000-0000-0000-0000-000000000009', 'ref-b');
