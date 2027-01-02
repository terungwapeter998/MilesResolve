-- migration: 002_apps_sandbox
-- domain: developer
-- purpose: Phase 29. Marketplace applications, OAuth authorization code with PKCE, and self-service sandbox workspaces.
--   An installed application is an API client of the workspace, so permissions, limits and revocation are the same.
-- compatibility: expand
-- recovery: forward-only: delist applications and revoke their clients; drop the sandbox_block triggers
-- tenant-impact: medium
-- security-review: not yet reviewed. SECURITY DEFINER functions issue tokens and create workspaces.
-- index-lock-ack: api_client is a small table of this release
-- Requires developer 001, regions 002. Applied as a superuser. One transaction.

BEGIN;

SET ROLE mr_owner;

CREATE TABLE platform.app (
  id            uuid        NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  publisher_id  uuid        NOT NULL, -- the publishing workspace; no foreign key, it may live in another region
  name          text        NOT NULL CHECK (length(btrim(name)) BETWEEN 2 AND 60),
  description   text        NOT NULL CHECK (length(btrim(description)) BETWEEN 20 AND 500),
  redirect_uris text[]      NOT NULL CHECK (cardinality(redirect_uris) BETWEEN 1 AND 5),
  scopes        text[]      NOT NULL CHECK (cardinality(scopes) > 0 AND scopes <@ ARRAY['cases.read', 'cases.write']),
  secret_hash   text        NOT NULL CHECK (secret_hash ~ '^[0-9a-f]{64}$'),
  state         text        NOT NULL DEFAULT 'draft' CHECK (state IN ('draft', 'submitted', 'listed', 'rejected', 'suspended')),
  created_by    uuid        NOT NULL,
  reviewed_by   uuid,
  review_note   text        CHECK (length(review_note) <= 500),
  updated_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE platform.oauth_code (
  hash         text        NOT NULL PRIMARY KEY,
  app_id       uuid        NOT NULL REFERENCES platform.app (id),
  tenant_id    uuid        NOT NULL,
  client_id    uuid        NOT NULL,
  redirect_uri text        NOT NULL,
  challenge    text        NOT NULL,
  expires_at   timestamptz NOT NULL,
  used_at      timestamptz
);

CREATE TABLE platform.oauth_token (
  hash       text        NOT NULL PRIMARY KEY,
  kind       text        NOT NULL CHECK (kind IN ('access', 'refresh')),
  app_id     uuid        NOT NULL REFERENCES platform.app (id),
  tenant_id  uuid        NOT NULL,
  client_id  uuid        NOT NULL,
  family     text        NOT NULL, -- the code it descends from: misuse of any member ends all of them
  expires_at timestamptz NOT NULL,
  used_at    timestamptz,
  revoked_at timestamptz
);
CREATE INDEX oauth_token_family ON platform.oauth_token (family);
CREATE INDEX oauth_token_client ON platform.oauth_token (client_id);

ALTER TABLE app.api_client ADD COLUMN app_id uuid REFERENCES platform.app (id);

RESET ROLE;

REVOKE ALL ON platform.app, platform.oauth_code, platform.oauth_token FROM PUBLIC;
GRANT SELECT ON platform.app TO mr_platform;
GRANT UPDATE (state, reviewed_by, review_note) ON platform.app TO mr_platform;
GRANT SELECT, DELETE ON platform.oauth_code, platform.oauth_token TO mr_maintenance;

-- Review is an operator's. Suspending ends every installation's tokens.
CREATE FUNCTION platform.app_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  NEW.updated_at := now();
  IF NEW.id <> OLD.id OR NEW.publisher_id <> OLD.publisher_id OR NEW.created_by <> OLD.created_by THEN
    RAISE EXCEPTION 'app: immutable column' USING ERRCODE = '55000';
  END IF;
  IF NEW.state = 'submitted' AND OLD.state NOT IN ('draft', 'rejected', 'submitted') THEN
    RAISE EXCEPTION 'app: a reviewed application is not resubmitted' USING ERRCODE = '55000';
  END IF;
  -- any verdict, or any change to one, needs a signed-in operator (current_user here is the definer, so it proves nothing)
  IF (NEW.state <> OLD.state AND NEW.state <> 'submitted') OR NEW.reviewed_by IS DISTINCT FROM OLD.reviewed_by
     OR NEW.review_note IS DISTINCT FROM OLD.review_note THEN
    PERFORM events.authenticate_operator(NEW.reviewed_by);
    IF NEW.reviewed_by = OLD.created_by THEN
      RAISE EXCEPTION 'app: reviewed by someone other than its author' USING ERRCODE = '42501';
    END IF;
    IF NOT (OLD.state, NEW.state) IN (('submitted', 'listed'), ('submitted', 'rejected'), ('listed', 'suspended'), ('suspended', 'listed')) THEN
      RAISE EXCEPTION 'app: review not allowed in this state' USING ERRCODE = '55000';
    END IF;
  END IF;
  IF NEW.state = 'suspended' THEN
    UPDATE platform.oauth_token SET revoked_at = now() WHERE app_id = NEW.id AND revoked_at IS NULL;
    DELETE FROM platform.oauth_code WHERE app_id = NEW.id;
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER guard BEFORE UPDATE ON platform.app FOR EACH ROW EXECUTE FUNCTION platform.app_guard();

CREATE FUNCTION app.check_redirects(p_uris text[]) RETURNS void LANGUAGE plpgsql IMMUTABLE SET search_path = pg_catalog AS $$
BEGIN
  -- https, or a program on the user's own machine; no fragments, no user names
  IF p_uris IS NULL OR EXISTS (SELECT 1 FROM unnest(p_uris) u WHERE u IS NULL OR length(u) > 300
       OR u !~ '^(https://[^\s#@]+|http://(127\.0\.0\.1|localhost)(:[0-9]{1,5})?(/[^\s#@]*)?)$') THEN
    RAISE EXCEPTION 'app: a redirect address is not accepted' USING ERRCODE = '22023';
  END IF;
END
$$;

CREATE FUNCTION app.register_app(p_name text, p_description text, p_uris text[], p_scopes text[], p_secret_hash text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  t uuid := app.current_tenant();
  made uuid;
BEGIN
  PERFORM app.require('developer.manage');
  PERFORM app.check_redirects(p_uris);
  PERFORM pg_advisory_xact_lock(hashtextextended('developer:' || t, 0));
  IF (SELECT count(*) FROM platform.app a WHERE a.publisher_id = t) >= 10 THEN
    RAISE EXCEPTION 'app: ten at most' USING ERRCODE = '53400';
  END IF;
  INSERT INTO platform.app (publisher_id, name, description, redirect_uris, scopes, secret_hash, created_by)
    VALUES (t, p_name, p_description, p_uris, p_scopes, p_secret_hash, app.current_principal()) RETURNING id INTO made;
  RETURN made;
END
$$;

-- p_action: submit (for review) or secret (replace it). The publisher cannot change what was reviewed.
CREATE FUNCTION app.change_app(p_app uuid, p_action text, p_secret_hash text DEFAULT NULL) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  PERFORM app.require('developer.manage');
  IF p_action = 'submit' THEN
    UPDATE platform.app SET state = 'submitted' WHERE id = p_app AND publisher_id = app.current_tenant() AND state IN ('draft', 'rejected');
  ELSIF p_action = 'secret' THEN
    UPDATE platform.app SET secret_hash = p_secret_hash WHERE id = p_app AND publisher_id = app.current_tenant();
  ELSE
    RAISE EXCEPTION 'app: unknown action' USING ERRCODE = '22023';
  END IF;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'app: not yours, or not in a state for this' USING ERRCODE = '55000';
  END IF;
END
$$;

-- listed applications and the workspace's own, without secrets
CREATE FUNCTION app.marketplace()
RETURNS TABLE (id uuid, name text, description text, redirect_uris text[], scopes text[], state text, own boolean,
  installed_client uuid, review_note text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE t uuid := app.current_tenant();
BEGIN
  PERFORM app.require('developer.read');
  RETURN QUERY SELECT a.id, a.name, a.description, a.redirect_uris, a.scopes, a.state, a.publisher_id = t,
      (SELECT c.id FROM app.api_client c WHERE c.tenant_id = t AND c.app_id = a.id AND c.revoked_at IS NULL LIMIT 1),
      CASE WHEN a.publisher_id = t THEN a.review_note END
    FROM platform.app a WHERE a.state = 'listed' OR a.publisher_id = t ORDER BY a.name LIMIT 200;
END
$$;

-- Consent. The installation is an API client holding the granted scopes; the person cannot grant more than they hold.
CREATE FUNCTION app.authorize_app(p_app uuid, p_redirect text, p_scopes text[], p_challenge text, p_code_hash text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  t uuid := app.current_tenant();
  a platform.app;
  held app.api_client;
  who uuid;
  member uuid;
BEGIN
  PERFORM app.require('developer.manage');
  SELECT * INTO a FROM platform.app x WHERE x.id = p_app;
  -- a publisher may try an unreviewed application in its own workspace or sandbox, nobody else may install it
  IF a.id IS NULL OR a.state = 'suspended' OR (a.state <> 'listed' AND a.publisher_id <> t
       AND a.publisher_id IS DISTINCT FROM (SELECT s.parent_id FROM platform.sandbox s WHERE s.tenant_id = t)) THEN
    RAISE EXCEPTION 'app: not available' USING ERRCODE = '22023';
  END IF;
  IF p_redirect IS NULL OR NOT p_redirect = ANY (a.redirect_uris) OR p_challenge !~ '^[A-Za-z0-9_-]{43}$'
     OR coalesce(cardinality(p_scopes), 0) = 0 OR NOT p_scopes <@ a.scopes THEN
    RAISE EXCEPTION 'app: the request does not match the registration' USING ERRCODE = '22023';
  END IF;
  IF EXISTS (SELECT 1 FROM unnest(p_scopes) s
             JOIN identity.role_permission rp ON rp.role = CASE s WHEN 'cases.read' THEN 'api_case_reader' ELSE 'api_case_writer' END
             WHERE app.decide(rp.permission) <> 'ALLOW') THEN
    RAISE EXCEPTION 'app: more than you hold yourself' USING ERRCODE = '42501';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('developer:' || t, 0));
  SELECT * INTO held FROM app.api_client c WHERE c.tenant_id = t AND c.app_id = p_app AND c.revoked_at IS NULL FOR UPDATE;
  IF held.id IS NOT NULL AND NOT (held.scopes @> p_scopes AND held.scopes <@ p_scopes) THEN
    PERFORM app.revoke_api_client(held.id); -- different scopes: a new installation, old tokens end
    held.id := NULL;
  END IF;
  IF held.id IS NULL THEN
    IF (SELECT count(*) FROM app.api_client c WHERE c.tenant_id = t AND c.revoked_at IS NULL) >= 20 THEN
      RAISE EXCEPTION 'api client: twenty at most' USING ERRCODE = '53400';
    END IF;
    INSERT INTO identity.principal (kind) VALUES ('service') RETURNING id INTO who;
    INSERT INTO app.membership (tenant_id, principal_id) VALUES (t, who) RETURNING id INTO member;
    UPDATE app.membership SET status = 'active' WHERE tenant_id = t AND id = member;
    INSERT INTO app.role_assignment (tenant_id, membership_id, role, granted_by)
      SELECT t, member, CASE s WHEN 'cases.read' THEN 'api_case_reader' ELSE 'api_case_writer' END, app.current_member()
      FROM unnest(p_scopes) s;
    INSERT INTO app.api_client (tenant_id, principal_id, name, scopes, created_by, app_id)
      VALUES (t, who, a.name, p_scopes, app.current_principal(), p_app) RETURNING * INTO held;
  END IF;
  INSERT INTO platform.oauth_code (hash, app_id, tenant_id, client_id, redirect_uri, challenge, expires_at)
    VALUES (p_code_hash, p_app, t, held.id, p_redirect, p_challenge, now() + interval '5 minutes');
  RETURN held.id;
END
$$;

CREATE FUNCTION app.oauth_issue(p_app uuid, p_tenant uuid, p_client uuid, p_family text, p_access text, p_refresh text)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog AS $$
  INSERT INTO platform.oauth_token (hash, kind, app_id, tenant_id, client_id, family, expires_at) VALUES
    (p_access, 'access', p_app, p_tenant, p_client, p_family, now() + interval '15 minutes'),
    (p_refresh, 'refresh', p_app, p_tenant, p_client, p_family, now() + interval '30 days')
$$;

-- The three token operations answer with an outcome instead of raising, so that ending a family is committed.
-- p_challenge is base64url(SHA-256(verifier)), computed by the caller from the verifier it was sent.
CREATE FUNCTION app.oauth_exchange(p_app uuid, p_secret_hash text, p_code_hash text, p_redirect text, p_challenge text,
  p_access text, p_refresh text, OUT outcome text, OUT scopes text[])
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE c platform.oauth_code;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM platform.app a WHERE a.id = p_app AND a.secret_hash = p_secret_hash AND a.state <> 'suspended') THEN
    outcome := 'invalid_client'; RETURN;
  END IF;
  SELECT * INTO c FROM platform.oauth_code x WHERE x.hash = p_code_hash AND x.app_id = p_app FOR UPDATE;
  IF c.hash IS NULL THEN outcome := 'invalid_grant'; RETURN; END IF;
  IF c.used_at IS NOT NULL THEN -- a code offered twice has leaked
    UPDATE platform.oauth_token SET revoked_at = now() WHERE family = c.hash AND revoked_at IS NULL;
    outcome := 'invalid_grant'; RETURN;
  END IF;
  UPDATE platform.oauth_code SET used_at = now() WHERE hash = c.hash;
  IF c.expires_at <= now() OR c.redirect_uri IS DISTINCT FROM p_redirect OR c.challenge IS DISTINCT FROM p_challenge THEN
    outcome := 'invalid_grant'; RETURN;
  END IF;
  SELECT k.scopes INTO scopes FROM app.api_client k WHERE k.tenant_id = c.tenant_id AND k.id = c.client_id AND k.revoked_at IS NULL;
  IF scopes IS NULL THEN outcome := 'invalid_grant'; RETURN; END IF;
  PERFORM app.oauth_issue(p_app, c.tenant_id, c.client_id, c.hash, p_access, p_refresh);
  outcome := 'ok';
END
$$;

CREATE FUNCTION app.oauth_refresh(p_app uuid, p_secret_hash text, p_refresh_hash text, p_access text, p_refresh text,
  OUT outcome text, OUT scopes text[])
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE r platform.oauth_token;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM platform.app a WHERE a.id = p_app AND a.secret_hash = p_secret_hash AND a.state <> 'suspended') THEN
    outcome := 'invalid_client'; RETURN;
  END IF;
  SELECT * INTO r FROM platform.oauth_token x WHERE x.hash = p_refresh_hash AND x.kind = 'refresh' AND x.app_id = p_app FOR UPDATE;
  IF r.hash IS NULL OR r.revoked_at IS NOT NULL OR r.expires_at <= now() THEN outcome := 'invalid_grant'; RETURN; END IF;
  IF r.used_at IS NOT NULL THEN -- a rotated token came back: someone has a copy
    UPDATE platform.oauth_token SET revoked_at = now() WHERE family = r.family AND revoked_at IS NULL;
    outcome := 'invalid_grant'; RETURN;
  END IF;
  SELECT k.scopes INTO scopes FROM app.api_client k WHERE k.tenant_id = r.tenant_id AND k.id = r.client_id AND k.revoked_at IS NULL;
  IF scopes IS NULL THEN outcome := 'invalid_grant'; RETURN; END IF;
  UPDATE platform.oauth_token SET used_at = now() WHERE hash = r.hash;
  PERFORM app.oauth_issue(p_app, r.tenant_id, r.client_id, r.family, p_access, p_refresh);
  outcome := 'ok';
END
$$;

-- revoking either token ends the whole grant; says nothing about whether the token existed
CREATE FUNCTION app.oauth_revoke(p_app uuid, p_secret_hash text, p_token_hash text) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM platform.app a WHERE a.id = p_app AND a.secret_hash = p_secret_hash) THEN
    RETURN 'invalid_client';
  END IF;
  UPDATE platform.oauth_token SET revoked_at = now() WHERE revoked_at IS NULL
    AND family = (SELECT t.family FROM platform.oauth_token t WHERE t.hash = p_token_hash AND t.app_id = p_app);
  RETURN 'ok';
END
$$;

CREATE FUNCTION app.oauth_authenticate(p_hash text)
RETURNS TABLE (tenant_id uuid, client_id uuid, principal_id uuid, scopes text[])
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT c.tenant_id, c.id, c.principal_id, c.scopes
  FROM platform.oauth_token k
  JOIN platform.app a ON a.id = k.app_id AND a.state <> 'suspended'
  JOIN app.api_client c ON c.tenant_id = k.tenant_id AND c.id = k.client_id AND c.revoked_at IS NULL
  JOIN identity.principal p ON p.id = c.principal_id AND p.state = 'active'
  JOIN app.membership m ON m.tenant_id = c.tenant_id AND m.principal_id = p.id AND m.status = 'active'
  WHERE k.hash = p_hash AND k.kind = 'access' AND k.revoked_at IS NULL AND k.expires_at > now()
$$;

-- ---- sandboxes -----------------------------------------------------------------------------------------------------
-- A test workspace of one's own: the maker is its administrator; nothing in it acts outside except webhooks.
CREATE FUNCTION app.create_sandbox(p_name text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  parent platform.tenant;
  made uuid;
  member uuid;
  who uuid := app.current_principal();
BEGIN
  PERFORM app.require('developer.manage');
  SELECT * INTO parent FROM platform.tenant WHERE id = app.current_tenant();
  IF EXISTS (SELECT 1 FROM platform.sandbox s WHERE s.tenant_id = parent.id) THEN
    RAISE EXCEPTION 'sandbox: a sandbox makes no sandboxes' USING ERRCODE = '55000';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('developer:' || parent.id, 0));
  IF (SELECT count(*) FROM platform.sandbox s WHERE s.parent_id = parent.id AND s.closed_at IS NULL AND s.expires_at > now()) >= 3 THEN
    RAISE EXCEPTION 'sandbox: three at most' USING ERRCODE = '53400';
  END IF;
  made := platform.provision_tenant('sandbox:' || gen_random_uuid(), 'Sandbox: ' || btrim(p_name), parent.jurisdiction, parent.data_region);
  PERFORM platform.transition_tenant(made, 'active', 'sandbox of ' || parent.id,
    (SELECT t.lifecycle_version FROM platform.tenant t WHERE t.id = made));
  INSERT INTO platform.sandbox (tenant_id, parent_id, created_by, expires_at) VALUES (made, parent.id, who, now() + interval '30 days');
  INSERT INTO app.membership (tenant_id, principal_id, status) VALUES (made, who, 'active') RETURNING id INTO member;
  INSERT INTO app.role_assignment (tenant_id, membership_id, role, granted_by) VALUES (made, member, 'tenant_admin', member);
  RETURN made;
END
$$;

CREATE FUNCTION app.sandboxes() RETURNS TABLE (id uuid, name text, expires_at timestamptz, closed_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  PERFORM app.require('developer.read');
  RETURN QUERY SELECT s.tenant_id, t.display_name, s.expires_at, s.closed_at
    FROM platform.sandbox s JOIN platform.tenant t ON t.id = s.tenant_id
    WHERE s.parent_id = app.current_tenant() ORDER BY s.expires_at DESC LIMIT 20;
END
$$;

CREATE FUNCTION app.close_sandbox(p_sandbox uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  PERFORM app.require('developer.manage');
  UPDATE platform.sandbox SET closed_at = now() WHERE tenant_id = p_sandbox AND parent_id = app.current_tenant() AND closed_at IS NULL;
END
$$;

-- enforced where the effect would start, whatever the code above it does
CREATE FUNCTION app.sandbox_block() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM platform.sandbox s WHERE s.tenant_id = NEW.tenant_id) THEN
    RAISE EXCEPTION 'sandbox: this does not act outside a real workspace' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER sandbox_block BEFORE INSERT ON app.operation FOR EACH ROW EXECUTE FUNCTION app.sandbox_block();
CREATE TRIGGER sandbox_block BEFORE INSERT ON app.ai_attempt FOR EACH ROW EXECUTE FUNCTION app.sandbox_block();
CREATE TRIGGER sandbox_block BEFORE INSERT ON app.integration_installation FOR EACH ROW EXECUTE FUNCTION app.sandbox_block();

REVOKE ALL ON FUNCTION app.register_app(text, text, text[], text[], text), app.change_app(uuid, text, text), app.marketplace(),
  app.authorize_app(uuid, text, text[], text, text), app.oauth_issue(uuid, uuid, uuid, text, text, text),
  app.oauth_exchange(uuid, text, text, text, text, text, text), app.oauth_refresh(uuid, text, text, text, text),
  app.oauth_revoke(uuid, text, text), app.oauth_authenticate(text), app.create_sandbox(text), app.sandboxes(),
  app.close_sandbox(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.register_app(text, text, text[], text[], text), app.change_app(uuid, text, text), app.marketplace(),
  app.authorize_app(uuid, text, text[], text, text), app.create_sandbox(text), app.sandboxes(), app.close_sandbox(uuid) TO mr_app;
GRANT EXECUTE ON FUNCTION app.oauth_exchange(uuid, text, text, text, text, text, text), app.oauth_refresh(uuid, text, text, text, text),
  app.oauth_revoke(uuid, text, text), app.oauth_authenticate(text) TO mr_ingress;

-- Asked at the moment of sending: an event queued yesterday does not leave a workspace that today is suspended, has moved or
-- is moving, belongs to another region, or may no longer deliver outside.
CREATE FUNCTION app.webhook_may_send(p_tenant uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT EXISTS (SELECT 1 FROM platform.tenant t WHERE t.id = p_tenant AND t.state = 'active')
    AND NOT EXISTS (SELECT 1 FROM platform.sandbox s JOIN platform.tenant p ON p.id = s.parent_id
                    WHERE s.tenant_id = p_tenant AND p.state <> 'active')
    AND NOT EXISTS (SELECT 1 FROM platform.tenant_move m WHERE m.tenant_id = p_tenant AND m.state IN ('frozen', 'incoming', 'moved'))
    AND NOT EXISTS (SELECT 1 FROM platform.tenant_region a
                    WHERE a.tenant_id = coalesce((SELECT s.parent_id FROM platform.sandbox s WHERE s.tenant_id = p_tenant), p_tenant)
                      AND a.approved_at IS NOT NULL AND a.superseded_at IS NULL
                      AND a.region IS DISTINCT FROM (SELECT d.region FROM platform.deployment_region d))
    AND coalesce((platform.profile_of(p_tenant)).external_delivery, true)
$$;
REVOKE ALL ON FUNCTION app.webhook_may_send(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.webhook_may_send(uuid) TO mr_maintenance;

COMMIT;
