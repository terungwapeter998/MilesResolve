"""Creates the first tenant and its first administrator, so a new installation can be signed into. Standard library and psql only.

Usage: PG* variables as for migrate.py (a superuser; password from PGPASSFILE or PGPASSWORD), then
       python tools/db/bootstrap.py <file.json>
The file holds {"tenant": {"key", "name", "jurisdiction", "region"},
                "administrator": {"provider", "subject"}}.
"provider" is the console's MR_OIDC_PROVIDER and "subject" the provider's stable id for the person, never an email address.
It is one transaction: all of it happens or none of it. Running it again with the same file changes nothing.

The tenant is written as mr_platform and the person as mr_identity. The first membership and role are written by the superuser
itself: nobody holds membership.invite yet, and forced row security leaves mr_owner unable to write them. Every trigger stays
on, and both rows are recorded in identity.admin_change. A tenant that has an administrator is never given another one here.
"""
import json
import sys
from pathlib import Path

from migrate import must

FIELDS = {"tenant": ("key", "name", "jurisdiction", "region"), "administrator": ("provider", "subject")}

SQL = """
DO $bootstrap$
DECLARE
  spec jsonb := current_setting('mr.bootstrap')::jsonb;
  t platform.tenant%ROWTYPE;
  tid uuid;
  link record;
  who uuid;
  member_id uuid;
  member_status text;
BEGIN
  IF NOT (SELECT rolsuper FROM pg_roles WHERE rolname = current_user) THEN
    RAISE EXCEPTION 'bootstrap: connect as a superuser; no other role can create the first membership';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('mr.bootstrap', 0));

  SET LOCAL ROLE mr_platform;
  tid := platform.provision_tenant(
    spec #>> '{tenant,key}', spec #>> '{tenant,name}', spec #>> '{tenant,jurisdiction}', spec #>> '{tenant,region}');
  SELECT * INTO t FROM platform.tenant WHERE id = tid;
  IF t.state = 'provisioning' THEN
    PERFORM platform.transition_tenant(t.id, 'active', 'first installation', t.lifecycle_version);
  ELSIF t.state <> 'active' THEN
    RAISE EXCEPTION 'bootstrap: the tenant is %', t.state;
  END IF;

  SET LOCAL ROLE mr_identity;
  SELECT e.principal_id, e.state AS link_state, p.state AS principal_state, p.kind INTO link
  FROM identity.external_identity e JOIN identity.principal p ON p.id = e.principal_id
  WHERE e.provider = spec #>> '{administrator,provider}' AND e.subject = spec #>> '{administrator,subject}';
  IF NOT FOUND THEN
    INSERT INTO identity.principal (kind) VALUES ('human') RETURNING id INTO who;
    INSERT INTO identity.external_identity (principal_id, provider, subject)
    VALUES (who, spec #>> '{administrator,provider}', spec #>> '{administrator,subject}');
  ELSIF link.link_state <> 'active' THEN
    RAISE EXCEPTION 'bootstrap: this identity was unlinked, which is final';
  ELSIF link.principal_state <> 'active' OR link.kind <> 'human' THEN
    RAISE EXCEPTION 'bootstrap: this identity belongs to a disabled or non-human principal';
  ELSE
    who := link.principal_id;
  END IF;

  RESET ROLE;
  IF EXISTS (SELECT 1 FROM app.membership m
             JOIN app.role_assignment r ON r.tenant_id = m.tenant_id AND r.membership_id = m.id
               AND r.role = 'tenant_admin' AND r.state = 'active'
             JOIN identity.principal p ON p.id = m.principal_id AND p.kind = 'human' AND p.state = 'active'
             WHERE m.tenant_id = t.id AND m.status = 'active')
     AND NOT EXISTS (SELECT 1 FROM app.membership m
             JOIN app.role_assignment r ON r.tenant_id = m.tenant_id AND r.membership_id = m.id
               AND r.role = 'tenant_admin' AND r.state = 'active'
             WHERE m.tenant_id = t.id AND m.principal_id = who AND m.status = 'active') THEN
    RAISE EXCEPTION 'bootstrap: the tenant already has an administrator, who invites everyone else';
  END IF;
  SELECT id, status INTO member_id, member_status FROM app.membership WHERE tenant_id = t.id AND principal_id = who;
  IF member_id IS NULL THEN
    INSERT INTO app.membership (tenant_id, principal_id, status) VALUES (t.id, who, 'active') RETURNING id INTO member_id;
  ELSIF member_status <> 'active' THEN
    RAISE EXCEPTION 'bootstrap: this person''s membership is %', member_status;
  END IF;
  -- the first role is recorded as granted by the membership itself: there is nobody else
  INSERT INTO app.role_assignment (tenant_id, membership_id, role, granted_by) VALUES (t.id, member_id, 'tenant_admin', member_id)
  ON CONFLICT (tenant_id, membership_id, role) WHERE state = 'active' DO NOTHING;

  PERFORM set_config('mr.result', format(E'tenant: %s\\nprincipal: %s\\nmembership: %s', t.id, who, member_id), true);
END
$bootstrap$;
"""


def read_spec(path):
    try:
        spec = json.loads(Path(path).read_text(encoding="utf-8"))
        assert isinstance(spec, dict)
    except (OSError, ValueError, AssertionError):
        sys.exit(f"{path}: not a JSON object")
    for part, fields in FIELDS.items():
        for field in fields:
            value = spec.get(part, {}).get(field) if isinstance(spec.get(part, {}), dict) else None
            if not isinstance(value, str) or not value.strip() or "\0" in value:
                sys.exit(f"{path}: {part}.{field} is required")
    return spec


def main(argv):
    if len(argv) != 2:
        sys.exit(__doc__)
    spec = json.dumps(read_spec(argv[1])).replace("'", "''")
    out = must(f"SET standard_conforming_strings = on; BEGIN; SELECT set_config('mr.bootstrap', '{spec}', true) IS NULL; {SQL} "
               "SELECT current_setting('mr.result'); COMMIT;")
    print("\n".join(line for line in out if line.startswith(("tenant: ", "principal: ", "membership: "))))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
