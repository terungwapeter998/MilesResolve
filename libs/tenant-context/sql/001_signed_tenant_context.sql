-- migration: 001_signed_tenant_context
-- domain: tenant-context
-- purpose: verify a signed tenant token inside PostgreSQL; app.current_tenant() stops reading app.tenant_id
-- compatibility: contract
-- recovery: forward-only: older application versions that set app.tenant_id lose all row access (fail closed); roll forward the application, do not restore the old function
-- tenant-impact: high
-- security-review: ADR-030 approved baseline 2026-12-20; independent review pending (Gate 18)
-- ADR-030 (docs/security/phase-3/44): the database verifies a signed tenant token on every policy check.
-- Applied on top of the reference schema by security/tests/rls/run_signed_context_tests.py, as a superuser.
-- Existing policies keep the predicate tenant_id = app.current_tenant(); only that function changes.

CREATE ROLE mr_verifier NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEROLE;

-- Keys and pgcrypto live where the application role has no schema privilege at all.
CREATE SCHEMA app_private AUTHORIZATION mr_verifier;
CREATE EXTENSION pgcrypto SCHEMA app_private;
REVOKE ALL ON SCHEMA app_private FROM PUBLIC;

CREATE TABLE app_private.tenant_keys (
  kid        text PRIMARY KEY CHECK (kid ~ '^[A-Za-z0-9_-]{1,64}$'),
  secret     bytea NOT NULL CHECK (octet_length(secret) >= 32),
  state      text NOT NULL CHECK (state IN ('active', 'verify-only', 'retired')),
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE app_private.tenant_keys OWNER TO mr_verifier;
REVOKE ALL ON app_private.tenant_keys FROM PUBLIC;

-- The only SECURITY DEFINER function in the product. It returns a verified tenant UUID or raises.
-- Every failure is an exception with a short reason and no key material, never NULL.
CREATE SCHEMA app_verify AUTHORIZATION mr_verifier;
REVOKE ALL ON SCHEMA app_verify FROM PUBLIC;
GRANT USAGE ON SCHEMA app_verify TO mr_app, mr_owner;

SET ROLE mr_verifier;
CREATE FUNCTION app_verify.verify_tenant(token text) RETURNS uuid
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = pg_catalog, app_private
AS $$
DECLARE
  parts   text[];
  claims  jsonb;
  key_row record;
  expected text;
  tenant  uuid;
  issued  numeric;
  expires numeric;
  now_s   numeric := extract(epoch FROM statement_timestamp());
BEGIN
  IF token IS NULL OR token = '' THEN
    RAISE EXCEPTION 'tenant token rejected: missing' USING ERRCODE = '28000';
  END IF;
  parts := string_to_array(token, '.');
  IF array_length(parts, 1) IS DISTINCT FROM 2 OR parts[1] = '' OR parts[2] = '' THEN
    RAISE EXCEPTION 'tenant token rejected: malformed' USING ERRCODE = '28000';
  END IF;
  BEGIN
    claims := convert_from(decode(
      rpad(translate(parts[1], '-_', '+/'), length(parts[1]) + (4 - length(parts[1]) % 4) % 4, '='), 'base64'),
      'UTF8')::jsonb;
  EXCEPTION WHEN OTHERS THEN
    RAISE EXCEPTION 'tenant token rejected: malformed' USING ERRCODE = '28000';
  END;
  IF jsonb_typeof(claims) IS DISTINCT FROM 'object' OR jsonb_typeof(claims -> 'kid') IS DISTINCT FROM 'string' THEN
    RAISE EXCEPTION 'tenant token rejected: malformed' USING ERRCODE = '28000';
  END IF;
  SELECT k.secret, k.state INTO key_row FROM app_private.tenant_keys k WHERE k.kid = claims ->> 'kid';
  IF NOT FOUND OR key_row.state = 'retired' THEN
    RAISE EXCEPTION 'tenant token rejected: unknown-kid' USING ERRCODE = '28000';
  END IF;
  expected := rtrim(translate(encode(app_private.hmac(convert_to(parts[1], 'UTF8'), key_row.secret, 'sha256'),
                                     'base64'), '+/', '-_'), '=');
  IF expected IS DISTINCT FROM parts[2] THEN
    RAISE EXCEPTION 'tenant token rejected: bad-signature' USING ERRCODE = '28000';
  END IF;
  BEGIN
    tenant  := (claims ->> 'tid')::uuid;
    issued  := (claims ->> 'iat')::numeric;
    expires := (claims ->> 'exp')::numeric;
  EXCEPTION WHEN OTHERS THEN
    RAISE EXCEPTION 'tenant token rejected: malformed' USING ERRCODE = '28000';
  END;
  IF tenant IS NULL OR issued IS NULL OR expires IS NULL THEN
    RAISE EXCEPTION 'tenant token rejected: malformed' USING ERRCODE = '28000';
  END IF;
  IF claims ->> 'aud' IS DISTINCT FROM 'mr-db' THEN
    RAISE EXCEPTION 'tenant token rejected: bad-audience' USING ERRCODE = '28000';
  END IF;
  IF issued > now_s + 5 THEN
    RAISE EXCEPTION 'tenant token rejected: not-yet-valid' USING ERRCODE = '28000';
  END IF;
  IF expires <= now_s OR expires - issued > 60 THEN
    RAISE EXCEPTION 'tenant token rejected: expired' USING ERRCODE = '28000';
  END IF;
  RETURN tenant;
END
$$;
RESET ROLE;

REVOKE ALL ON FUNCTION app_verify.verify_tenant(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_verify.verify_tenant(text) TO mr_app, mr_owner;

-- The plain app.tenant_id setting stops meaning anything. Policies are unchanged.
SET ROLE mr_owner;
CREATE OR REPLACE FUNCTION app.current_tenant() RETURNS uuid LANGUAGE sql STABLE
AS $$ SELECT app_verify.verify_tenant(current_setting('app.tenant_token', true)) $$;
RESET ROLE;
