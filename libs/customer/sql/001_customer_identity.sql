-- migration: 001_customer_identity
-- domain: BC-04 customer
-- purpose: customers, identifiers, evidence, decisions, duplicate review, merge and reversal, facts, relationships, erasure
-- compatibility: expand
-- recovery: reversible: before any customer data exists, drop the tables, functions, permissions, roles and event types added here
-- tenant-impact: high
-- security-review: docs/engineering/phase-9 tenant isolation assessment; independent review pending
-- dynamic-sql-reviewed: the loops over fixed table names at the end of this file
-- Requires identity 003 and events 001. Every table is tenant-owned under forced row security. The application role is the only
-- runtime writer; what it may do depends on whether a person is behind the token (docs/engineering/phase-9).

BEGIN;

-- ---- permissions and roles ---------------------------------------------------------------------------------------------------
INSERT INTO identity.permission (code, description, requires_mfa) VALUES
  ('customer.read',           'Read customers, their masked identifiers and facts', false),
  ('customer.read_sensitive', 'Read full identifier values and sensitive facts', true),
  ('customer.write',          'Create customers and record unverified identifiers, facts and relationships', false),
  ('customer.verify',         'Mark identifiers, facts and relationships as verified', true),
  ('customer.merge',          'Merge customers, reverse merges and judge duplicate candidates', true),
  ('customer.erase',          'Erase a customer''s personal data', true),
  ('customer.administer',     'Register and revoke identity sources', true);
INSERT INTO identity.role (name) VALUES ('support_agent'), ('identity_steward');
INSERT INTO identity.role_permission (role, permission)
  SELECT 'tenant_admin', code FROM identity.permission WHERE code LIKE 'customer.%';
INSERT INTO identity.role_permission (role, permission) VALUES
  ('support_agent', 'customer.read'), ('support_agent', 'customer.write'),
  ('identity_steward', 'customer.read'), ('identity_steward', 'customer.read_sensitive'), ('identity_steward', 'customer.write'),
  ('identity_steward', 'customer.verify'), ('identity_steward', 'customer.merge');

CREATE SCHEMA identity_resolution;
REVOKE ALL ON SCHEMA identity_resolution FROM PUBLIC;
GRANT USAGE ON SCHEMA identity_resolution TO mr_app;

-- Who is acting. A person must hold the permission; with no person the caller gets NULL and only what the guards allow the system.
CREATE FUNCTION identity_resolution.actor(p_permission text) RETURNS uuid LANGUAGE plpgsql STABLE
SET search_path = pg_catalog
AS $$
DECLARE
  who uuid;
BEGIN
  who := app.current_principal();
  IF who IS NOT NULL THEN
    PERFORM app.require(p_permission);
  END IF;
  RETURN who;
END
$$;
CREATE FUNCTION identity_resolution.person(p_permission text) RETURNS uuid LANGUAGE plpgsql STABLE
SET search_path = pg_catalog
AS $$
DECLARE
  who uuid;
BEGIN
  who := identity_resolution.actor(p_permission);
  IF who IS NULL THEN
    RAISE EXCEPTION 'authorization denied: % needs a person', p_permission USING ERRCODE = '42501';
  END IF;
  RETURN who;
END
$$;

CREATE FUNCTION identity_resolution.never_removed() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
BEGIN
  RAISE EXCEPTION '%: history is never removed or rewritten', TG_TABLE_NAME USING ERRCODE = '55000';
END
$$;

-- ---- customers ---------------------------------------------------------------------------------------------------------------
CREATE TABLE app.customer_entity (
  tenant_id   uuid        NOT NULL REFERENCES platform.tenant (id),
  id          uuid        NOT NULL DEFAULT gen_random_uuid(),
  kind        text        NOT NULL DEFAULT 'individual' CHECK (kind IN ('individual', 'organisation')),
  state       text        NOT NULL DEFAULT 'active' CHECK (state IN ('active', 'merged', 'erased')),
  merged_into uuid,
  created_via text        NOT NULL DEFAULT 'manual' CHECK (created_via IN ('manual', 'resolution')),
  version     integer     NOT NULL DEFAULT 1,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, id),
  FOREIGN KEY (tenant_id, merged_into) REFERENCES app.customer_entity (tenant_id, id),
  CHECK ((state = 'merged') = (merged_into IS NOT NULL)),
  CHECK (merged_into IS DISTINCT FROM id)
);

CREATE TABLE app.identity_source (
  tenant_id     uuid        NOT NULL REFERENCES platform.tenant (id),
  id            uuid        NOT NULL DEFAULT gen_random_uuid(),
  system        text        NOT NULL CHECK (system IN ('connection', 'provider', 'manual')),
  account       text        NOT NULL CHECK (length(account) BETWEEN 1 AND 200),
  label         text        NOT NULL CHECK (length(btrim(label)) BETWEEN 1 AND 100),
  authoritative boolean     NOT NULL DEFAULT false, -- may its own identifiers and verification claims be believed
  created_at    timestamptz NOT NULL DEFAULT now(),
  revoked_at    timestamptz,
  PRIMARY KEY (tenant_id, id),
  UNIQUE (tenant_id, system, account)
);

CREATE TABLE app.customer_identifier (
  tenant_id           uuid        NOT NULL,
  id                  uuid        NOT NULL DEFAULT gen_random_uuid(),
  customer_id         uuid        NOT NULL,
  kind                text        NOT NULL CHECK (kind IN ('email', 'phone', 'external')),
  namespace           text        NOT NULL DEFAULT '', -- the source id for external identifiers, empty otherwise
  value               text        CHECK (length(value) BETWEEN 1 AND 320), -- normalised; NULL only after erasure
  state               text        NOT NULL DEFAULT 'observed' CHECK (state IN ('observed', 'verified', 'unlinked')),
  source_id           uuid        NOT NULL,
  verification_method text        CHECK (length(verification_method) BETWEEN 1 AND 100),
  verified_at         timestamptz,
  first_seen_at       timestamptz NOT NULL DEFAULT now(),
  last_seen_at        timestamptz NOT NULL DEFAULT now(),
  unlinked_at         timestamptz,
  PRIMARY KEY (tenant_id, id),
  FOREIGN KEY (tenant_id, customer_id) REFERENCES app.customer_entity (tenant_id, id),
  FOREIGN KEY (tenant_id, source_id) REFERENCES app.identity_source (tenant_id, id),
  CHECK ((kind = 'external') = (namespace <> '')),
  CHECK (state <> 'verified' OR (verified_at IS NOT NULL AND verification_method IS NOT NULL)),
  CHECK (value IS NOT NULL OR state = 'unlinked')
);
-- One verified owner of a value; one live owner of a provider's identifier. Shared unverified addresses are allowed.
CREATE UNIQUE INDEX customer_identifier_verified ON app.customer_identifier (tenant_id, kind, namespace, value) WHERE state = 'verified';
CREATE UNIQUE INDEX customer_identifier_external ON app.customer_identifier (tenant_id, namespace, value)
  WHERE kind = 'external' AND state <> 'unlinked';
CREATE UNIQUE INDEX customer_identifier_once ON app.customer_identifier (tenant_id, customer_id, kind, namespace, value)
  WHERE state <> 'unlinked';
-- index-lock-ack: new table, nothing to block
CREATE INDEX customer_identifier_lookup ON app.customer_identifier (tenant_id, kind, namespace, value);

CREATE TABLE app.identity_evidence (
  tenant_id             uuid        NOT NULL,
  id                    uuid        NOT NULL DEFAULT gen_random_uuid(),
  source_id             uuid        NOT NULL,
  record_id             text        NOT NULL CHECK (record_id ~ '^[A-Za-z0-9._:-]{1,128}$'), -- a reference, never an address
  digest                text        NOT NULL CHECK (digest ~ '^[0-9a-f]{64}$'),
  normalization_version smallint    NOT NULL,
  observed_at           timestamptz NOT NULL,
  recorded_at           timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, id),
  UNIQUE (tenant_id, source_id, record_id, digest),
  FOREIGN KEY (tenant_id, source_id) REFERENCES app.identity_source (tenant_id, id)
);

CREATE TABLE app.identity_decision (
  tenant_id   uuid        NOT NULL,
  id          uuid        NOT NULL DEFAULT gen_random_uuid(),
  evidence_id uuid,
  outcome     text        NOT NULL CHECK (outcome IN ('EXACT_VERIFIED_MATCH', 'DETERMINISTIC_MATCH', 'NEW_CUSTOMER', 'PROBABLE_MATCH',
                                                      'POSSIBLE_MATCH', 'CONFLICT', 'NO_MATCH', 'INSUFFICIENT_EVIDENCE')),
  ruleset     smallint    NOT NULL,
  customer_id uuid,
  candidates  uuid[]      NOT NULL DEFAULT '{}',
  reasons     text[]      NOT NULL DEFAULT '{}',
  corrects_id uuid,
  actor       uuid,
  at          timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, id),
  FOREIGN KEY (tenant_id, evidence_id) REFERENCES app.identity_evidence (tenant_id, id),
  FOREIGN KEY (tenant_id, customer_id) REFERENCES app.customer_entity (tenant_id, id),
  FOREIGN KEY (tenant_id, corrects_id) REFERENCES app.identity_decision (tenant_id, id)
);
CREATE INDEX identity_decision_evidence ON app.identity_decision (tenant_id, evidence_id);

CREATE TABLE app.duplicate_candidate (
  tenant_id      uuid        NOT NULL,
  customer_a     uuid        NOT NULL,
  customer_b     uuid        NOT NULL,
  classification text        NOT NULL CHECK (classification IN ('shared_unverified', 'conflicting_verified')),
  decision_id    uuid,
  state          text        NOT NULL DEFAULT 'open' CHECK (state IN ('open', 'rejected', 'merged', 'superseded')),
  reviewed_by    uuid,
  review_reason  text        CHECK (length(btrim(review_reason)) >= 10),
  created_at     timestamptz NOT NULL DEFAULT now(),
  reviewed_at    timestamptz,
  PRIMARY KEY (tenant_id, customer_a, customer_b), -- one row per pair, whichever way it was found
  CHECK (customer_a < customer_b),
  FOREIGN KEY (tenant_id, customer_a) REFERENCES app.customer_entity (tenant_id, id),
  FOREIGN KEY (tenant_id, customer_b) REFERENCES app.customer_entity (tenant_id, id)
);

CREATE TABLE identity_resolution.fact_attribute (
  name           text PRIMARY KEY CHECK (name ~ '^[a-z_]+$'),
  classification text NOT NULL CHECK (classification IN ('personal', 'sensitive'))
);
INSERT INTO identity_resolution.fact_attribute VALUES ('display_name', 'personal'), ('preferred_language', 'personal'),
  ('company_name', 'personal'), ('postal_address', 'sensitive'), ('date_of_birth', 'sensitive');

CREATE TABLE app.customer_fact (
  tenant_id      uuid        NOT NULL,
  id             uuid        NOT NULL DEFAULT gen_random_uuid(),
  customer_id    uuid        NOT NULL,
  attribute      text        NOT NULL REFERENCES identity_resolution.fact_attribute (name),
  value          text        CHECK (length(value) BETWEEN 1 AND 500), -- NULL only after erasure
  source_id      uuid        NOT NULL,
  verification   text        NOT NULL DEFAULT 'unverified' CHECK (verification IN ('unverified', 'verified')),
  effective_from timestamptz NOT NULL DEFAULT now(), -- when it became true
  recorded_at    timestamptz NOT NULL DEFAULT now(), -- when we learned it
  superseded_at  timestamptz,
  superseded_by  uuid,
  PRIMARY KEY (tenant_id, id),
  FOREIGN KEY (tenant_id, customer_id) REFERENCES app.customer_entity (tenant_id, id),
  FOREIGN KEY (tenant_id, source_id) REFERENCES app.identity_source (tenant_id, id),
  FOREIGN KEY (tenant_id, superseded_by) REFERENCES app.customer_fact (tenant_id, id),
  CHECK ((superseded_at IS NULL) = (superseded_by IS NULL))
);
CREATE INDEX customer_fact_current ON app.customer_fact (tenant_id, customer_id, attribute) WHERE superseded_at IS NULL;

CREATE TABLE app.customer_relationship (
  tenant_id       uuid        NOT NULL,
  id              uuid        NOT NULL DEFAULT gen_random_uuid(),
  person_id       uuid        NOT NULL,
  organisation_id uuid        NOT NULL,
  relation        text        NOT NULL CHECK (relation IN ('authorised_contact', 'billing_contact', 'shipping_contact', 'representative', 'owner')),
  source_id       uuid        NOT NULL,
  verification    text        NOT NULL DEFAULT 'unverified' CHECK (verification IN ('unverified', 'verified')),
  effective_from  timestamptz NOT NULL DEFAULT now(),
  recorded_at     timestamptz NOT NULL DEFAULT now(),
  ended_at        timestamptz,
  PRIMARY KEY (tenant_id, id),
  FOREIGN KEY (tenant_id, person_id) REFERENCES app.customer_entity (tenant_id, id),
  FOREIGN KEY (tenant_id, organisation_id) REFERENCES app.customer_entity (tenant_id, id),
  FOREIGN KEY (tenant_id, source_id) REFERENCES app.identity_source (tenant_id, id)
);

-- Which customer an interaction was associated with. An interaction with no row has no established customer.
CREATE TABLE app.interaction_customer (
  tenant_id   uuid        NOT NULL,
  receipt_id  uuid        NOT NULL, -- owned by BC-03; referenced by id only
  customer_id uuid        NOT NULL,
  decision_id uuid        NOT NULL,
  linked_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, receipt_id),
  FOREIGN KEY (tenant_id, customer_id) REFERENCES app.customer_entity (tenant_id, id),
  FOREIGN KEY (tenant_id, decision_id) REFERENCES app.identity_decision (tenant_id, id)
);
CREATE INDEX interaction_customer_by_customer ON app.interaction_customer (tenant_id, customer_id, linked_at);

CREATE TABLE app.customer_merge (
  tenant_id       uuid        NOT NULL,
  id              uuid        NOT NULL DEFAULT gen_random_uuid(),
  source_id       uuid        NOT NULL,
  survivor_id     uuid        NOT NULL,
  reason          text        NOT NULL CHECK (length(btrim(reason)) >= 20),
  actor           uuid        NOT NULL,
  at              timestamptz NOT NULL DEFAULT now(),
  moved           jsonb       NOT NULL DEFAULT '{}', -- exactly what changed owner, so that it can be given back
  reversed_at     timestamptz,
  reversed_by     uuid,
  reversal_reason text        CHECK (length(btrim(reversal_reason)) >= 20),
  PRIMARY KEY (tenant_id, id),
  CHECK (source_id <> survivor_id),
  CHECK ((reversed_at IS NULL) = (reversed_by IS NULL) AND (reversed_at IS NULL) = (reversal_reason IS NULL)),
  FOREIGN KEY (tenant_id, source_id) REFERENCES app.customer_entity (tenant_id, id),
  FOREIGN KEY (tenant_id, survivor_id) REFERENCES app.customer_entity (tenant_id, id)
);

CREATE TABLE app.customer_erasure (
  tenant_id   uuid        NOT NULL,
  id          uuid        NOT NULL DEFAULT gen_random_uuid(),
  customer_id uuid        NOT NULL,
  cause       text        NOT NULL DEFAULT 'request' CHECK (cause IN ('request', 'retention')),
  reason      text        NOT NULL CHECK (length(btrim(reason)) >= 20),
  actor       uuid,
  at          timestamptz NOT NULL DEFAULT now(),
  CHECK ((cause = 'request') = (actor IS NOT NULL)),
  PRIMARY KEY (tenant_id, id),
  FOREIGN KEY (tenant_id, customer_id) REFERENCES app.customer_entity (tenant_id, id)
);

CREATE TABLE app.context_access (
  tenant_id    uuid        NOT NULL,
  id           uuid        NOT NULL DEFAULT gen_random_uuid(),
  customer_id  uuid        NOT NULL,
  principal_id uuid        NOT NULL,
  purpose      text        NOT NULL CHECK (purpose IN ('support', 'identity_review', 'ai_assist')),
  categories   text[]      NOT NULL,
  sensitive    boolean     NOT NULL,
  at           timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, id),
  FOREIGN KEY (tenant_id, customer_id) REFERENCES app.customer_entity (tenant_id, id)
);

-- How long a customer with no activity is kept. No row, or NULL, means nothing is erased automatically.
CREATE TABLE app.customer_retention (
  tenant_id     uuid        NOT NULL REFERENCES platform.tenant (id),
  inactive_days integer     CHECK (inactive_days BETWEEN 30 AND 3650),
  set_by        uuid        NOT NULL,
  set_at        timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id)
);

-- What a person moved back to the source of a reversed merge, out of what arrived while the two were one.
CREATE TABLE app.customer_reassignment (
  tenant_id     uuid        NOT NULL,
  id            uuid        NOT NULL DEFAULT gen_random_uuid(),
  merge_id      uuid        NOT NULL,
  identifiers   uuid[]      NOT NULL DEFAULT '{}',
  facts         uuid[]      NOT NULL DEFAULT '{}',
  relationships uuid[]      NOT NULL DEFAULT '{}',
  interactions  uuid[]      NOT NULL DEFAULT '{}', -- receipt ids
  reason        text        NOT NULL CHECK (length(btrim(reason)) >= 20),
  actor         uuid        NOT NULL,
  at            timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, id),
  CHECK (cardinality(identifiers) + cardinality(facts) + cardinality(relationships) + cardinality(interactions) > 0),
  FOREIGN KEY (tenant_id, merge_id) REFERENCES app.customer_merge (tenant_id, id)
);
-- index-lock-ack: new table, nothing to block
CREATE INDEX identity_decision_at ON app.identity_decision (at);

-- ---- guards ------------------------------------------------------------------------------------------------------------------
-- pg_trigger_depth() > 1 means "changed by the merge, reversal or erasure trigger", which is the only way ownership or
-- lifecycle changes. The application cannot create triggers.
CREATE FUNCTION identity_resolution.customer_guard() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM identity_resolution.actor('customer.write');
    IF NEW.state <> 'active' OR NEW.merged_into IS NOT NULL THEN
      RAISE EXCEPTION 'customer: starts active' USING ERRCODE = '55000';
    END IF;
    RETURN NEW;
  END IF;
  IF (NEW.tenant_id, NEW.id, NEW.kind, NEW.created_via, NEW.created_at) IS DISTINCT FROM
     (OLD.tenant_id, OLD.id, OLD.kind, OLD.created_via, OLD.created_at) THEN
    RAISE EXCEPTION 'customer: immutable column' USING ERRCODE = '55000';
  END IF;
  IF OLD.state = 'erased' THEN
    RAISE EXCEPTION 'customer: erased is final' USING ERRCODE = '55000';
  END IF;
  IF (NEW.state, NEW.merged_into) IS DISTINCT FROM (OLD.state, OLD.merged_into) AND pg_trigger_depth() < 2 THEN
    RAISE EXCEPTION 'customer: state changes only through a merge, reversal or erasure' USING ERRCODE = '42501';
  END IF;
  NEW.version := OLD.version + 1;
  NEW.updated_at := now();
  RETURN NEW;
END
$$;
CREATE TRIGGER customer_guard BEFORE INSERT OR UPDATE ON app.customer_entity
  FOR EACH ROW EXECUTE FUNCTION identity_resolution.customer_guard();

CREATE FUNCTION identity_resolution.source_guard() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
BEGIN
  IF current_user = 'mr_app' THEN
    PERFORM identity_resolution.person('customer.administer');
  END IF;
  IF TG_OP = 'UPDATE' AND (OLD.revoked_at IS NOT NULL
      OR (to_jsonb(NEW) - 'label' - 'revoked_at') <> (to_jsonb(OLD) - 'label' - 'revoked_at')) THEN
    RAISE EXCEPTION 'source: only the label and revocation change, and revocation is final' USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER source_guard BEFORE INSERT OR UPDATE ON app.identity_source
  FOR EACH ROW EXECUTE FUNCTION identity_resolution.source_guard();

-- May the system (no person) treat this identifier as verified? Only a provider's own identifier, from a live authoritative source.
CREATE FUNCTION identity_resolution.source_speaks_for(p_source uuid, p_kind text, p_namespace text) RETURNS boolean
LANGUAGE sql STABLE SET search_path = pg_catalog
AS $$
  SELECT p_kind = 'external' AND p_namespace = p_source::text AND EXISTS (
    SELECT 1 FROM app.identity_source s
    WHERE s.tenant_id = app.current_tenant() AND s.id = p_source AND s.authoritative AND s.revoked_at IS NULL)
$$;

CREATE FUNCTION identity_resolution.identifier_guard() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
DECLARE
  who    uuid;
  owner  text;
BEGIN
  IF TG_OP = 'INSERT' THEN
    SELECT c.state INTO owner FROM app.customer_entity c WHERE c.tenant_id = NEW.tenant_id AND c.id = NEW.customer_id FOR SHARE;
    IF owner IS DISTINCT FROM 'active' THEN
      RAISE EXCEPTION 'identifier: the customer is not active' USING ERRCODE = '55000';
    END IF;
    IF NEW.state = 'unlinked' THEN
      RAISE EXCEPTION 'identifier: cannot start unlinked' USING ERRCODE = '55000';
    END IF;
    who := identity_resolution.actor(CASE NEW.state WHEN 'verified' THEN 'customer.verify' ELSE 'customer.write' END);
    IF NEW.state = 'verified' THEN
      IF who IS NULL AND NOT identity_resolution.source_speaks_for(NEW.source_id, NEW.kind, NEW.namespace) THEN
        RAISE EXCEPTION 'authorization denied: this source cannot verify that identifier' USING ERRCODE = '42501';
      END IF;
      NEW.verified_at := now();
    END IF;
    RETURN NEW;
  END IF;
  IF (NEW.tenant_id, NEW.id, NEW.kind, NEW.namespace, NEW.source_id, NEW.first_seen_at) IS DISTINCT FROM
     (OLD.tenant_id, OLD.id, OLD.kind, OLD.namespace, OLD.source_id, OLD.first_seen_at) THEN
    RAISE EXCEPTION 'identifier: immutable column' USING ERRCODE = '55000';
  END IF;
  IF pg_trigger_depth() > 1 THEN
    RETURN NEW; -- merge, reversal, erasure
  END IF;
  IF NEW.customer_id <> OLD.customer_id OR NEW.value IS DISTINCT FROM OLD.value THEN
    RAISE EXCEPTION 'identifier: owner and value change only through a merge, reversal or erasure' USING ERRCODE = '42501';
  END IF;
  IF OLD.state = 'unlinked' THEN
    RAISE EXCEPTION 'identifier: unlinked is final' USING ERRCODE = '55000';
  END IF;
  IF NEW.state = OLD.state THEN
    IF (NEW.verified_at, NEW.verification_method) IS DISTINCT FROM (OLD.verified_at, OLD.verification_method) THEN
      RAISE EXCEPTION 'identifier: verification is recorded once' USING ERRCODE = '55000';
    END IF;
  ELSIF NEW.state = 'verified' THEN
    who := identity_resolution.actor('customer.verify');
    IF who IS NULL AND NOT identity_resolution.source_speaks_for(OLD.source_id, OLD.kind, OLD.namespace) THEN
      RAISE EXCEPTION 'authorization denied: this source cannot verify that identifier' USING ERRCODE = '42501';
    END IF;
    NEW.verified_at := now();
  ELSIF NEW.state = 'unlinked' THEN
    PERFORM identity_resolution.person(CASE OLD.state WHEN 'verified' THEN 'customer.verify' ELSE 'customer.write' END);
    NEW.unlinked_at := now();
  ELSE
    RAISE EXCEPTION 'identifier: illegal transition % to %', OLD.state, NEW.state USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER identifier_guard BEFORE INSERT OR UPDATE ON app.customer_identifier
  FOR EACH ROW EXECUTE FUNCTION identity_resolution.identifier_guard();

CREATE FUNCTION identity_resolution.fact_guard() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
DECLARE
  who uuid;
  replacement app.customer_fact%ROWTYPE;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.superseded_at IS NOT NULL THEN
      RAISE EXCEPTION 'fact: starts current' USING ERRCODE = '55000';
    END IF;
    IF NEW.verification = 'verified' THEN
      PERFORM identity_resolution.person('customer.verify');
    ELSE
      PERFORM identity_resolution.actor('customer.write');
    END IF;
    RETURN NEW;
  END IF;
  IF pg_trigger_depth() > 1 THEN
    RETURN NEW;
  END IF;
  IF (to_jsonb(NEW) - 'superseded_at' - 'superseded_by') <> (to_jsonb(OLD) - 'superseded_at' - 'superseded_by')
     OR OLD.superseded_at IS NOT NULL OR NEW.superseded_by IS NULL THEN
    RAISE EXCEPTION 'fact: corrected by a newer fact, never rewritten' USING ERRCODE = '55000';
  END IF;
  SELECT * INTO replacement FROM app.customer_fact f WHERE f.tenant_id = OLD.tenant_id AND f.id = NEW.superseded_by;
  IF replacement.customer_id IS DISTINCT FROM OLD.customer_id OR replacement.attribute IS DISTINCT FROM OLD.attribute THEN
    RAISE EXCEPTION 'fact: the replacement must describe the same attribute of the same customer' USING ERRCODE = '55000';
  END IF;
  who := identity_resolution.actor(CASE OLD.verification WHEN 'verified' THEN 'customer.verify' ELSE 'customer.write' END);
  IF who IS NULL AND (OLD.verification = 'verified' OR replacement.source_id <> OLD.source_id) THEN
    RAISE EXCEPTION 'authorization denied: the system replaces only its own unverified facts' USING ERRCODE = '42501';
  END IF;
  NEW.superseded_at := now();
  RETURN NEW;
END
$$;
CREATE TRIGGER fact_guard BEFORE INSERT OR UPDATE ON app.customer_fact
  FOR EACH ROW EXECUTE FUNCTION identity_resolution.fact_guard();

CREATE FUNCTION identity_resolution.relationship_guard() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
BEGIN
  IF pg_trigger_depth() > 1 THEN
    RETURN NEW;
  END IF;
  -- A verified relationship needs customer.verify to make, change or end.
  PERFORM identity_resolution.person(CASE WHEN NEW.verification = 'verified' OR (TG_OP = 'UPDATE' AND OLD.verification = 'verified')
                                          THEN 'customer.verify' ELSE 'customer.write' END);
  IF TG_OP = 'UPDATE' THEN
    IF OLD.verification = 'verified' AND NEW.verification <> 'verified' THEN
      RAISE EXCEPTION 'relationship: verification is not withdrawn, the relationship is ended' USING ERRCODE = '55000';
    END IF;
    IF OLD.ended_at IS NOT NULL OR (to_jsonb(NEW) - 'ended_at' - 'verification') <> (to_jsonb(OLD) - 'ended_at' - 'verification') THEN
      RAISE EXCEPTION 'relationship: only verification and ending change' USING ERRCODE = '55000';
    END IF;
  ELSIF NOT EXISTS (SELECT 1 FROM app.customer_entity p, app.customer_entity o
                    WHERE p.tenant_id = NEW.tenant_id AND p.id = NEW.person_id AND p.kind = 'individual' AND p.state = 'active'
                      AND o.tenant_id = NEW.tenant_id AND o.id = NEW.organisation_id AND o.kind = 'organisation' AND o.state = 'active') THEN
    RAISE EXCEPTION 'relationship: needs an active person and an active organisation' USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER relationship_guard BEFORE INSERT OR UPDATE ON app.customer_relationship
  FOR EACH ROW EXECUTE FUNCTION identity_resolution.relationship_guard();

CREATE FUNCTION identity_resolution.decision_actor() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
BEGIN
  IF current_user = 'mr_app' THEN
    NEW.actor := app.current_principal(); -- whoever the token says, not whoever the row claims
  END IF;
  NEW.at := now();
  RETURN NEW;
END
$$;
CREATE TRIGGER decision_actor BEFORE INSERT ON app.identity_decision
  FOR EACH ROW EXECUTE FUNCTION identity_resolution.decision_actor();

CREATE FUNCTION identity_resolution.candidate_guard() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.state := 'open';
    NEW.reviewed_by := NULL;
    NEW.review_reason := NULL;
    NEW.reviewed_at := NULL;
    RETURN NEW;
  END IF;
  IF pg_trigger_depth() > 1 THEN
    RETURN NEW;
  END IF;
  IF NEW.state NOT IN ('open', 'rejected') OR OLD.state NOT IN ('open', 'rejected') OR NEW.state = OLD.state THEN
    RAISE EXCEPTION 'candidate: a person only rejects or reopens; merged comes from merging' USING ERRCODE = '55000';
  END IF;
  NEW.reviewed_by := identity_resolution.person('customer.merge');
  NEW.reviewed_at := now();
  IF NEW.review_reason IS NULL THEN
    RAISE EXCEPTION 'candidate: a reason is required' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER candidate_guard BEFORE INSERT OR UPDATE ON app.duplicate_candidate
  FOR EACH ROW EXECUTE FUNCTION identity_resolution.candidate_guard();

-- ---- merge and reversal ------------------------------------------------------------------------------------------------------
CREATE FUNCTION identity_resolution.merge_check() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
DECLARE
  s app.customer_entity%ROWTYPE;
  t app.customer_entity%ROWTYPE;
BEGIN
  NEW.actor := identity_resolution.person('customer.merge');
  NEW.at := now();
  NEW.reversed_at := NULL;
  NEW.reversed_by := NULL;
  NEW.reversal_reason := NULL;
  -- both rows, always in id order, so two opposite merges cannot deadlock or both succeed
  PERFORM 1 FROM app.customer_entity c WHERE c.tenant_id = NEW.tenant_id AND c.id IN (NEW.source_id, NEW.survivor_id)
    ORDER BY c.id FOR UPDATE;
  SELECT * INTO s FROM app.customer_entity c WHERE c.tenant_id = NEW.tenant_id AND c.id = NEW.source_id;
  SELECT * INTO t FROM app.customer_entity c WHERE c.tenant_id = NEW.tenant_id AND c.id = NEW.survivor_id;
  IF s.state IS DISTINCT FROM 'active' OR t.state IS DISTINCT FROM 'active' THEN
    RAISE EXCEPTION 'merge: both customers must exist and be active' USING ERRCODE = '55000';
  END IF;
  IF s.kind <> t.kind THEN
    RAISE EXCEPTION 'merge: an individual and an organisation are not one customer' USING ERRCODE = '55000';
  END IF;
  IF EXISTS (SELECT 1 FROM app.customer_identifier a JOIN app.customer_identifier b
               ON b.tenant_id = a.tenant_id AND b.kind = 'external' AND b.namespace = a.namespace AND b.value <> a.value
             WHERE a.tenant_id = NEW.tenant_id AND a.customer_id = NEW.source_id AND b.customer_id = NEW.survivor_id
               AND a.kind = 'external' AND a.state <> 'unlinked' AND b.state <> 'unlinked') THEN
    RAISE EXCEPTION 'merge: one provider knows these as two different customers' USING ERRCODE = '55000';
  END IF;
  NEW.moved := jsonb_build_object(
    'identifiers', (SELECT coalesce(jsonb_agg(i.id), '[]') FROM app.customer_identifier i
                    WHERE i.tenant_id = NEW.tenant_id AND i.customer_id = NEW.source_id AND i.state <> 'unlinked'
                      AND NOT EXISTS (SELECT 1 FROM app.customer_identifier d WHERE d.tenant_id = i.tenant_id
                                      AND d.customer_id = NEW.survivor_id AND d.kind = i.kind AND d.namespace = i.namespace
                                      AND d.value = i.value AND d.state <> 'unlinked')),
    'facts', (SELECT coalesce(jsonb_agg(f.id), '[]') FROM app.customer_fact f
              WHERE f.tenant_id = NEW.tenant_id AND f.customer_id = NEW.source_id AND f.superseded_at IS NULL),
    'relationships', (SELECT coalesce(jsonb_agg(r.id), '[]') FROM app.customer_relationship r
                      WHERE r.tenant_id = NEW.tenant_id AND r.ended_at IS NULL AND NEW.source_id IN (r.person_id, r.organisation_id)),
    'interactions', (SELECT coalesce(jsonb_agg(x.receipt_id), '[]') FROM app.interaction_customer x
                     WHERE x.tenant_id = NEW.tenant_id AND x.customer_id = NEW.source_id));
  RETURN NEW;
END
$$;

CREATE FUNCTION identity_resolution.move(p_tenant uuid, p_moved jsonb, p_from uuid, p_to uuid) RETURNS void LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
BEGIN
  UPDATE app.customer_identifier SET customer_id = p_to
    WHERE tenant_id = p_tenant AND customer_id = p_from AND id IN (SELECT x::uuid FROM jsonb_array_elements_text(p_moved->'identifiers') x);
  UPDATE app.customer_fact SET customer_id = p_to
    WHERE tenant_id = p_tenant AND customer_id = p_from AND id IN (SELECT x::uuid FROM jsonb_array_elements_text(p_moved->'facts') x);
  UPDATE app.customer_relationship SET person_id = CASE WHEN person_id = p_from THEN p_to ELSE person_id END,
      organisation_id = CASE WHEN organisation_id = p_from THEN p_to ELSE organisation_id END
    WHERE tenant_id = p_tenant AND id IN (SELECT x::uuid FROM jsonb_array_elements_text(p_moved->'relationships') x);
  UPDATE app.interaction_customer SET customer_id = p_to
    WHERE tenant_id = p_tenant AND customer_id = p_from AND receipt_id IN (SELECT x::uuid FROM jsonb_array_elements_text(p_moved->'interactions') x);
END
$$;

CREATE FUNCTION identity_resolution.merge_apply() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
BEGIN
  PERFORM identity_resolution.move(NEW.tenant_id, NEW.moved, NEW.source_id, NEW.survivor_id);
  UPDATE app.customer_entity SET state = 'merged', merged_into = NEW.survivor_id WHERE tenant_id = NEW.tenant_id AND id = NEW.source_id;
  UPDATE app.customer_entity SET state = state WHERE tenant_id = NEW.tenant_id AND id = NEW.survivor_id; -- new version
  UPDATE app.duplicate_candidate SET state = CASE
      WHEN least(NEW.source_id, NEW.survivor_id) = customer_a AND greatest(NEW.source_id, NEW.survivor_id) = customer_b THEN 'merged'
      ELSE 'superseded' END
    WHERE tenant_id = NEW.tenant_id AND state = 'open' AND NEW.source_id IN (customer_a, customer_b);
  RETURN NULL;
END
$$;

CREATE FUNCTION identity_resolution.merge_reverse() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
BEGIN
  IF OLD.reversed_at IS NOT NULL OR (to_jsonb(NEW) - 'reversed_at' - 'reversed_by' - 'reversal_reason')
       <> (to_jsonb(OLD) - 'reversed_at' - 'reversed_by' - 'reversal_reason') THEN
    RAISE EXCEPTION 'merge: only one reversal, and nothing else changes' USING ERRCODE = '55000';
  END IF;
  NEW.reversed_by := identity_resolution.person('customer.merge');
  NEW.reversed_at := now();
  IF NEW.reversal_reason IS NULL THEN
    RAISE EXCEPTION 'merge: a reason is required' USING ERRCODE = '23514';
  END IF;
  PERFORM 1 FROM app.customer_entity c WHERE c.tenant_id = OLD.tenant_id AND c.id IN (OLD.source_id, OLD.survivor_id) ORDER BY c.id FOR UPDATE;
  IF NOT EXISTS (SELECT 1 FROM app.customer_entity s, app.customer_entity t
                 WHERE s.tenant_id = OLD.tenant_id AND s.id = OLD.source_id AND s.merged_into = OLD.survivor_id
                   AND t.tenant_id = OLD.tenant_id AND t.id = OLD.survivor_id AND t.state = 'active') THEN
    RAISE EXCEPTION 'merge: reverse the later merge or erasure first' USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END
$$;
CREATE FUNCTION identity_resolution.merge_restore() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
BEGIN
  UPDATE app.customer_entity SET state = 'active', merged_into = NULL WHERE tenant_id = NEW.tenant_id AND id = NEW.source_id;
  PERFORM identity_resolution.move(NEW.tenant_id, NEW.moved, NEW.survivor_id, NEW.source_id);
  UPDATE app.duplicate_candidate SET state = 'open'
    WHERE tenant_id = NEW.tenant_id AND state = 'merged'
      AND customer_a = least(NEW.source_id, NEW.survivor_id) AND customer_b = greatest(NEW.source_id, NEW.survivor_id);
  RETURN NULL;
END
$$;
CREATE TRIGGER merge_check BEFORE INSERT ON app.customer_merge FOR EACH ROW EXECUTE FUNCTION identity_resolution.merge_check();
CREATE TRIGGER merge_apply AFTER INSERT ON app.customer_merge FOR EACH ROW EXECUTE FUNCTION identity_resolution.merge_apply();
CREATE TRIGGER merge_reverse BEFORE UPDATE ON app.customer_merge FOR EACH ROW EXECUTE FUNCTION identity_resolution.merge_reverse();
CREATE TRIGGER merge_restore AFTER UPDATE ON app.customer_merge FOR EACH ROW EXECUTE FUNCTION identity_resolution.merge_restore();

-- ---- erasure -----------------------------------------------------------------------------------------------------------------
CREATE FUNCTION identity_resolution.erase() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
DECLARE
  family uuid[];
BEGIN
  IF TG_WHEN = 'BEFORE' THEN
    IF NEW.cause = 'retention' THEN -- the system, and only for a customer the database agrees has expired
      IF app.current_principal() IS NOT NULL OR NOT identity_resolution.expired(NEW.customer_id) THEN
        RAISE EXCEPTION 'erasure: the customer is not past its retention period' USING ERRCODE = '42501';
      END IF;
      NEW.actor := NULL;
    ELSE
      NEW.actor := identity_resolution.person('customer.erase');
    END IF;
    NEW.at := now();
    RETURN NEW;
  END IF;
  -- the customer and everything ever merged into it
  WITH RECURSIVE f AS (
    SELECT NEW.customer_id AS id
    UNION SELECT c.id FROM app.customer_entity c JOIN f ON c.merged_into = f.id WHERE c.tenant_id = NEW.tenant_id
  ) SELECT array_agg(id) INTO family FROM f;
  UPDATE app.customer_identifier SET value = NULL, state = 'unlinked', unlinked_at = now()
    WHERE tenant_id = NEW.tenant_id AND customer_id = ANY (family);
  UPDATE app.customer_fact SET value = NULL WHERE tenant_id = NEW.tenant_id AND customer_id = ANY (family);
  UPDATE app.customer_relationship SET ended_at = coalesce(ended_at, now())
    WHERE tenant_id = NEW.tenant_id AND (person_id = ANY (family) OR organisation_id = ANY (family));
  UPDATE app.duplicate_candidate SET state = 'superseded'
    WHERE tenant_id = NEW.tenant_id AND state = 'open' AND (customer_a = ANY (family) OR customer_b = ANY (family));
  UPDATE app.customer_entity SET state = 'erased', merged_into = NULL WHERE tenant_id = NEW.tenant_id AND id = ANY (family) AND state <> 'erased';
  RETURN NULL;
END
$$;
-- Expired: a period is set, nothing about the customer or anything merged into it is newer, and no message of theirs is held.
CREATE FUNCTION identity_resolution.expired(p_customer uuid) RETURNS boolean LANGUAGE plpgsql STABLE
SET search_path = pg_catalog
AS $$
DECLARE
  family uuid[];
  cutoff timestamptz;
BEGIN
  SELECT now() - make_interval(days => r.inactive_days) INTO cutoff FROM app.customer_retention r
    WHERE r.tenant_id = app.current_tenant() AND r.inactive_days IS NOT NULL;
  IF cutoff IS NULL OR NOT EXISTS (SELECT 1 FROM app.customer_entity c
       WHERE c.tenant_id = app.current_tenant() AND c.id = p_customer AND c.state = 'active') THEN
    RETURN false;
  END IF;
  WITH RECURSIVE f AS (
    SELECT p_customer AS id
    UNION SELECT c.id FROM app.customer_entity c JOIN f ON c.merged_into = f.id WHERE c.tenant_id = app.current_tenant()
  ) SELECT array_agg(id) INTO family FROM f;
  RETURN NOT EXISTS (SELECT 1 FROM app.customer_entity c WHERE c.id = ANY (family) AND c.created_at >= cutoff)
     AND NOT EXISTS (SELECT 1 FROM app.customer_identifier i WHERE i.customer_id = ANY (family) AND i.last_seen_at >= cutoff)
     AND NOT EXISTS (SELECT 1 FROM app.customer_fact x WHERE x.customer_id = ANY (family) AND x.recorded_at >= cutoff)
     AND NOT EXISTS (SELECT 1 FROM app.customer_relationship x
                     WHERE (x.person_id = ANY (family) OR x.organisation_id = ANY (family)) AND x.recorded_at >= cutoff)
     AND NOT EXISTS (SELECT 1 FROM app.interaction_customer x WHERE x.customer_id = ANY (family) AND x.linked_at >= cutoff)
     AND NOT EXISTS (SELECT 1 FROM app.interaction_customer x
                     JOIN app.content_hold h ON h.tenant_id = x.tenant_id AND h.receipt_id = x.receipt_id AND h.released_at IS NULL
                     WHERE x.customer_id = ANY (family));
END
$$;
CREATE FUNCTION identity_resolution.due(p_limit integer) RETURNS SETOF uuid LANGUAGE sql STABLE
SET search_path = pg_catalog
AS $$
  SELECT c.id FROM app.customer_entity c
  JOIN app.customer_retention r ON r.tenant_id = c.tenant_id AND c.created_at < now() - make_interval(days => r.inactive_days)
  WHERE c.tenant_id = app.current_tenant() AND c.state = 'active' AND identity_resolution.expired(c.id)
  ORDER BY c.created_at LIMIT p_limit
$$;

-- BC-03 asks this to erase the content of an erased customer's messages (holds are its own concern).
CREATE FUNCTION identity_resolution.receipts_of_erased_customers() RETURNS TABLE (tenant_id uuid, receipt_id uuid)
LANGUAGE sql STABLE SET search_path = pg_catalog
AS $$
  SELECT x.tenant_id, x.receipt_id FROM app.interaction_customer x
  JOIN app.customer_entity c ON c.tenant_id = x.tenant_id AND c.id = x.customer_id AND c.state = 'erased'
$$;

-- Counts for monitoring, across tenants. No identifiers, names or tenant ids.
CREATE FUNCTION identity_resolution.stats() RETURNS TABLE (metric text, label text, value bigint)
LANGUAGE sql STABLE SET search_path = pg_catalog
AS $$
  SELECT 'decisions', d.outcome, count(*) FROM app.identity_decision d WHERE d.at > now() - interval '15 minutes' GROUP BY d.outcome
  UNION ALL
  SELECT 'open_candidates', c.classification, count(*) FROM app.duplicate_candidate c WHERE c.state = 'open' GROUP BY c.classification
  UNION ALL
  SELECT 'merges', 'merged', count(*) FROM app.customer_merge m WHERE m.at > now() - interval '1 hour'
  UNION ALL
  SELECT 'merges', 'reversed', count(*) FROM app.customer_merge m WHERE m.reversed_at > now() - interval '1 hour'
  UNION ALL
  SELECT 'erasures', e.cause, count(*) FROM app.customer_erasure e WHERE e.at > now() - interval '1 hour' GROUP BY e.cause
$$;

CREATE FUNCTION identity_resolution.retention_guard() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
BEGIN
  NEW.set_by := identity_resolution.person('customer.erase'); -- a shorter period destroys data
  NEW.set_at := now();
  RETURN NEW;
END
$$;
CREATE TRIGGER retention_setting_guard BEFORE INSERT OR UPDATE ON app.customer_retention
  FOR EACH ROW EXECUTE FUNCTION identity_resolution.retention_guard();

-- Only what arrived on the survivor between the merge and its reversal may be moved, and only to the source.
CREATE FUNCTION identity_resolution.reassign() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
DECLARE
  m app.customer_merge%ROWTYPE;
BEGIN
  IF TG_WHEN = 'AFTER' THEN
    SELECT * INTO m FROM app.customer_merge x WHERE x.tenant_id = NEW.tenant_id AND x.id = NEW.merge_id;
    PERFORM identity_resolution.move(NEW.tenant_id, jsonb_build_object('identifiers', to_jsonb(NEW.identifiers),
      'facts', to_jsonb(NEW.facts), 'relationships', to_jsonb(NEW.relationships), 'interactions', to_jsonb(NEW.interactions)),
      m.survivor_id, m.source_id);
    UPDATE app.customer_entity SET state = state WHERE tenant_id = NEW.tenant_id AND id IN (m.source_id, m.survivor_id);
    RETURN NULL;
  END IF;
  NEW.actor := identity_resolution.person('customer.merge');
  NEW.at := now();
  SELECT * INTO m FROM app.customer_merge x WHERE x.tenant_id = NEW.tenant_id AND x.id = NEW.merge_id;
  IF m.reversed_at IS NULL THEN
    RAISE EXCEPTION 'reassignment: the merge has not been reversed' USING ERRCODE = '55000';
  END IF;
  PERFORM 1 FROM app.customer_entity c WHERE c.tenant_id = NEW.tenant_id AND c.id IN (m.source_id, m.survivor_id) ORDER BY c.id FOR UPDATE;
  IF (SELECT count(*) FROM app.customer_entity c
      WHERE c.tenant_id = NEW.tenant_id AND c.id IN (m.source_id, m.survivor_id) AND c.state = 'active') <> 2 THEN
    RAISE EXCEPTION 'reassignment: both customers must be active' USING ERRCODE = '55000';
  END IF;
  IF (SELECT count(*) FROM app.customer_identifier i WHERE i.tenant_id = NEW.tenant_id AND i.id = ANY (NEW.identifiers)
        AND i.customer_id = m.survivor_id AND i.state <> 'unlinked' AND i.first_seen_at > m.at AND i.first_seen_at <= m.reversed_at)
       <> cardinality(NEW.identifiers)
     OR (SELECT count(*) FROM app.customer_fact f WHERE f.tenant_id = NEW.tenant_id AND f.id = ANY (NEW.facts)
        AND f.customer_id = m.survivor_id AND f.superseded_at IS NULL AND f.recorded_at > m.at AND f.recorded_at <= m.reversed_at)
       <> cardinality(NEW.facts)
     OR (SELECT count(*) FROM app.customer_relationship r WHERE r.tenant_id = NEW.tenant_id AND r.id = ANY (NEW.relationships)
        AND m.survivor_id IN (r.person_id, r.organisation_id) AND r.ended_at IS NULL
        AND r.recorded_at > m.at AND r.recorded_at <= m.reversed_at) <> cardinality(NEW.relationships)
     OR (SELECT count(*) FROM app.interaction_customer x WHERE x.tenant_id = NEW.tenant_id AND x.receipt_id = ANY (NEW.interactions)
        AND x.customer_id = m.survivor_id AND x.linked_at > m.at AND x.linked_at <= m.reversed_at) <> cardinality(NEW.interactions) THEN
    RAISE EXCEPTION 'reassignment: only what arrived on the survivor while merged can be moved' USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER reassign_check BEFORE INSERT ON app.customer_reassignment FOR EACH ROW EXECUTE FUNCTION identity_resolution.reassign();
CREATE TRIGGER reassign_apply AFTER INSERT ON app.customer_reassignment FOR EACH ROW EXECUTE FUNCTION identity_resolution.reassign();

CREATE TRIGGER erase_check BEFORE INSERT ON app.customer_erasure FOR EACH ROW EXECUTE FUNCTION identity_resolution.erase();
CREATE TRIGGER erase_apply AFTER INSERT ON app.customer_erasure FOR EACH ROW EXECUTE FUNCTION identity_resolution.erase();

-- ---- history, isolation, privileges ------------------------------------------------------------------------------------------
DO $$ -- dynamic-sql-reviewed: fixed table names
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['customer_entity', 'identity_source', 'customer_identifier', 'identity_evidence', 'identity_decision',
                           'duplicate_candidate', 'customer_fact', 'customer_relationship', 'interaction_customer',
                           'customer_merge', 'customer_erasure', 'context_access', 'customer_retention', 'customer_reassignment'] LOOP
    EXECUTE format('ALTER TABLE app.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE app.%I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON app.%I TO mr_app USING (tenant_id = app.current_tenant()) '
                   'WITH CHECK (tenant_id = app.current_tenant())', t);
    EXECUTE format('REVOKE ALL ON app.%I FROM PUBLIC', t);
    EXECUTE format('GRANT SELECT ON app.%I TO mr_app', t);
    EXECUTE format('CREATE TRIGGER no_delete BEFORE DELETE ON app.%I FOR EACH ROW EXECUTE FUNCTION identity_resolution.never_removed()', t);
    EXECUTE format('CREATE TRIGGER no_truncate BEFORE TRUNCATE ON app.%I FOR EACH STATEMENT EXECUTE FUNCTION identity_resolution.never_removed()', t);
  END LOOP;
  FOREACH t IN ARRAY ARRAY['identity_evidence', 'identity_decision', 'customer_erasure', 'context_access', 'customer_reassignment'] LOOP
    EXECUTE format('CREATE TRIGGER no_update BEFORE UPDATE ON app.%I FOR EACH ROW EXECUTE FUNCTION identity_resolution.never_removed()', t);
  END LOOP;
END
$$;
GRANT SELECT ON identity_resolution.fact_attribute TO mr_app;
REVOKE ALL ON identity_resolution.fact_attribute FROM PUBLIC;

GRANT INSERT (tenant_id, id, kind, created_via), UPDATE (state, merged_into) ON app.customer_entity TO mr_app;
GRANT INSERT (tenant_id, system, account, label, authoritative), UPDATE (label, revoked_at) ON app.identity_source TO mr_app;
GRANT INSERT (tenant_id, customer_id, kind, namespace, value, state, source_id, verification_method),
  UPDATE (customer_id, value, state, verification_method, last_seen_at, unlinked_at) ON app.customer_identifier TO mr_app;
GRANT INSERT (tenant_id, source_id, record_id, digest, normalization_version, observed_at) ON app.identity_evidence TO mr_app;
GRANT INSERT (tenant_id, evidence_id, outcome, ruleset, customer_id, candidates, reasons, corrects_id) ON app.identity_decision TO mr_app;
GRANT INSERT (tenant_id, customer_a, customer_b, classification, decision_id), UPDATE (state, review_reason) ON app.duplicate_candidate TO mr_app;
GRANT INSERT (tenant_id, id, customer_id, attribute, value, source_id, verification, effective_from),
  UPDATE (customer_id, value, superseded_by) ON app.customer_fact TO mr_app;
GRANT INSERT (tenant_id, person_id, organisation_id, relation, source_id, verification, effective_from),
  UPDATE (person_id, organisation_id, verification, ended_at) ON app.customer_relationship TO mr_app;
GRANT INSERT (tenant_id, receipt_id, customer_id, decision_id), UPDATE (customer_id) ON app.interaction_customer TO mr_app;
-- the application cannot re-associate an interaction: only a merge or its reversal does
CREATE FUNCTION identity_resolution.link_guard() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
BEGIN
  IF pg_trigger_depth() < 2 THEN
    RAISE EXCEPTION 'interaction link: changes only through a merge or its reversal' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER link_guard BEFORE UPDATE ON app.interaction_customer FOR EACH ROW EXECUTE FUNCTION identity_resolution.link_guard();
GRANT INSERT (tenant_id, source_id, survivor_id, reason), UPDATE (reversal_reason, reversed_at) ON app.customer_merge TO mr_app;
GRANT INSERT (tenant_id, customer_id, reason, cause) ON app.customer_erasure TO mr_app;
GRANT INSERT (tenant_id, customer_id, principal_id, purpose, categories, sensitive) ON app.context_access TO mr_app;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA identity_resolution FROM PUBLIC;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA identity_resolution TO mr_app;

-- ---- events ------------------------------------------------------------------------------------------------------------------
INSERT INTO events.event_type (type, version, owner, category, classification, publisher_role) VALUES
  ('customer.resolved', 1, 'BC-04', 'domain', 'confidential', 'mr_app'),
  ('customer.link_changed', 1, 'BC-04', 'domain', 'confidential', 'mr_app');
INSERT INTO events.subscription (consumer, type) VALUES ('customer.resolve', 'interaction.received');
-- the application may now publish; the event trigger still limits it to the types it owns
GRANT INSERT (tenant_id, type, version, aggregate_type, aggregate_id, aggregate_version, correlation_id, causation_id,
  occurred_at, data) ON app.event TO mr_app;

-- retention settings, reassignment, and what the maintenance role may read
GRANT INSERT (tenant_id, inactive_days), UPDATE (inactive_days) ON app.customer_retention TO mr_app;
GRANT INSERT (tenant_id, merge_id, identifiers, facts, relationships, interactions, reason) ON app.customer_reassignment TO mr_app;

GRANT USAGE ON SCHEMA identity_resolution TO mr_maintenance;
-- the sweep and the monitoring run as the maintenance role
GRANT EXECUTE ON FUNCTION identity_resolution.receipts_of_erased_customers(), identity_resolution.stats() TO mr_maintenance;
CREATE POLICY retention_tenants ON app.customer_retention FOR SELECT TO mr_maintenance USING (inactive_days IS NOT NULL);
CREATE POLICY retention_erased_customers ON app.customer_entity FOR SELECT TO mr_maintenance USING (state = 'erased');
CREATE POLICY retention_links ON app.interaction_customer FOR SELECT TO mr_maintenance USING (true);
CREATE POLICY monitoring ON app.identity_decision FOR SELECT TO mr_maintenance USING (true);
CREATE POLICY monitoring ON app.duplicate_candidate FOR SELECT TO mr_maintenance USING (true);
CREATE POLICY monitoring ON app.customer_merge FOR SELECT TO mr_maintenance USING (true);
CREATE POLICY monitoring ON app.customer_erasure FOR SELECT TO mr_maintenance USING (true);
GRANT SELECT (tenant_id, inactive_days) ON app.customer_retention TO mr_maintenance;
GRANT SELECT (tenant_id, id, state) ON app.customer_entity TO mr_maintenance;
GRANT SELECT (tenant_id, receipt_id, customer_id) ON app.interaction_customer TO mr_maintenance;
GRANT SELECT (outcome, at) ON app.identity_decision TO mr_maintenance;
GRANT SELECT (classification, state) ON app.duplicate_candidate TO mr_maintenance;
GRANT SELECT (at, reversed_at) ON app.customer_merge TO mr_maintenance;
GRANT SELECT (cause, at) ON app.customer_erasure TO mr_maintenance;

COMMIT;
