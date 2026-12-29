-- migration: 001_foundation
-- domain: platform kernel
-- purpose: the roles and schema every other migration assumes, which until now only a test fixture created
-- compatibility: expand
-- recovery: reversible: on an empty database drop the function, schema app and the two roles
-- tenant-impact: low
-- First migration of a new database, applied as a superuser. A database built from the old fixture already has these:
-- record this one with `migrate.py --mark` instead of running it.

BEGIN;

CREATE ROLE mr_owner NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEROLE NOCREATEDB;
CREATE ROLE mr_app LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEROLE NOCREATEDB;

CREATE SCHEMA app AUTHORIZATION mr_owner;
GRANT USAGE ON SCHEMA app TO mr_app;

SET ROLE mr_owner;
-- Fails closed until tenant-context 001 replaces it: no tenant, so row security shows nothing.
CREATE FUNCTION app.current_tenant() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT NULL::uuid $$;
RESET ROLE;

COMMIT;
