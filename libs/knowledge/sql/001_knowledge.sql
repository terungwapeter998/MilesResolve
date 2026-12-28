-- migration: 001_knowledge
-- domain: BC-06 knowledge
-- purpose: registered sources, versioned documents, publication and withdrawal, passages with full-text search, retrieval evidence
-- compatibility: expand
-- recovery: reversible: before any knowledge exists, drop the tables, functions, permissions, roles and event types added here
-- tenant-impact: high
-- security-review: docs/superpowers/specs/2026-12-28-phase-11-knowledge-slice-1-design.md; independent review pending
-- dynamic-sql-reviewed: the loop over fixed table names at the end of this file
-- index-lock-ack: new tables, nothing to block
-- Requires identity 003 and events 001. What may be served is decided here, inside row security, not by the caller.

BEGIN;

INSERT INTO identity.permission (code, description, requires_mfa) VALUES
  ('knowledge.read',    'Search and read published knowledge', false),
  ('knowledge.write',   'Register sources and add documents and versions', false),
  ('knowledge.publish', 'Publish, reject, withdraw and purge knowledge, and revoke sources', true);
INSERT INTO identity.role (name) VALUES ('knowledge_editor'), ('knowledge_publisher');
INSERT INTO identity.role_permission (role, permission)
  SELECT 'tenant_admin', code FROM identity.permission WHERE code LIKE 'knowledge.%';
INSERT INTO identity.role_permission (role, permission) VALUES
  ('knowledge_editor', 'knowledge.read'), ('knowledge_editor', 'knowledge.write'),
  ('knowledge_publisher', 'knowledge.read'), ('knowledge_publisher', 'knowledge.publish'),
  ('support_agent', 'knowledge.read');

CREATE TABLE app.knowledge_source (
  tenant_id  uuid        NOT NULL REFERENCES platform.tenant (id),
  id         uuid        NOT NULL DEFAULT gen_random_uuid(),
  label      text        NOT NULL CHECK (length(btrim(label)) BETWEEN 3 AND 120),
  owner      uuid        NOT NULL,
  state      text        NOT NULL DEFAULT 'active' CHECK (state IN ('active', 'revoked')),
  reason     text        CHECK (length(btrim(reason)) BETWEEN 10 AND 1000),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, id),
  UNIQUE (tenant_id, label)
);

CREATE TABLE app.knowledge_document (
  tenant_id  uuid        NOT NULL,
  id         uuid        NOT NULL DEFAULT gen_random_uuid(),
  source_id  uuid        NOT NULL,
  title      text        NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 200),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, id),
  FOREIGN KEY (tenant_id, source_id) REFERENCES app.knowledge_source (tenant_id, id)
);

CREATE TABLE app.knowledge_version (
  tenant_id       uuid        NOT NULL,
  id              uuid        NOT NULL DEFAULT gen_random_uuid(),
  document_id     uuid        NOT NULL,
  number          integer     NOT NULL,
  audience        text        NOT NULL CHECK (audience IN ('internal', 'customer')),
  content         text        CHECK (length(content) BETWEEN 1 AND 200000), -- NULL only once purged
  content_sha256  text        NOT NULL,
  effective_from  timestamptz NOT NULL,
  effective_until timestamptz,
  replaced_from   timestamptz, -- when a later published version takes over; set by the database only
  state           text        NOT NULL DEFAULT 'draft' CHECK (state IN ('draft', 'published', 'withdrawn', 'rejected')),
  submitted_by    uuid        NOT NULL,
  decided_by      uuid,
  reason          text        CHECK (length(btrim(reason)) BETWEEN 10 AND 1000),
  published_at    timestamptz,
  withdrawn_at    timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, id),
  UNIQUE (tenant_id, document_id, number),
  FOREIGN KEY (tenant_id, document_id) REFERENCES app.knowledge_document (tenant_id, id),
  CHECK (effective_until IS NULL OR effective_until > effective_from)
);

CREATE TABLE app.knowledge_passage (
  tenant_id  uuid    NOT NULL,
  id         uuid    NOT NULL DEFAULT gen_random_uuid(),
  version_id uuid    NOT NULL,
  ordinal    integer NOT NULL CHECK (ordinal >= 0),
  heading    text    NOT NULL CHECK (length(heading) <= 500),
  start_at   integer NOT NULL CHECK (start_at >= 0),  -- code points in the version's content
  end_at     integer NOT NULL,
  body       text    NOT NULL CHECK (length(body) BETWEEN 1 AND 32000),
  search     tsvector GENERATED ALWAYS AS (to_tsvector('simple', heading || ' ' || body)) STORED,
  PRIMARY KEY (tenant_id, id),
  UNIQUE (tenant_id, version_id, ordinal),
  FOREIGN KEY (tenant_id, version_id) REFERENCES app.knowledge_version (tenant_id, id),
  CHECK (end_at > start_at)
);
CREATE INDEX knowledge_passage_search ON app.knowledge_passage USING gin (search);

CREATE TABLE app.knowledge_retrieval (
  tenant_id    uuid        NOT NULL REFERENCES platform.tenant (id),
  id           uuid        NOT NULL DEFAULT gen_random_uuid(),
  principal    uuid        NOT NULL,
  purpose      text        NOT NULL CHECK (purpose IN ('support', 'customer_reply')),
  strategy     text        NOT NULL CHECK (length(strategy) BETWEEN 3 AND 40),
  query_sha256 text        NOT NULL CHECK (query_sha256 ~ '^[0-9a-f]{64}$'), -- the question itself may name a customer
  passages     jsonb       NOT NULL CHECK (octet_length(passages::text) <= 16000),
  created_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, id)
);

-- The one definition of "may be served". A withdrawn or expired version keeps replaced_from on the ones before it, so none of
-- them comes back in its place.
CREATE FUNCTION app.knowledge_is_current(v app.knowledge_version) RETURNS boolean LANGUAGE sql STABLE
SET search_path = pg_catalog
AS $$
  SELECT v.state = 'published' AND v.effective_from <= now()
     AND (v.replaced_from IS NULL OR v.replaced_from > now())
     AND (v.effective_until IS NULL OR v.effective_until > now())
     AND EXISTS (SELECT 1 FROM app.knowledge_document d JOIN app.knowledge_source s
                   ON s.tenant_id = d.tenant_id AND s.id = d.source_id
                 WHERE d.tenant_id = v.tenant_id AND d.id = v.document_id AND s.state = 'active')
$$;

CREATE FUNCTION app.knowledge_person(p_permission text) RETURNS uuid LANGUAGE plpgsql STABLE
SET search_path = pg_catalog
AS $$
DECLARE
  who uuid;
BEGIN
  PERFORM app.require(p_permission);
  who := app.current_principal();
  IF who IS NULL THEN
    RAISE EXCEPTION 'authorization denied: % needs a person', p_permission USING ERRCODE = '42501';
  END IF;
  RETURN who;
END
$$;

CREATE FUNCTION app.knowledge_never_changed() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$ BEGIN RAISE EXCEPTION '%: history is never changed or removed', TG_TABLE_NAME USING ERRCODE = '55000'; END $$;

CREATE FUNCTION app.knowledge_source_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.owner := app.knowledge_person('knowledge.write');
    NEW.state := 'active';
    NEW.reason := NULL;
    RETURN NEW;
  END IF;
  PERFORM app.knowledge_person('knowledge.publish');
  IF OLD.state = 'active' AND NEW.state = 'revoked' AND NEW.reason IS NOT NULL
     AND to_jsonb(NEW) - '{state,reason}'::text[] = to_jsonb(OLD) - '{state,reason}'::text[] THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'knowledge: a source can only be revoked, with a reason' USING ERRCODE = '55000';
END
$$;
CREATE TRIGGER guard BEFORE INSERT OR UPDATE ON app.knowledge_source FOR EACH ROW EXECUTE FUNCTION app.knowledge_source_guard();
CREATE TRIGGER kept BEFORE DELETE ON app.knowledge_source FOR EACH ROW EXECUTE FUNCTION app.knowledge_never_changed();

CREATE FUNCTION app.knowledge_document_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
BEGIN
  PERFORM app.knowledge_person('knowledge.write');
  IF EXISTS (SELECT 1 FROM app.knowledge_source s WHERE s.tenant_id = NEW.tenant_id AND s.id = NEW.source_id AND s.state = 'revoked') THEN
    RAISE EXCEPTION 'knowledge: the source is revoked' USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER guard BEFORE INSERT ON app.knowledge_document FOR EACH ROW EXECUTE FUNCTION app.knowledge_document_guard();
CREATE TRIGGER kept BEFORE UPDATE OR DELETE ON app.knowledge_document
  FOR EACH ROW EXECUTE FUNCTION app.knowledge_never_changed();

CREATE FUNCTION app.knowledge_version_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
DECLARE
  who      uuid;
  changed  text[];
BEGIN
  -- one writer of a document at a time, so numbers and publication order cannot race
  PERFORM pg_advisory_xact_lock(hashtextextended('knowledge_document:' || NEW.tenant_id::text || ':' || NEW.document_id::text, 0));
  IF TG_OP = 'INSERT' THEN
    NEW.submitted_by := app.knowledge_person('knowledge.write');
    IF NEW.content IS NULL THEN
      RAISE EXCEPTION 'knowledge: a version starts with its text' USING ERRCODE = '55000';
    END IF;
    NEW.number := 1 + coalesce((SELECT max(v.number) FROM app.knowledge_version v
                                WHERE v.tenant_id = NEW.tenant_id AND v.document_id = NEW.document_id), 0);
    NEW.content_sha256 := encode(sha256(convert_to(NEW.content, 'UTF8')), 'hex');
    NEW.state := 'draft';
    NEW.decided_by := NULL; NEW.reason := NULL; NEW.published_at := NULL; NEW.withdrawn_at := NULL; NEW.replaced_from := NULL;
    RETURN NEW;
  END IF;

  SELECT coalesce(array_agg(n.key), '{}') INTO changed
    FROM jsonb_each(to_jsonb(NEW)) n JOIN jsonb_each(to_jsonb(OLD)) o USING (key) WHERE n.value IS DISTINCT FROM o.value;
  IF changed = '{replaced_from}' AND pg_trigger_depth() >= 2 THEN
    RETURN NEW; -- a later version was published
  END IF;
  who := app.knowledge_person('knowledge.publish');
  IF changed = '{content}' AND NEW.content IS NULL THEN
    IF OLD.state NOT IN ('withdrawn', 'rejected') THEN
      RAISE EXCEPTION 'knowledge: withdraw or reject a version before purging it' USING ERRCODE = '55000';
    END IF;
    RETURN NEW;
  END IF;
  IF NOT changed <@ '{state,reason,decided_by,published_at,withdrawn_at}'::text[] THEN
    RAISE EXCEPTION 'knowledge: a version cannot be changed' USING ERRCODE = '55000';
  END IF;
  IF OLD.state = 'draft' AND NEW.state = 'published' THEN
    IF who = OLD.submitted_by THEN
      RAISE EXCEPTION 'authorization denied: someone else must publish what you submitted' USING ERRCODE = '42501';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM app.knowledge_passage p WHERE p.tenant_id = OLD.tenant_id AND p.version_id = OLD.id) THEN
      RAISE EXCEPTION 'knowledge: a version with nothing to find cannot be published' USING ERRCODE = '55000';
    END IF;
    IF EXISTS (SELECT 1 FROM app.knowledge_version v WHERE v.tenant_id = OLD.tenant_id AND v.document_id = OLD.document_id
               AND v.number > OLD.number AND v.published_at IS NOT NULL) THEN
      RAISE EXCEPTION 'knowledge: a newer version of this document has been published' USING ERRCODE = '55000';
    END IF;
    NEW.published_at := now(); NEW.withdrawn_at := NULL;
  ELSIF OLD.state = 'draft' AND NEW.state = 'rejected' AND NEW.reason IS NOT NULL THEN
    NEW.published_at := NULL; NEW.withdrawn_at := NULL;
  ELSIF OLD.state = 'published' AND NEW.state = 'withdrawn' AND NEW.reason IS NOT NULL THEN
    NEW.published_at := OLD.published_at; NEW.withdrawn_at := now();
  ELSE
    RAISE EXCEPTION 'knowledge: a % version cannot become %', OLD.state, NEW.state USING ERRCODE = '55000';
  END IF;
  NEW.decided_by := who;
  RETURN NEW;
END
$$;
CREATE TRIGGER guard BEFORE INSERT OR UPDATE ON app.knowledge_version FOR EACH ROW EXECUTE FUNCTION app.knowledge_version_guard();
CREATE TRIGGER kept BEFORE DELETE ON app.knowledge_version FOR EACH ROW EXECUTE FUNCTION app.knowledge_never_changed();

CREATE FUNCTION app.knowledge_version_after() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
BEGIN
  IF NEW.state = 'published' AND OLD.state = 'draft' THEN
    UPDATE app.knowledge_version SET replaced_from = least(coalesce(replaced_from, 'infinity'), NEW.effective_from)
     WHERE tenant_id = NEW.tenant_id AND document_id = NEW.document_id AND number < NEW.number AND published_at IS NOT NULL;
  END IF;
  IF NEW.content IS NULL AND OLD.content IS NOT NULL THEN
    DELETE FROM app.knowledge_passage WHERE tenant_id = NEW.tenant_id AND version_id = NEW.id;
  END IF;
  RETURN NULL;
END
$$;
CREATE TRIGGER follow AFTER UPDATE ON app.knowledge_version FOR EACH ROW EXECUTE FUNCTION app.knowledge_version_after();

CREATE FUNCTION app.knowledge_passage_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
DECLARE
  who uuid;
  v   app.knowledge_version;
  part text;
BEGIN
  IF TG_OP = 'DELETE' AND pg_trigger_depth() >= 2 THEN
    RETURN OLD; -- purge
  END IF;
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'knowledge: a passage is never changed or removed' USING ERRCODE = '55000';
  END IF;
  who := app.knowledge_person('knowledge.write');
  SELECT * INTO v FROM app.knowledge_version x WHERE x.tenant_id = NEW.tenant_id AND x.id = NEW.version_id;
  IF NOT FOUND OR v.state <> 'draft' OR v.submitted_by <> who THEN
    RAISE EXCEPTION 'knowledge: passages belong to a draft its author is adding' USING ERRCODE = '55000';
  END IF;
  IF NEW.body <> substring(v.content FROM NEW.start_at + 1 FOR NEW.end_at - NEW.start_at) THEN
    RAISE EXCEPTION 'knowledge: the passage is not part of the document' USING ERRCODE = '55000';
  END IF;
  IF NEW.heading <> '' THEN
    FOREACH part IN ARRAY string_to_array(NEW.heading, ' > ') LOOP
      IF position(part IN v.content) = 0 THEN
        RAISE EXCEPTION 'knowledge: the heading is not part of the document' USING ERRCODE = '55000';
      END IF;
    END LOOP;
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER guard BEFORE INSERT OR UPDATE OR DELETE ON app.knowledge_passage
  FOR EACH ROW EXECUTE FUNCTION app.knowledge_passage_guard();

CREATE FUNCTION app.knowledge_retrieval_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
BEGIN
  NEW.principal := app.knowledge_person('knowledge.read');
  RETURN NEW;
END
$$;
CREATE TRIGGER guard BEFORE INSERT ON app.knowledge_retrieval FOR EACH ROW EXECUTE FUNCTION app.knowledge_retrieval_guard();
CREATE TRIGGER kept BEFORE UPDATE OR DELETE ON app.knowledge_retrieval
  FOR EACH ROW EXECUTE FUNCTION app.knowledge_never_changed();

DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['knowledge_source', 'knowledge_document', 'knowledge_version', 'knowledge_passage', 'knowledge_retrieval'] LOOP
    EXECUTE format('ALTER TABLE app.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE app.%I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON app.%I FROM PUBLIC', t);
    EXECUTE format('GRANT SELECT, INSERT ON app.%I TO mr_app', t);
    EXECUTE format('CREATE POLICY tenant_insert ON app.%I FOR INSERT TO mr_app WITH CHECK (tenant_id = app.current_tenant())', t);
  END LOOP;
END
$$;
GRANT UPDATE (state, reason) ON app.knowledge_source TO mr_app;
GRANT UPDATE (state, reason, decided_by, published_at, withdrawn_at, content, replaced_from) ON app.knowledge_version TO mr_app;
GRANT DELETE ON app.knowledge_passage TO mr_app;

CREATE POLICY readable ON app.knowledge_source FOR SELECT TO mr_app
  USING (tenant_id = app.current_tenant() AND (SELECT app.decide('knowledge.read')) = 'ALLOW');
CREATE POLICY changeable ON app.knowledge_source FOR UPDATE TO mr_app
  USING (tenant_id = app.current_tenant()) WITH CHECK (tenant_id = app.current_tenant());
CREATE POLICY readable ON app.knowledge_document FOR SELECT TO mr_app
  USING (tenant_id = app.current_tenant() AND (SELECT app.decide('knowledge.read')) = 'ALLOW');
-- Without write or publish, only what may be served exists at all.
CREATE POLICY readable ON app.knowledge_version FOR SELECT TO mr_app
  USING (tenant_id = app.current_tenant() AND (SELECT app.decide('knowledge.read')) = 'ALLOW'
         AND (app.knowledge_is_current(knowledge_version) OR (SELECT app.decide('knowledge.write')) = 'ALLOW'
              OR (SELECT app.decide('knowledge.publish')) = 'ALLOW'));
CREATE POLICY changeable ON app.knowledge_version FOR UPDATE TO mr_app
  USING (tenant_id = app.current_tenant()) WITH CHECK (tenant_id = app.current_tenant());
CREATE POLICY readable ON app.knowledge_passage FOR SELECT TO mr_app
  USING (tenant_id = app.current_tenant() AND EXISTS (
    SELECT 1 FROM app.knowledge_version v WHERE v.tenant_id = knowledge_passage.tenant_id AND v.id = knowledge_passage.version_id));
CREATE POLICY purgeable ON app.knowledge_passage FOR DELETE TO mr_app USING (tenant_id = app.current_tenant());
CREATE POLICY readable ON app.knowledge_retrieval FOR SELECT TO mr_app
  USING (tenant_id = app.current_tenant()
         AND (principal = app.current_principal() OR (SELECT app.decide('knowledge.publish')) = 'ALLOW'));

INSERT INTO events.event_type (type, version, owner, category, classification, publisher_role) VALUES
  ('knowledge.published', 1, 'BC-06', 'domain', 'confidential', 'mr_app'),
  ('knowledge.withdrawn', 1, 'BC-06', 'domain', 'confidential', 'mr_app');

COMMIT;
