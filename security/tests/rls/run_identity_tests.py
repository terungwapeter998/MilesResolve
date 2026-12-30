"""Identity foundation tests (Phase 6, provider-neutral scope): principals, external identities, membership authorization,
role assignment, the deterministic access decision and the interim security-event record, all inside PostgreSQL.

Usage: python run_identity_tests.py     (needs PostgreSQL binaries and Node >= 22.18)
Loads the reference schema, migrations 001 and 002 (tenant-context) and identity migration 001, then attacks them as the
real runtime roles. TEST cases must hold; HAZARD cases pass when a known weakness is reproduced.
"""
import base64
import hashlib
import json
import os
import pathlib
import subprocess
import sys
import threading
import traceback
import time
import uuid

from run_rls_tests import A, B, CATALOGUE, HERE, Cluster
from run_signed_context_tests import KEY1, MIGRATION as MIGRATION_001, craft, mint, with_token
from run_tenant_registry_tests import MIGRATION_002
from schema_files import LATER

# MR_MIGRATION_IDENTITY lets the mutation checks run a deliberately broken copy; CI never sets it.
MIGRATION_ID = pathlib.Path(os.environ.get("MR_MIGRATION_IDENTITY")
                            or HERE.parents[2] / "libs" / "identity" / "sql" / "001_identity_foundation.sql")
MIGRATION_ID2 = pathlib.Path(os.environ.get("MR_MIGRATION_IDENTITY_2")
                             or HERE.parents[2] / "libs" / "identity" / "sql" / "002_sessions_and_privileged_grants.sql")
MIGRATION_ID3 = pathlib.Path(os.environ.get("MR_MIGRATION_IDENTITY_3")
                             or HERE.parents[2] / "libs" / "identity" / "sql" / "003_step_up_delegation_and_audit_gaps.sql")
CATALOGUE_CHECKS = [n for n in CATALOGUE if n != "no security definer function"]
ALL_PERMISSIONS = ["ai.administer", "ai.read", "ai.review", "ai.use",
                   "customer.administer", "customer.erase", "customer.merge", "customer.read", "customer.read_sensitive",
                   "customer.verify", "customer.write",  # Phase 9
                   "knowledge.publish", "knowledge.read", "knowledge.write",  # Phase 11
                   "membership.change_status", "membership.invite", "membership.read", "role.assign", "role.revoke",
                   "security_event.read"]


def tests(db):
    q = db.session

    def run(sql, user):
        ok, out, err = q(sql, user)
        assert ok, err
        return out

    def admin(sql):
        return run(sql, "postgres")

    def idn(sql):
        return run(sql, "mr_identity")

    def sees(sql, expected, user="mr_app"):
        ok, out, err = q(sql, user)
        assert ok, err
        assert out == expected, f"expected {expected}, got {out}"

    def refused(sql, needle, user="mr_app"):
        ok, out, err = q(sql, user)
        assert not ok, f"statement succeeded: {out}"
        assert needle in err, err

    def principal(kind="human"):
        return idn(f"INSERT INTO identity.principal (kind) VALUES ('{kind}') RETURNING id")[0]

    def member(tenant, who, status="active", role=None):
        m = admin(f"INSERT INTO app.membership (tenant_id, principal_id, status) VALUES ('{tenant}', '{who}', '{status}') "
                  f"RETURNING id")[0]
        if role:
            admin(f"INSERT INTO app.role_assignment (tenant_id, membership_id, role, granted_by) "
                  f"VALUES ('{tenant}', '{m}', '{role}', '{m}')")
        return m

    def tok(tenant, who=None, mfa=True, **kw):
        # Actors are level-2 sessions unless a test says otherwise; a token with no principal cannot carry mfa.
        return mint(tenant, sub=who, mfa=bool(who) and mfa, **kw)

    def decide(tenant, who, permission, mfa=True):
        ok, out, err = q(with_token(tok(tenant, who, mfa), f"SELECT app.decide('{permission}')"), "mr_app")
        assert ok, err
        return out[0]

    def as_a(who, sql, user="mr_app"):
        return q(with_token(tok(A, who), sql), user)

    def as_plain(who, sql, user="mr_app"):
        return q(with_token(tok(A, who, mfa=False), sql), user)

    def events(tenant, who):
        return run(with_token(tok(tenant, who), "SELECT event_type FROM app.security_event ORDER BY id"), "mr_app")

    ok, _, err = q(f"INSERT INTO app_private.tenant_keys (kid, secret, state) VALUES "
                   f"('k1', decode('{KEY1}', 'hex'), 'active')", "postgres")
    assert ok, err
    for t, name in ((A, "tenant-a"), (B, "tenant-b")):
        admin(f"INSERT INTO platform.tenant (id, idempotency_key, display_name, jurisdiction, data_region) "
              f"VALUES ('{t}', 'seed-{name}-0001', '{name}', 'NG', 'ng-lagos-1')")
    for t in (A, B):
        ok, out, err = q(f"SELECT platform.transition_tenant('{t}', 'active', 'test setup', 1)", "mr_platform")
        assert ok, err

    ADM, MEM, MGR, OUT, STR = (principal() for _ in range(5))
    m_adm = member(A, ADM, role="tenant_admin")
    m_mem = member(A, MEM, role="member")
    m_mgr = member(A, MGR, role="membership_manager")
    m_out = member(B, OUT, role="tenant_admin")

    # ---- principals ---------------------------------------------------------------------------------------------------
    def principal_basics():
        assert principal("service")
        refused("INSERT INTO identity.principal (kind) VALUES ('robot')", "violates check constraint", "mr_identity")
        refused("INSERT INTO identity.principal (kind, state) VALUES ('human', 'disabled')", "permission denied", "mr_identity")

    yield "TEST", "principals are human or service; the identity role cannot choose id or state at creation", principal_basics

    def principal_immutable():
        p = principal()
        for col, val in (("id", f"'{uuid.uuid4()}'"), ("kind", "'service'"), ("created_at", "now()")):
            refused(f"UPDATE identity.principal SET {col} = {val} WHERE id = '{p}'", "permission denied", "mr_identity")
            refused(f"UPDATE identity.principal SET {col} = {val} WHERE id = '{p}'", "principal: immutable column", "postgres")
        refused(f"DELETE FROM identity.principal WHERE id = '{p}'", "principal: rows are never deleted", "postgres")
        refused(f"DELETE FROM identity.principal WHERE id = '{p}'", "permission denied", "mr_identity")

    yield "TEST", "a principal's id, kind and creation time never change and a principal is never deleted", principal_immutable

    def principal_state():
        p = principal()
        sees(f"UPDATE identity.principal SET state = 'disabled' WHERE id = '{p}' RETURNING state", ["disabled"], "mr_identity")
        # owner decision 2026-12-21 (identity 005): a disabled principal is never re-enabled
        refused(f"UPDATE identity.principal SET state = 'active' WHERE id = '{p}'", "principal: disabled is final", "mr_identity")
        refused(f"UPDATE identity.principal SET state = 'deleted' WHERE id = '{principal()}'", "violates check constraint", "mr_identity")

    yield "TEST", "a principal can be disabled, never re-enabled, and nothing else", principal_state

    def runtime_cannot_write_identity():
        refused("INSERT INTO identity.principal (kind) VALUES ('human')", "permission denied", "mr_app")
        refused(with_token(tok(A, ADM), f"UPDATE identity.principal SET state = 'disabled' WHERE id = '{ADM}'"), "permission denied")
        refused(f"UPDATE identity.principal SET state = 'disabled' WHERE id = '{ADM}'", "tenant token rejected: missing")
        sees(f"SELECT state FROM identity.principal WHERE id = '{ADM}'", ["active"], "postgres")
        refused("SELECT * FROM identity.principal", "permission denied", "mr_dispatcher")
        refused("SELECT * FROM identity.principal", "permission denied", "mr_platform")
        refused("SELECT * FROM identity.external_identity", "permission denied", "mr_app")

    yield "TEST", "the runtime, dispatcher and platform roles cannot write principals or read external identities", runtime_cannot_write_identity

    def principals_visible_to_members_only():
        sees(with_token(tok(A, ADM), "SELECT id FROM identity.principal ORDER BY id"), sorted([ADM, MEM, MGR]))
        sees(with_token(tok(B, OUT), "SELECT id FROM identity.principal"), [OUT])
        refused("SELECT id FROM identity.principal", "tenant token rejected: missing")
        sees(with_token(tok(A, ADM), "SELECT count(*) FROM identity.principal WHERE state = 'disabled'"), ["0"])

    yield "TEST", "a tenant sees only its own members' principals, with no tenant token nothing, and other tenants' none", \
        principals_visible_to_members_only

    yield "TEST", "no email, name or phone column exists in the identity schema (identity is not an address)", lambda: sees(
        "SELECT table_name || '.' || column_name FROM information_schema.columns WHERE table_schema = 'identity' "
        "AND column_name ~* '(mail|phone|address|full_?name|display_?name|first_?name|last_?name|surname)'", [], "postgres")

    # ---- external identities ------------------------------------------------------------------------------------------
    def external_basics():
        p1, p2 = principal(), principal()
        sees(f"INSERT INTO identity.external_identity (principal_id, provider, subject) "
             f"VALUES ('{p1}', 'oidc-test', 'sub-1') RETURNING state", ["active"], "mr_identity")
        refused(f"INSERT INTO identity.external_identity (principal_id, provider, subject) "
                f"VALUES ('{p2}', 'oidc-test', 'sub-1')", "duplicate key", "mr_identity")
        sees(f"INSERT INTO identity.external_identity (principal_id, provider, subject) "
             f"VALUES ('{p2}', 'other-idp', 'sub-1') RETURNING 1", ["1"], "mr_identity")
        refused(f"INSERT INTO identity.external_identity (principal_id, provider, subject) VALUES ('{p2}', 'oidc-test', '')",
                "violates check constraint", "mr_identity")
        refused(f"INSERT INTO identity.external_identity (principal_id, provider, subject) VALUES ('{p2}', 'Bad Provider', 'x')",
                "violates check constraint", "mr_identity")

    yield "TEST", "an external subject links to exactly one principal per provider; collisions and malformed values fail", external_basics

    def external_final():
        p1, p2 = principal(), principal()
        e = idn(f"INSERT INTO identity.external_identity (principal_id, provider, subject) "
                f"VALUES ('{p1}', 'oidc-test', 'sub-final') RETURNING id")[0]
        for col, val in (("provider", "'x'"), ("subject", "'y'"), ("principal_id", f"'{p2}'")):
            refused(f"UPDATE identity.external_identity SET {col} = {val} WHERE id = '{e}'", "permission denied", "mr_identity")
            refused(f"UPDATE identity.external_identity SET {col} = {val} WHERE id = '{e}'",
                    "external identity: immutable column", "postgres")
        sees(f"UPDATE identity.external_identity SET state = 'unlinked' WHERE id = '{e}' RETURNING state", ["unlinked"], "mr_identity")
        refused(f"UPDATE identity.external_identity SET state = 'active' WHERE id = '{e}'", "external identity: unlinked is final",
                "mr_identity")
        refused(f"INSERT INTO identity.external_identity (principal_id, provider, subject) "
                f"VALUES ('{p2}', 'oidc-test', 'sub-final')", "duplicate key", "mr_identity")
        refused(f"DELETE FROM identity.external_identity WHERE id = '{e}'", "external identity: rows are never deleted", "postgres")

    yield "TEST", "a link is immutable, unlinking is final and an unlinked subject cannot be taken over by another principal", \
        external_final

    def external_disabled():
        p = principal()
        idn(f"UPDATE identity.principal SET state = 'disabled' WHERE id = '{p}'")
        refused(f"INSERT INTO identity.external_identity (principal_id, provider, subject) VALUES ('{p}', 'oidc-test', 'sub-d')",
                "external identity: principal is disabled", "mr_identity")

    yield "TEST", "a disabled principal cannot gain a new external identity", external_disabled

    # ---- catalogue ----------------------------------------------------------------------------------------------------
    yield "TEST", "the permission catalogue is exactly the defined permissions", lambda: sees(
        "SELECT code FROM identity.permission ORDER BY code", ALL_PERMISSIONS, "mr_identity")

    def role_catalogue():
        sees("SELECT permission FROM identity.role_permission WHERE role = 'tenant_admin' ORDER BY 1", ALL_PERMISSIONS, "mr_identity")
        sees("SELECT permission FROM identity.role_permission WHERE role = 'membership_manager' ORDER BY 1",
             ["membership.change_status", "membership.invite", "membership.read", "role.assign"], "mr_identity")
        sees("SELECT permission FROM identity.role_permission WHERE role = 'member'", ["membership.read"], "mr_identity")
        sees("SELECT permission FROM identity.role_permission WHERE role = 'support_agent' ORDER BY 1",
             ["ai.read", "ai.review", "ai.use", "customer.read", "customer.write", "knowledge.read"], "mr_identity")
        for role, permissions in (("knowledge_editor", ["knowledge.read", "knowledge.write"]),
                                  ("knowledge_publisher", ["knowledge.publish", "knowledge.read"])):
            sees(f"SELECT permission FROM identity.role_permission WHERE role = '{role}' ORDER BY 1", permissions, "mr_identity")
        sees("SELECT permission FROM identity.role_permission WHERE role = 'identity_steward' ORDER BY 1",
             ["customer.merge", "customer.read", "customer.read_sensitive", "customer.verify", "customer.write"], "mr_identity")

    yield "TEST", "roles map to exactly the permissions documented, with no wildcard", role_catalogue

    def catalogue_read_only():
        for sql in ("INSERT INTO identity.permission (code, description) VALUES ('x.y', 'z')",
                    "UPDATE identity.role_permission SET permission = 'role.assign' WHERE role = 'member'",
                    "INSERT INTO identity.role_permission (role, permission) VALUES ('member', 'role.assign')",
                    "DELETE FROM identity.role WHERE name = 'member'"):
            for user in ("mr_app", "mr_identity"):
                refused(sql, "permission denied", user)

    yield "TEST", "no runtime or identity role can change the permission catalogue or role mapping", catalogue_read_only

    yield "TEST", "no permission code is a wildcard", lambda: sees(
        "SELECT code FROM identity.permission WHERE code !~ '^[a-z_]+[.][a-z_]+$'", [], "postgres")

    # ---- the access decision -----------------------------------------------------------------------------------------
    def decision_basics():
        assert decide(A, ADM, "membership.read") == "ALLOW"
        assert decide(A, MEM, "membership.read") == "ALLOW"
        assert decide(A, MEM, "role.assign") == "DENY"
        assert decide(A, MEM, "security_event.read") == "DENY"
        for perm in ALL_PERMISSIONS:
            assert decide(A, ADM, perm) == "ALLOW", perm

    yield "TEST", "the decision allows exactly what the member's roles grant and denies the rest", decision_basics

    def decision_unknown_and_missing():
        assert decide(A, ADM, "ticket.delete") == "POLICY_UNAVAILABLE"
        assert decide(A, ADM, "*") == "POLICY_UNAVAILABLE"
        assert decide(A, ADM, "membership.*") == "POLICY_UNAVAILABLE"
        assert decide(A, None, "membership.read") == "INVALID_PRINCIPAL"

    yield "TEST", "an unknown permission, a wildcard or a token without a principal is never allowed", decision_unknown_and_missing

    def decision_requires_token():
        refused("SELECT app.decide('membership.read')", "tenant token rejected: missing")
        refused(with_token("garbage", "SELECT app.decide('membership.read')"), "tenant token rejected: malformed")
        refused(with_token(mint(A, kid="k9", sub=ADM), "SELECT app.decide('membership.read')"), "tenant token rejected: unknown-kid")

    yield "TEST", "without a valid token the decision raises; it never returns ALLOW", decision_requires_token

    def decision_not_forgeable():
        good = tok(A, ADM)
        head, sig = good.split(".")
        forged_payload = craft({"tid": A, "sub": ADM, "kid": "k1", "iat": 1, "exp": 2, "aud": "mr-db"}, key="11" * 32)
        refused(with_token(forged_payload, "SELECT app.decide('membership.read')"), "tenant token rejected")
        swapped = craft({"tid": A, "sub": STR, "kid": "k1", "iat": 1_000_000_000_000, "exp": 1_000_000_000_060, "aud": "mr-db"},
                        key="22" * 32)
        refused(with_token(swapped, "SELECT app.decide('membership.read')"), "tenant token rejected")
        import base64
        import json
        claims = json.loads(base64.urlsafe_b64decode(head + "=" * (-len(head) % 4)))
        claims["sub"] = MEM
        tampered = base64.urlsafe_b64encode(json.dumps(claims).encode()).rstrip(b"=").decode() + "." + sig
        refused(with_token(tampered, "SELECT app.decide('membership.read')"), "tenant token rejected: bad-signature")

    yield "TEST", "a forged, re-signed or tampered principal claim is rejected", decision_not_forgeable

    def decision_ignores_settings():
        sees(with_token(tok(A, STR), "SET LOCAL app.principal_id = '" + ADM + "'; SELECT app.decide('role.assign')"),
             ["INVALID_PRINCIPAL"])
        sees(with_token(tok(A, STR), "SET LOCAL app.principal = '" + ADM + "'; SELECT app.decide('role.assign')"),
             ["INVALID_PRINCIPAL"])

    yield "TEST", "the principal comes only from the signed token; a session setting changes nothing", decision_ignores_settings

    def decision_membership_states():
        for status in ("invited", "suspended", "revoked"):
            p = principal()
            member(A, p, status=status, role="tenant_admin")
            assert decide(A, p, "membership.read") == "INVALID_PRINCIPAL", status
        assert decide(A, STR, "membership.read") == "INVALID_PRINCIPAL"

    yield "TEST", "only an active membership counts; invited, suspended, revoked or no membership is an invalid principal", \
        decision_membership_states

    def decision_cross_tenant():
        assert decide(B, ADM, "membership.read") == "INVALID_PRINCIPAL"
        assert decide(A, OUT, "membership.read") == "INVALID_PRINCIPAL"
        assert decide(B, OUT, "role.assign") == "ALLOW"

    yield "TEST", "a principal's authority in one tenant gives nothing in another", decision_cross_tenant

    def decision_disable_and_revoke():
        p = principal()
        m = member(A, p, role="tenant_admin")
        assert decide(A, p, "role.assign") == "ALLOW"
        idn(f"UPDATE identity.principal SET state = 'disabled' WHERE id = '{p}'")
        assert decide(A, p, "role.assign") == "INVALID_PRINCIPAL"
        p = principal()
        m = member(A, p, role="tenant_admin")
        assert decide(A, p, "role.assign") == "ALLOW"
        admin(f"UPDATE app.role_assignment SET state = 'revoked' WHERE membership_id = '{m}'")
        assert decide(A, p, "role.assign") == "DENY"
        admin(f"UPDATE app.membership SET status = 'suspended' WHERE id = '{m}'")
        assert decide(A, p, "membership.read") == "INVALID_PRINCIPAL"

    yield "TEST", "disabling a principal, revoking a role or suspending a membership takes effect on the next statement", \
        decision_disable_and_revoke

    def decision_tenant_state():
        t = plat_tenant()
        p = principal()
        admin(f"INSERT INTO app.membership (tenant_id, principal_id, status) VALUES ('{t}', '{p}', 'active')")
        sees(with_token(tok(t, p), "SELECT app.decide('membership.read')"), ["DENY"])
        run(f"SELECT platform.transition_tenant('{t}', 'suspended', 'test', 2)", "mr_platform")
        refused(with_token(tok(t, p), "SELECT app.decide('membership.read')"), "tenant rejected: not-active")

    def plat_tenant():
        t = run(f"SELECT platform.provision_tenant('key-id-{uuid.uuid4().hex[:8]}', 'idt', 'NG', 'ng-lagos-1')", "mr_platform")[0]
        run(f"SELECT platform.transition_tenant('{t}', 'active', 'test', 1)", "mr_platform")
        return t

    yield "TEST", "a suspended tenant stops every decision, including for a member with a live token", decision_tenant_state

    # ---- membership authorization (closes I-F03) ---------------------------------------------------------------------
    def membership_needs_authority():
        new = principal()
        ok, out, err = q(with_token(mint(A), f"INSERT INTO app.membership (tenant_id, principal_id) VALUES ('{A}', '{new}')"), "mr_app")
        assert not ok and "authorization denied: membership.invite" in err, err
        ok, out, err = as_a(MEM, f"INSERT INTO app.membership (tenant_id, principal_id) VALUES ('{A}', '{new}')")
        assert not ok and "authorization denied: membership.invite" in err, err
        ok, out, err = as_a(MGR, f"INSERT INTO app.membership (tenant_id, principal_id) VALUES ('{A}', '{new}') RETURNING status")
        assert ok and out == ["invited"], err

    yield "TEST", "inviting a member needs the invite permission; a bare tenant token or an ordinary member is refused", \
        membership_needs_authority

    def membership_status_authority():
        p = principal()
        m = member(A, p, status="invited")
        ok, _, err = as_a(MEM, f"UPDATE app.membership SET status = 'active' WHERE id = '{m}'")
        assert not ok and "authorization denied: membership.change_status" in err, err
        ok, out, err = as_a(MGR, f"UPDATE app.membership SET status = 'active' WHERE id = '{m}' RETURNING status")
        assert ok and out == ["active"], err

    yield "TEST", "changing a member's status needs the change-status permission", membership_status_authority

    def membership_ceiling():
        ok, _, err = as_a(MGR, f"UPDATE app.membership SET status = 'suspended' WHERE id = '{m_adm}'")
        assert not ok and "authorization denied: target exceeds actor" in err, err
        peer = principal()
        m_peer = member(A, peer, role="membership_manager")
        ok, out, err = as_a(MGR, f"UPDATE app.membership SET status = 'suspended' WHERE id = '{m_peer}' RETURNING status")
        assert ok and out == ["suspended"], err
        ok, out, err = as_a(ADM, f"UPDATE app.membership SET status = 'active' WHERE id = '{m_peer}' RETURNING status")
        assert ok and out == ["active"], err
        assert run(f"SELECT status FROM app.membership WHERE id = '{m_adm}'", "postgres") == ["active"]

    yield "TEST", "a manager cannot suspend or revoke a member who holds permissions the manager lacks; an equal can be", membership_ceiling

    def membership_no_self_service():
        ok, _, err = as_a(ADM, f"UPDATE app.membership SET status = 'revoked' WHERE id = '{m_adm}'")
        assert not ok and "authorization denied: own membership" in err, err
        ok, out, err = q(f"SELECT status FROM app.membership WHERE id = '{m_adm}'", "postgres")
        assert out == ["active"]

    yield "TEST", "nobody changes their own membership status, even an administrator", membership_no_self_service

    def membership_principal_exists():
        refused(f"INSERT INTO app.membership (tenant_id, principal_id) VALUES ('{A}', '{uuid.uuid4()}')", "violates foreign key",
                "postgres")

    yield "TEST", "a membership cannot reference a principal that does not exist", membership_principal_exists

    def membership_cross_tenant():
        p = principal()
        ok, _, err = as_a(ADM, f"INSERT INTO app.membership (tenant_id, principal_id) VALUES ('{B}', '{p}')")
        assert not ok and "row-level security" in err, err
        ok, out, err = as_a(ADM, f"UPDATE app.membership SET status = 'revoked' WHERE id = '{m_out}' RETURNING 1")
        assert ok and out == [], err

    yield "TEST", "an administrator of one tenant cannot invite into or change memberships of another", membership_cross_tenant

    # ---- role assignment ---------------------------------------------------------------------------------------------
    def assign_ok():
        p = principal()
        m = member(A, p)
        ok, out, err = as_a(ADM, f"INSERT INTO app.role_assignment (tenant_id, membership_id, role) "
                                 f"VALUES ('{A}', '{m}', 'member') RETURNING granted_by")
        assert ok and out == [m_adm], err
        assert decide(A, p, "membership.read") == "ALLOW"
        refused(with_token(tok(A, ADM), f"INSERT INTO app.role_assignment (tenant_id, membership_id, role, granted_by) "
                                        f"VALUES ('{A}', '{m}', 'member', '{m_mem}')"), "permission denied")

    yield "TEST", "an administrator assigns a role; the granter is recorded by the database and cannot be supplied", assign_ok

    def assign_needs_authority():
        p = principal()
        m = member(A, p)
        for who in (MEM,):
            ok, _, err = as_a(who, f"INSERT INTO app.role_assignment (tenant_id, membership_id, role) "
                                   f"VALUES ('{A}', '{m}', 'member')")
            assert not ok and ("authorization denied: role.assign" in err), err
        assert decide(A, p, "membership.read") == "DENY"

    yield "TEST", "assigning a role needs the role-assign permission; an ordinary member is refused", assign_needs_authority

    def assign_unauthenticated():
        p = principal()
        m = member(A, p)
        for who in (STR, None):
            ok, _, err = as_a(who, f"INSERT INTO app.role_assignment (tenant_id, membership_id, role) "
                                   f"VALUES ('{A}', '{m}', 'member')")
            assert not ok and "authorization denied: role.assign" in err, err

    yield "TEST", "a stranger or a token without a principal cannot assign a role", assign_unauthenticated

    def assign_no_self():
        ok, _, err = as_a(ADM, f"INSERT INTO app.role_assignment (tenant_id, membership_id, role) "
                               f"VALUES ('{A}', '{m_adm}', 'tenant_admin')")
        assert not ok and "authorization denied: self assignment" in err, err
        ok, _, err = as_a(MGR, f"INSERT INTO app.role_assignment (tenant_id, membership_id, role) "
                               f"VALUES ('{A}', '{m_mgr}', 'membership_manager')")
        assert not ok and "authorization denied: self assignment" in err, err

    yield "TEST", "nobody can assign a role to themselves", assign_no_self

    def assign_ceiling():
        p = principal()
        m = member(A, p)
        ok, _, err = as_a(MGR, f"INSERT INTO app.role_assignment (tenant_id, membership_id, role) "
                               f"VALUES ('{A}', '{m}', 'tenant_admin')")
        assert not ok and "authorization denied: role exceeds granter" in err, err
        ok, out, err = as_a(MGR, f"INSERT INTO app.role_assignment (tenant_id, membership_id, role) "
                                 f"VALUES ('{A}', '{m}', 'member') RETURNING 1")
        assert ok, err
        ok, out, err = as_a(MGR, f"INSERT INTO app.role_assignment (tenant_id, membership_id, role) "
                                 f"VALUES ('{A}', '{m}', 'membership_manager') RETURNING 1")
        assert ok, err

    yield "TEST", "nobody can grant a role carrying a permission they do not hold themselves", assign_ceiling

    def assign_target_rules():
        p = principal()
        m = member(A, p, status="suspended")
        ok, _, err = as_a(ADM, f"INSERT INTO app.role_assignment (tenant_id, membership_id, role) "
                               f"VALUES ('{A}', '{m}', 'member')")
        assert not ok and "authorization denied: target membership is not active" in err, err
        ok, _, err = as_a(ADM, f"INSERT INTO app.role_assignment (tenant_id, membership_id, role) "
                               f"VALUES ('{A}', '{m_out}', 'member')")
        assert not ok, "cross-tenant assignment succeeded"
        ok, _, err = as_a(ADM, f"INSERT INTO app.role_assignment (tenant_id, membership_id, role) "
                               f"VALUES ('{B}', '{m_out}', 'member')")
        assert not ok and "authorization denied: wrong tenant" in err, err
        ok, _, err = as_a(ADM, f"INSERT INTO app.role_assignment (tenant_id, membership_id, role) "
                               f"VALUES ('{A}', '{m_mem}', 'superuser')")
        assert not ok and "violates foreign key" in err, err

    yield "TEST", "a role goes only to an active member of the same tenant and only a defined role exists", assign_target_rules

    def assign_unique_and_revoke():
        p = principal()
        m = member(A, p)
        ins = f"INSERT INTO app.role_assignment (tenant_id, membership_id, role) VALUES ('{A}', '{m}', 'member') RETURNING id"
        ok, out, err = as_a(ADM, ins)
        assert ok, err
        rid = out[0]
        ok, _, err = as_a(ADM, ins)
        assert not ok and "duplicate key" in err, err
        ok, _, err = as_a(MEM, f"UPDATE app.role_assignment SET state = 'revoked' WHERE id = '{rid}'")
        assert not ok and "authorization denied: role.revoke" in err, err
        ok, out, err = as_a(ADM, f"UPDATE app.role_assignment SET state = 'revoked' WHERE id = '{rid}' RETURNING state")
        assert ok and out == ["revoked"], err
        assert decide(A, p, "membership.read") == "DENY"
        ok, _, err = as_a(ADM, f"UPDATE app.role_assignment SET state = 'active' WHERE id = '{rid}'")
        assert not ok and "role assignment: revoked is final" in err, err
        ok, _, err = as_a(ADM, ins)
        assert ok, err

    yield "TEST", "a role is held once, revoking needs the revoke permission, is immediate and final, and can be re-granted anew", \
        assign_unique_and_revoke

    def revoke_no_self():
        ra = admin(f"SELECT id FROM app.role_assignment WHERE membership_id = '{m_adm}'")[0]
        ok, _, err = as_a(ADM, f"UPDATE app.role_assignment SET state = 'revoked' WHERE id = '{ra}'")
        assert not ok and "authorization denied: self assignment" in err, err

    yield "TEST", "nobody can revoke their own role", revoke_no_self

    def assignment_columns():
        ra = admin(f"SELECT id FROM app.role_assignment WHERE membership_id = '{m_mem}'")[0]
        for col, val in (("role", "'tenant_admin'"), ("membership_id", f"'{m_adm}'"), ("granted_by", f"'{m_adm}'"),
                         ("tenant_id", f"'{B}'")):
            refused(with_token(tok(A, ADM), f"UPDATE app.role_assignment SET {col} = {val} WHERE id = '{ra}'"), "permission denied")
            refused(f"UPDATE app.role_assignment SET {col} = {val} WHERE id = '{ra}'", "role assignment: immutable column", "postgres")
        refused(with_token(tok(A, ADM), f"DELETE FROM app.role_assignment WHERE id = '{ra}'"), "permission denied")
        refused(f"DELETE FROM app.role_assignment WHERE id = '{ra}'", "role assignment: rows are never deleted", "postgres")

    yield "TEST", "an assignment's role, holder, granter and tenant are fixed and it is never deleted", assignment_columns

    def assignment_race():
        p = principal()
        m = member(A, p)
        sql = with_token(tok(A, ADM), f"INSERT INTO app.role_assignment (tenant_id, membership_id, role) "
                                      f"VALUES ('{A}', '{m}', 'member')")
        outcomes = []

        def one():
            outcomes.append(q(sql, "mr_app")[0])

        threads = [threading.Thread(target=one) for _ in range(6)]
        for t in threads:
            t.start()
        for t in threads:
            t.join()
        assert sum(outcomes) == 1, f"{sum(outcomes)} of 6 concurrent identical assignments succeeded"

    yield "TEST", "six concurrent identical role assignments produce exactly one", assignment_race

    # ---- interim security event record -------------------------------------------------------------------------------
    def audit_records_actions():
        p = principal()
        before = len(events(A, ADM))
        ok, out, err = as_a(ADM, f"INSERT INTO app.membership (tenant_id, principal_id) VALUES ('{A}', '{p}') RETURNING id")
        assert ok, err
        m = out[0]
        ok, _, err = as_a(ADM, f"UPDATE app.membership SET status = 'active' WHERE id = '{m}'")
        assert ok, err
        ok, out, err = as_a(ADM, f"INSERT INTO app.role_assignment (tenant_id, membership_id, role) "
                                 f"VALUES ('{A}', '{m}', 'member') RETURNING id")
        assert ok, err
        ok, _, err = as_a(ADM, f"UPDATE app.role_assignment SET state = 'revoked' WHERE id = '{out[0]}'")
        assert ok, err
        assert events(A, ADM)[before:] == ["membership.invited", "membership.status_changed", "role.assigned", "role.revoked"]
        sees(f"SELECT actor_principal, subject_membership FROM app.security_event WHERE event_type = 'membership.invited' "
             f"AND subject_membership = '{m}'", [f"{ADM}|{m}"], "postgres")

    yield "TEST", "each successful membership or role change records one event naming the actor and the subject, in the same transaction", \
        audit_records_actions

    def audit_read_gate():
        assert len(events(A, ADM)) >= 4
        assert events(A, MEM) == []
        assert events(B, OUT) == []
        sees(with_token(tok(A, MEM), "SELECT count(*) FROM app.security_event"), ["0"])

    yield "TEST", "only a holder of the read permission sees events, and only its own tenant's", audit_read_gate

    def audit_not_writable():
        for sql in (f"INSERT INTO app.security_event (tenant_id, event_type) VALUES ('{A}', 'role.assigned')",
                    "UPDATE app.security_event SET event_type = 'role.revoked'", "DELETE FROM app.security_event",
                    "TRUNCATE app.security_event"):
            refused(with_token(tok(A, ADM), sql), "permission denied")
        refused(with_token(tok(A, ADM), f"SELECT identity_audit.record('role.assigned', '{m_mem}', 'forged')"),
                "audit: trigger context only")

    yield "TEST", "the runtime role cannot write, change, delete or truncate events, nor call the recorder directly", audit_not_writable

    def audit_append_only():
        refused("UPDATE app.security_event SET detail = 'x'", "security event: append only", "postgres")
        refused("DELETE FROM app.security_event", "security event: append only", "postgres")
        refused("TRUNCATE app.security_event", "security event: append only", "postgres")

    yield "TEST", "events are append-only even for a superuser", audit_append_only

    def audit_failure_aborts():
        p = principal()
        admin("REVOKE INSERT ON app.security_event FROM mr_auditor")
        try:
            ok, _, err = as_a(ADM, f"INSERT INTO app.membership (tenant_id, principal_id) VALUES ('{A}', '{p}')")
            assert not ok, "the action succeeded although its event could not be written"
        finally:
            admin("GRANT INSERT ON app.security_event TO mr_auditor")
        sees(f"SELECT count(*) FROM app.membership WHERE principal_id = '{p}'", ["0"], "postgres")

    yield "TEST", "if the event cannot be written the action does not happen", audit_failure_aborts

    def audit_denials_not_recorded():
        before = len(events(A, ADM))
        ok, _, err = as_a(MEM, f"INSERT INTO app.membership (tenant_id, principal_id) VALUES ('{A}', '{principal()}')")
        assert not ok
        assert len(events(A, ADM)) == before, "a denied attempt was recorded (limitation no longer present)"

    yield "HAZARD", "denied attempts leave no event: a rolled-back statement cannot keep its own audit row (needs an autonomous write path)", \
        audit_denials_not_recorded

    # ---- sessions (migration 002) ---------------------------------------------------------------------------------------
    def sha(text):
        return hashlib.sha256(text.encode()).hexdigest()

    def new_session(who, token, absolute="2 hours", idle=600):
        return idn(f"INSERT INTO identity.session (principal_id, assurance, absolute_expires_at, idle_seconds, current_hash) "
                   f"VALUES ('{who}', 'password', now() + interval '{absolute}', {idle}, '{sha(token)}') RETURNING id")[0]

    def refresh(sid, presented, new):
        return idn(f"SELECT identity.refresh_session('{sid}', '{sha(presented)}', '{sha(new)}')")[0]

    def session_rotation_and_replay():
        who = principal()
        sid = new_session(who, "t0")
        assert refresh(sid, "t0", "t1") == "ok"
        assert refresh(sid, "guess", "tx") == "unknown"
        assert idn(f"SELECT revoked_at IS NULL FROM identity.session WHERE id = '{sid}'") == ["t"]
        assert refresh(sid, "t0", "t2") == "replay"
        assert refresh(sid, "t1", "t3") == "revoked", "the newest token must die with the session"
        assert idn(f"SELECT cardinality(previous_hashes) FROM identity.session WHERE id = '{sid}'") == ["1"]

    yield "TEST", "a refresh rotates the token; an old token is a replay that revokes the session, the newest token included", \
        session_rotation_and_replay

    def session_expiry():
        who = principal()
        sid = new_session(who, "e0")
        admin(f"UPDATE identity.session SET last_seen_at = now() - interval '2 hours' WHERE id = '{sid}'")
        assert refresh(sid, "e0", "e1") == "expired"
        sid2 = new_session(who, "e2", absolute="1 second")
        time.sleep(1.3)
        assert refresh(sid2, "e2", "e3") == "expired"

    yield "TEST", "idle and absolute expiry stop a refresh even with the right token", session_expiry

    def session_race():
        who = principal()
        sid = new_session(who, "r0")
        results = []

        def one(i):
            results.append(idn(f"SELECT identity.refresh_session('{sid}', '{sha('r0')}', '{sha(f'r-new-{i}')}')")[0]
               )

        threads = [threading.Thread(target=one, args=(i,)) for i in range(6)]
        for t in threads:
            t.start()
        for t in threads:
            t.join()
        assert results.count("ok") == 1, results
        assert results.count("replay") >= 1 and set(results) <= {"ok", "replay", "revoked"}, results
        assert idn(f"SELECT revoked_at IS NOT NULL FROM identity.session WHERE id = '{sid}'") == ["t"]

    yield "TEST", "six concurrent refreshes of one token: exactly one succeeds, the rest are replays and the session ends", session_race

    def session_principal_disabled():
        who = principal()
        s1, s2 = new_session(who, "d0"), new_session(who, "d1")
        idn(f"UPDATE identity.principal SET state = 'disabled' WHERE id = '{who}'")
        assert idn(f"SELECT count(*) FROM identity.session WHERE principal_id = '{who}' AND revoked_at IS NOT NULL") == ["2"]
        assert refresh(s1, "d0", "d2") == "revoked"

    yield "TEST", "disabling a principal revokes all its sessions at once", session_principal_disabled

    def session_integrity():
        who = principal()
        sid = new_session(who, "i0")
        refused(f"UPDATE identity.session SET assurance = 'mfa' WHERE id = '{sid}'", "permission denied", "mr_identity")
        refused(f"UPDATE identity.session SET idle_seconds = 1800 WHERE id = '{sid}'", "permission denied", "mr_identity")
        refused(f"DELETE FROM identity.session WHERE id = '{sid}'", "permission denied", "mr_identity")
        refused(f"DELETE FROM identity.session WHERE id = '{sid}'", "session: rows are never deleted", "postgres")
        assert refresh(sid, "i0", "i1") == "ok"
        refused(f"UPDATE identity.session SET previous_hashes = '{{}}' WHERE id = '{sid}'", "used token hashes are kept", "mr_identity")
        refused(f"INSERT INTO identity.session (principal_id, assurance, absolute_expires_at, idle_seconds, current_hash) "
                f"VALUES ('{who}', 'password', now() + interval '2 hours', 60, '{sha('i1')}')", "duplicate key", "mr_identity")
        for absolute, idle, h, needle in (("13 hours", 60, sha("x1"), "violates check constraint"), ("1 hour", 1801, sha("x2"), "violates check constraint"),
                                           ("1 hour", 60, "plaintext-token", "violates check constraint")):
            refused(f"INSERT INTO identity.session (principal_id, assurance, absolute_expires_at, idle_seconds, current_hash) "
                    f"VALUES ('{who}', 'password', now() + interval '{absolute}', {idle}, '{h}')", needle, "mr_identity")
        idn(f"UPDATE identity.session SET revoked_at = now() WHERE id = '{sid}'")
        refused(f"UPDATE identity.session SET revoked_at = NULL WHERE id = '{sid}'", "revoked is final", "mr_identity")
        refused(f"SELECT identity.refresh_session('{sid}', '{sha('i1')}', 'short')", "sha-256", "mr_identity")

    yield "TEST", "session identity, limits and used hashes are fixed; hashes are digests; revoked is final; sessions are never deleted", \
        session_integrity

    def session_unreadable():
        for role in ("mr_app", "mr_platform"):
            refused("SELECT * FROM identity.session", "permission denied", role)
            refused("SELECT identity.refresh_session(gen_random_uuid(), 'a', 'b')", "permission denied", role)

    yield "TEST", "neither the runtime role nor the platform role can read sessions or refresh one", session_unreadable

    def typescript_session_code():
        done = subprocess.run(["node", str(HERE / "session_ports_check.mjs"), str(db.port)], capture_output=True, text=True, encoding="utf-8")
        shown = "\n".join(l for l in done.stdout.splitlines() if not l.startswith("PASS"))
        assert done.returncode == 0, (shown or done.stderr)[-1500:]

    yield "TEST", "the TypeScript session code (pg driver, real connection as the identity role) behaves correctly against the migrated database", \
        typescript_session_code

    # ---- privileged grants (migration 002) ------------------------------------------------------------------------------
    OP, APPROVER, OTHER_OP = principal(), principal(), principal()

    def ensure_role(who, role):
        idn(f"INSERT INTO identity.platform_role (principal_id, role) SELECT '{who}', '{role}' WHERE NOT EXISTS "
            f"(SELECT 1 FROM identity.platform_role WHERE principal_id = '{who}' AND role = '{role}' AND revoked_at IS NULL)")

    ensure_role(OP, "operator")
    ensure_role(OTHER_OP, "operator")
    ensure_role(APPROVER, "grant_approver")
    WHY = "customer escalation 4821, investigating failed sync"

    def request(kind="standard", who=None, tenant=None, perms="'membership.read'", expires="NULL", reason=WHY):
        ensure_role(who or OP, "operator")
        return idn(f"INSERT INTO identity.privileged_grant (kind, requester, tenant_id, permissions, reason, expires_at) "
                   f"VALUES ('{kind}', '{who or OP}', '{tenant or A}', ARRAY[{perms}], '{reason}', {expires}) RETURNING id")[0]

    def approve(gid, by=None, expires="now() + interval '1 hour'"):
        ensure_role(by or APPROVER, "grant_approver")
        return idn(f"UPDATE identity.privileged_grant SET approver = '{by or APPROVER}', expires_at = {expires} WHERE id = '{gid}' RETURNING id")

    def op_decision(permission, who=None, tenant=None):
        return decide(tenant or A, who or OP, permission)

    def grant_needs_approval():
        assert op_decision("membership.read") == "INVALID_PRINCIPAL", "an operator with no membership and no grant has no access"
        gid = request()
        assert op_decision("membership.read") == "INVALID_PRINCIPAL", "a request alone grants nothing"
        assert approve(gid)
        assert op_decision("membership.read") == "ALLOW"
        assert op_decision("security_event.read") == "INVALID_PRINCIPAL", "only the granted permission"
        assert op_decision("membership.read", tenant=B) == "INVALID_PRINCIPAL", "only the granted tenant"
        assert op_decision("membership.read", who=OTHER_OP) == "INVALID_PRINCIPAL", "only the grantee"

    yield "TEST", "an operator gets nothing from a request; after approval exactly the granted permission, tenant and person", \
        grant_needs_approval

    def grant_approval_rules():
        gid = request()
        ensure_role(OP, "grant_approver")  # so the self-approval attempt reaches the table constraint, not the role check
        refused(f"UPDATE identity.privileged_grant SET approver = '{OP}', expires_at = now() + interval '1 hour' WHERE id = '{gid}'",
                "violates check constraint", "mr_identity")
        refused(f"UPDATE identity.privileged_grant SET approver = '{APPROVER}', expires_at = now() + interval '9 hours' WHERE id = '{gid}'",
                "violates check constraint", "mr_identity")
        refused(f"UPDATE identity.privileged_grant SET approver = '{APPROVER}' WHERE id = '{gid}'", "violates check constraint", "mr_identity")
        dead = principal()
        idn(f"UPDATE identity.principal SET state = 'disabled' WHERE id = '{dead}'")
        refused(f"UPDATE identity.privileged_grant SET approver = '{dead}', expires_at = now() + interval '1 hour' WHERE id = '{gid}'",
                "approver is disabled", "mr_identity")
        assert approve(gid, expires="now() + interval '8 hours'")
        refused(f"UPDATE identity.privileged_grant SET expires_at = now() + interval '2 hours' WHERE id = '{gid}'", "approval is final", "mr_identity")
        refused(f"UPDATE identity.privileged_grant SET approver = '{OTHER_OP}' WHERE id = '{gid}'", "approval is final", "mr_identity")
        assert idn(f"SELECT starts_at <= now() AND starts_at > now() - interval '1 minute' FROM identity.privileged_grant WHERE id = '{gid}'") == ["t"]

    yield "TEST", "nobody approves their own request or a disabled approver's; the window is capped at 8 hours; approval is final and stamped by the database", \
        grant_approval_rules

    def grant_request_rules():
        for kw, needle in ((dict(reason="too short"), "violates check constraint"), (dict(perms="'*'"), "unknown permission"),
                           (dict(perms="'role.*'"), "unknown permission"), (dict(perms=""), "violates check constraint"),
                           (dict(perms="'membership.read', 'membership.read'"), "duplicate permission"),
                           (dict(tenant=str(uuid.uuid4())), "violates foreign key")):
            refused(f"INSERT INTO identity.privileged_grant (kind, requester, tenant_id, permissions, reason) VALUES "
                    f"('standard', '{OP}', '{kw.get('tenant', A)}', ARRAY[{kw.get('perms', chr(39) + 'membership.read' + chr(39))}]::text[], "
                    f"'{kw.get('reason', WHY)}')", needle, "mr_identity")
        dead = principal()
        idn(f"UPDATE identity.principal SET state = 'disabled' WHERE id = '{dead}'")
        refused(f"INSERT INTO identity.privileged_grant (kind, requester, tenant_id, permissions, reason) VALUES "
                f"('standard', '{dead}', '{A}', ARRAY['membership.read'], '{WHY}')", "requester is disabled", "mr_identity")
        gid = request(expires="now() + interval '5 hours'")
        assert idn(f"SELECT approver IS NULL AND starts_at IS NULL AND expires_at IS NULL FROM identity.privileged_grant WHERE id = '{gid}'") == ["t"], \
            "a standard request cannot carry its own approval or window"

    yield "TEST", "a request needs a real reason, known explicit permissions, a registered tenant and an active requester, and cannot pre-fill its approval", \
        grant_request_rules

    def grant_revoke_and_expire():
        fresh = principal()
        gid = request(who=fresh)
        approve(gid)
        assert op_decision("membership.read", who=fresh) == "ALLOW"
        idn(f"UPDATE identity.privileged_grant SET revoked_at = now() WHERE id = '{gid}'")
        assert op_decision("membership.read", who=fresh) == "INVALID_PRINCIPAL", "revocation is effective on the next statement"
        refused(f"UPDATE identity.privileged_grant SET revoked_at = NULL WHERE id = '{gid}'", "revoked is final", "mr_identity")
        refused(f"DELETE FROM identity.privileged_grant WHERE id = '{gid}'", "permission denied", "mr_identity")
        refused(f"DELETE FROM identity.privileged_grant WHERE id = '{gid}'", "rows are never deleted", "postgres")
        who = principal()
        g2 = request(kind="break_glass", who=who, expires="now() + interval '1 second'")
        assert op_decision("membership.read", who=who) == "ALLOW"
        time.sleep(1.4)
        assert op_decision("membership.read", who=who) == "INVALID_PRINCIPAL", "an expired grant stops working"

    yield "TEST", "a revoked grant stops on the next statement and cannot be restored; an expired grant stops by itself; grants are never deleted", \
        grant_revoke_and_expire

    def break_glass_rules():
        who = principal()
        ensure_role(who, "operator")
        refused(f"INSERT INTO identity.privileged_grant (kind, requester, tenant_id, permissions, reason, expires_at) VALUES "
                f"('break_glass', '{who}', '{A}', ARRAY['membership.read'], '{WHY}', now() + interval '61 minutes')", "violates check constraint", "mr_identity")
        refused(f"INSERT INTO identity.privileged_grant (kind, requester, tenant_id, permissions, reason) VALUES "
                f"('break_glass', '{who}', '{A}', ARRAY['membership.read'], '{WHY}')", "violates check constraint", "mr_identity")
        gid = request(kind="break_glass", who=who, expires="now() + interval '1 hour'")
        assert idn(f"SELECT review_due AND reviewed_at IS NULL AND approver IS NULL FROM identity.privileged_grant WHERE id = '{gid}'") == ["t"]
        assert op_decision("membership.read", who=who) == "ALLOW"
        refused(f"UPDATE identity.privileged_grant SET approver = '{APPROVER}', expires_at = now() + interval '1 hour' WHERE id = '{gid}'",
                "approval is final", "mr_identity")
        idn(f"UPDATE identity.privileged_grant SET reviewed_at = now() WHERE id = '{gid}'")
        refused(f"UPDATE identity.privileged_grant SET reviewed_at = NULL WHERE id = '{gid}'", "review is final", "mr_identity")
        std = request()
        refused(f"UPDATE identity.privileged_grant SET reviewed_at = now() WHERE id = '{std}'", "violates check constraint", "mr_identity")

    yield "TEST", "break-glass is active at once, capped at one hour, always owes a review, and has no approver", break_glass_rules

    def grant_is_not_membership_power():
        who = principal()
        gid = request(kind="break_glass", who=who, perms="'role.assign', 'membership.invite', 'membership.change_status'",
                      expires="now() + interval '30 minutes'")
        assert op_decision("role.assign", who=who) == "ALLOW"
        ok, _, err = as_a(who, f"INSERT INTO app.role_assignment (tenant_id, membership_id, role) VALUES ('{A}', '{m_mem}', 'tenant_admin')")
        assert not ok and "role exceeds granter" in err, err
        ok, _, err = as_a(who, f"UPDATE app.membership SET status = 'suspended' WHERE id = '{m_adm}'")
        assert not ok and "target exceeds actor" in err, err
        new = principal()
        ok, out, err = as_a(who, f"INSERT INTO app.membership (tenant_id, principal_id) VALUES ('{A}', '{new}') RETURNING status")
        assert ok and out == ["invited"], err
        assert run(with_token(tok(A, ADM), f"SELECT actor_principal = '{who}' FROM app.security_event ORDER BY id DESC LIMIT 1"), "mr_app") == ["t"], \
            "the operator's own identity is the recorded actor"
        ok, out, err = as_a(who, "SELECT count(*) FROM app.security_event")
        assert ok and out == ["0"], "security_event.read was not granted, so no events are visible"

    yield "TEST", "a grant cannot be used to take roles or lock out administrators, and what an operator does is recorded under the operator's own id", \
        grant_is_not_membership_power

    def grants_are_private():
        gid = request(who=OTHER_OP)
        approve(gid)
        sees(with_token(tok(A, OP), f"SELECT count(*) FROM identity.privileged_grant WHERE requester = '{OTHER_OP}'"), ["0"])
        sees(with_token(tok(A, OTHER_OP), f"SELECT count(*) FROM identity.privileged_grant WHERE id = '{gid}'"), ["1"])
        sees(with_token(tok(B, OTHER_OP), "SELECT count(*) FROM identity.privileged_grant"), ["0"])
        refused(with_token(tok(A, OTHER_OP), f"UPDATE identity.privileged_grant SET revoked_at = now() WHERE id = '{gid}'"), "permission denied")
        refused(with_token(tok(A, OTHER_OP), "SELECT reason FROM identity.privileged_grant"), "permission denied")
        refused("SELECT * FROM identity.privileged_grant", "permission denied", "mr_platform")

    yield "TEST", "the runtime role sees only the caller's own grants for the current tenant, cannot change them and cannot read the reason", \
        grants_are_private

    # ---- step-up authentication (migration 003) -----------------------------------------------------------------------------
    def stepup_flags():
        sees("SELECT code FROM identity.permission WHERE requires_mfa ORDER BY 1",
             ["ai.administer", "customer.administer", "customer.erase", "customer.merge", "customer.read_sensitive", "customer.verify",
              "knowledge.publish", "membership.change_status", "role.assign", "role.revoke"], "postgres")

    yield "TEST", "exactly the role-changing and status-changing permissions need a level-2 session", stepup_flags

    def stepup_decisions():
        assert decide(A, ADM, "role.assign") == "ALLOW"
        assert decide(A, ADM, "role.assign", mfa=False) == "REQUIRE_STEP_UP"
        assert decide(A, ADM, "membership.invite", mfa=False) == "ALLOW", "permissions without the flag do not need level 2"
        assert decide(A, MEM, "role.assign", mfa=False) == "DENY", "not holding the permission is a denial, not a step-up"
        assert decide(A, MEM, "role.assign") == "DENY"

    yield "TEST", "a held sensitive permission is allowed with level 2 and answers step-up without it; a missing one is a plain denial", \
        stepup_decisions

    def stepup_actions():
        who = principal()
        m = member(A, who, status="invited")
        ok, _, err = as_plain(ADM, f"UPDATE app.membership SET status = 'active' WHERE id = '{m}'")
        assert not ok and "step-up required: membership.change_status" in err, err
        ok, out, err = as_a(ADM, f"UPDATE app.membership SET status = 'active' WHERE id = '{m}' RETURNING status")
        assert ok and out == ["active"], err
        ins = f"INSERT INTO app.role_assignment (tenant_id, membership_id, role) VALUES ('{A}', '{m}', 'member')"
        ok, _, err = as_plain(ADM, ins)
        assert not ok and "step-up required: role.assign" in err, err
        assert as_a(ADM, ins)[0]
        rev = f"UPDATE app.role_assignment SET state = 'revoked' WHERE membership_id = '{m}'"
        ok, _, err = as_plain(ADM, rev)
        assert not ok and "step-up required: role.revoke" in err, err
        assert as_a(ADM, rev)[0]
        ok, out, err = as_plain(MGR, f"INSERT INTO app.membership (tenant_id, principal_id) VALUES ('{A}', '{principal()}') RETURNING status")
        assert ok and out == ["invited"], err

    yield "TEST", "role and status changes are refused with a step-up message on a level-1 token and succeed on a level-2 token", stepup_actions

    def stepup_unforgeable():
        good = tok(A, ADM, mfa=False)
        head, sig = good.split(".")
        claims = json.loads(base64.urlsafe_b64decode(head + "=" * (-len(head) % 4)))
        claims["mfa"] = True
        forged = base64.urlsafe_b64encode(json.dumps(claims).encode()).rstrip(b"=").decode() + "." + sig
        refused(with_token(forged, "SELECT app.decide('role.assign')"), "rejected")
        now = int(time.time())
        for bad in ("true", 1, False, "yes"):
            signed = craft({"tid": A, "sub": ADM, "mfa": bad, "kid": "k1", "iat": now, "exp": now + 30, "aud": "mr-db"})
            assert decide_token(signed, "role.assign") == "REQUIRE_STEP_UP", f"mfa={bad!r} must not count"

    def decide_token(token, permission):
        ok, out, err = q(with_token(token, f"SELECT app.decide('{permission}')"), "mr_app")
        assert ok, err
        return out[0]

    yield "TEST", "the level-2 claim cannot be added to a token, and only the boolean true counts even in a correctly signed token", stepup_unforgeable

    def stepup_operator():
        who = principal()
        request(kind="break_glass", who=who, perms="'membership.read'", expires="now() + interval '10 minutes'")
        assert decide(A, who, "membership.read") == "ALLOW"
        assert decide(A, who, "membership.read", mfa=False) == "REQUIRE_STEP_UP", "operator access always needs level 2"

    yield "TEST", "using a privileged grant needs a level-2 session even for a permission that is not flagged", stepup_operator

    # ---- platform roles (migration 003) -------------------------------------------------------------------------------------
    def platform_roles():
        svc, dead, h = principal("service"), principal(), principal()
        idn(f"UPDATE identity.principal SET state = 'disabled' WHERE id = '{dead}'")
        for who in (svc, dead):
            refused(f"INSERT INTO identity.platform_role (principal_id, role) VALUES ('{who}', 'operator')", "only an active human", "mr_identity")
        refused(f"INSERT INTO identity.platform_role (principal_id, role) VALUES ('{h}', 'root')", "violates check constraint", "mr_identity")
        ensure_role(h, "operator")
        refused(f"INSERT INTO identity.platform_role (principal_id, role) VALUES ('{h}', 'operator')", "duplicate key", "mr_identity")
        refused(f"DELETE FROM identity.platform_role WHERE principal_id = '{h}'", "permission denied", "mr_identity")
        refused(f"DELETE FROM identity.platform_role WHERE principal_id = '{h}'", "rows are never deleted", "postgres")
        refused(f"UPDATE identity.platform_role SET role = 'grant_approver' WHERE principal_id = '{h}'", "permission denied", "mr_identity")
        stranger = principal()
        refused(f"INSERT INTO identity.privileged_grant (kind, requester, tenant_id, permissions, reason) VALUES "
                f"('standard', '{stranger}', '{A}', ARRAY['membership.read'], '{WHY}')", "requester is not an operator", "mr_identity")
        gid = request()
        refused(f"UPDATE identity.privileged_grant SET approver = '{stranger}', expires_at = now() + interval '1 hour' WHERE id = '{gid}'",
                "does not hold the grant_approver role", "mr_identity")
        sees(with_token(tok(A, h), "SELECT count(*) FROM identity.platform_role"), ["1"])
        sees(with_token(tok(A, stranger), "SELECT count(*) FROM identity.platform_role"), ["0"])
        refused("SELECT * FROM identity.platform_role", "permission denied", "mr_platform")

    yield "TEST", "only active humans hold platform roles; operators and approvers are required for requesting and approving; roles are never deleted", \
        platform_roles

    def operator_role_revoked():
        who = principal()
        request(kind="break_glass", who=who, perms="'membership.read'", expires="now() + interval '30 minutes'")
        assert decide(A, who, "membership.read") == "ALLOW"
        idn(f"UPDATE identity.platform_role SET revoked_at = now() WHERE principal_id = '{who}' AND role = 'operator' AND revoked_at IS NULL")
        assert decide(A, who, "membership.read") == "INVALID_PRINCIPAL", "revoking the operator role must cut an approved grant at once"
        refused(f"UPDATE identity.platform_role SET revoked_at = now() WHERE principal_id = '{who}' AND role = 'operator'", "revoked is final", "mr_identity")
        refused(f"INSERT INTO identity.privileged_grant (kind, requester, tenant_id, permissions, reason, expires_at) VALUES "
                f"('break_glass', '{who}', '{A}', ARRAY['membership.read'], '{WHY}', now() + interval '10 minutes')", "requester is not an operator", "mr_identity")

    yield "TEST", "revoking the operator role stops an already approved grant on the next statement", operator_role_revoked

    def revoke_ceiling():
        # A role that may revoke but holds little else, so the ceiling (not the permission check) is what must stop it.
        admin("INSERT INTO identity.role (name) VALUES ('revoker_only') ON CONFLICT DO NOTHING")
        admin("INSERT INTO identity.role_permission (role, permission) VALUES ('revoker_only', 'role.revoke') ON CONFLICT DO NOTHING")
        weak = principal()
        member(A, weak, role="revoker_only")
        victim = principal()
        mv = member(A, victim, role="membership_manager")
        ok, _, err = as_a(weak, f"UPDATE app.role_assignment SET state = 'revoked' WHERE membership_id = '{mv}'")
        assert not ok and "role exceeds revoker" in err, err
        ok, _, err = as_a(ADM, f"UPDATE app.role_assignment SET state = 'revoked' WHERE membership_id = '{mv}'")
        assert ok, f"an administrator holds every permission and may revoke: {err}"

    yield "TEST", "nobody can revoke a role that carries a permission they lack", revoke_ceiling

    # ---- delegations (migration 003) ----------------------------------------------------------------------------------------
    INIT = principal()
    m_init = member(A, INIT, role="membership_manager")
    AG = principal("service")
    m_ag = member(A, AG)

    def delegation_sql(init_m, agent_m, perms, expires="now() + interval '30 minutes'", tenant=A):
        return (f"INSERT INTO app.delegation (tenant_id, initiator_membership, agent_membership, permissions, expires_at) "
                f"VALUES ('{tenant}', '{init_m}', '{agent_m}', ARRAY[{perms}], {expires}) RETURNING id")

    def delegation_basics():
        ok, out, err = as_a(INIT, delegation_sql(m_init, m_ag, "'membership.invite', 'membership.read'"))
        assert ok, err
        assert decide(A, AG, "membership.invite", mfa=False) == "ALLOW"
        assert decide(A, AG, "membership.read", mfa=False) == "ALLOW"
        assert decide(A, AG, "security_event.read", mfa=False) == "DENY", "outside the delegated scope"
        assert decide(A, AG, "role.assign") == "DENY", "a sensitive permission is never delegable, whatever the token claims"
        assert decide(A, AG, "membership.change_status") == "DENY"
        new = principal()
        ok, out, err = as_plain(AG, f"INSERT INTO app.membership (tenant_id, principal_id) VALUES ('{A}', '{new}') RETURNING id")
        assert ok, err
        sees(with_token(tok(A, ADM), f"SELECT actor_principal || '|' || on_behalf_of::text FROM app.security_event "
                                      f"WHERE event_type = 'membership.invited' AND subject_membership = '{out[0]}'"), [f"{AG}|{{{INIT}}}"])
        sees(with_token(tok(A, ADM), "SELECT count(*) FROM app.security_event WHERE event_type = 'delegation.created'"), ["1"])
        ok, out, err = as_a(ADM, "SELECT on_behalf_of IS NULL FROM app.security_event WHERE event_type = 'membership.invited' AND actor_principal = "
                                 f"'{ADM}' LIMIT 1")
        assert ok and out in ([], ["t"]), "a direct action names nobody as principal"

    yield "TEST", "a delegated agent acts inside its scope only, without level 2, and the event names both the agent and who it acted for", \
        delegation_basics

    def delegation_creation_limits():
        svc2 = principal("service")
        m_svc_susp = member(A, svc2, status="suspended")
        for who, init_m, agent_m, perms, needle in (
            (MEM, m_mem, m_ag, "'membership.invite'", "delegation exceeds the initiator"),
            (ADM, m_adm, m_ag, "'role.assign'", "permission cannot be delegated"),
            (ADM, m_adm, m_ag, "'role.*'", "permission cannot be delegated"),
            (INIT, m_init, m_mem, "'membership.read'", "agent must be an active service member"),
            (INIT, m_init, m_svc_susp, "'membership.read'", "agent must be an active service member"),
            (INIT, m_adm, m_ag, "'membership.read'", "a delegation must come from the caller"),
            (INIT, m_init, m_ag, "'membership.read', 'membership.read'", "duplicate permission"),
        ):
            ok, _, err = as_a(who, delegation_sql(init_m, agent_m, perms))
            assert not ok and needle in err, f"{needle}: {err}"
        ok, _, err = as_a(INIT, delegation_sql(m_init, m_ag, "'membership.read'", expires="now() + interval '2 hours'"))
        assert not ok and "violates check constraint" in err, err
        ok, _, err = q(with_token(mint(A), delegation_sql(m_init, m_ag, "'membership.read'")), "mr_app")
        assert not ok and "a delegation must come from the caller" in err, err
        ok, _, err = as_a(INIT, delegation_sql(m_init, m_init, "'membership.read'"))
        assert not ok, "self delegation"
        ok, _, err = as_a(INIT, delegation_sql(m_init, m_ag, "'membership.read'", tenant=B))
        assert not ok and "row-level security" in err or "wrong tenant" in err, err
        AG2 = principal("service")
        m_ag2 = member(A, AG2)
        ok, _, err = as_plain(AG, delegation_sql(m_ag, m_ag2, "'membership.read'"))
        assert not ok and "delegation exceeds the initiator" in err, f"an agent must not delegate onward: {err}"
        refused("SELECT * FROM app.delegation", "permission denied", "mr_identity")

    yield "TEST", "a delegation must come from the caller, to an active service member, for delegable permissions the caller holds, for at most an hour", \
        delegation_creation_limits

    def delegation_dynamics():
        init2 = principal()
        m_i2 = member(A, init2, role="membership_manager")
        ag2 = principal("service")
        m_a2 = member(A, ag2)
        ok, out, err = as_a(init2, delegation_sql(m_i2, m_a2, "'membership.invite'"))
        assert ok, err
        did = out[0]
        can = lambda: decide(A, ag2, "membership.invite", mfa=False)
        assert can() == "ALLOW"
        admin(f"UPDATE app.role_assignment SET state = 'revoked' WHERE membership_id = '{m_i2}'")
        assert can() == "DENY", "the initiator lost the permission, so the agent has lost it"
        admin(f"INSERT INTO app.role_assignment (tenant_id, membership_id, role, granted_by) VALUES ('{A}', '{m_i2}', 'membership_manager', '{m_i2}')")
        assert can() == "ALLOW"
        admin(f"UPDATE app.membership SET status = 'suspended' WHERE id = '{m_i2}'")
        assert can() == "DENY", "a suspended initiator cannot back an agent"
        admin(f"UPDATE app.membership SET status = 'active' WHERE id = '{m_i2}'")
        # disabling is final, so it gets its own initiator and agent
        init3, ag3 = principal(), principal("service")
        m_i3, m_a3 = member(A, init3, role="membership_manager"), member(A, ag3)
        ok, _, err = as_a(init3, delegation_sql(m_i3, m_a3, "'membership.invite'"))
        assert ok, err
        assert decide(A, ag3, "membership.invite", mfa=False) == "ALLOW"
        idn(f"UPDATE identity.principal SET state = 'disabled' WHERE id = '{init3}'")
        assert decide(A, ag3, "membership.invite", mfa=False) == "DENY", "a disabled initiator cannot back an agent"
        admin(f"UPDATE app.membership SET status = 'suspended' WHERE id = '{m_a2}'")
        assert can() == "INVALID_PRINCIPAL", "a suspended agent has no access"
        admin(f"UPDATE app.membership SET status = 'active' WHERE id = '{m_a2}'")
        assert can() == "ALLOW"
        assert decide(B, ag2, "membership.invite", mfa=False) == "INVALID_PRINCIPAL", "a delegation grants nothing in another tenant"
        sees(with_token(tok(B, OUT), "SELECT count(*) FROM app.delegation"), ["0"])
        ok, _, err = as_a(MEM, f"UPDATE app.delegation SET revoked_at = now() WHERE id = '{did}'")
        assert not ok and "authorization denied: role.revoke" in err, err
        ok, _, err = as_plain(ADM, f"UPDATE app.delegation SET revoked_at = now() WHERE id = '{did}'")
        assert not ok and "step-up required: role.revoke" in err, err
        ok, _, err = as_plain(init2, f"UPDATE app.delegation SET revoked_at = now() WHERE id = '{did}'")
        assert ok, f"the initiator revokes their own delegation without any permission: {err}"
        assert can() == "DENY"
        refused(f"UPDATE app.delegation SET revoked_at = NULL WHERE id = '{did}'", "revoked is final", "postgres")
        ok, _, err = as_a(init2, f"UPDATE app.delegation SET permissions = ARRAY['membership.read'] WHERE id = '{did}'")
        assert not ok and "permission denied" in err, err
        refused(f"UPDATE app.delegation SET permissions = ARRAY['membership.read'] WHERE id = '{did}'", "immutable column", "postgres")
        ok, _, err = as_a(init2, f"DELETE FROM app.delegation WHERE id = '{did}'")
        assert not ok and "permission denied" in err, err
        refused(f"DELETE FROM app.delegation WHERE id = '{did}'", "rows are never deleted", "postgres")
        ok, out, err = as_a(init2, delegation_sql(m_i2, m_a2, "'membership.read'", expires="now() + interval '1 second'"))
        assert ok, err
        assert decide(A, ag2, "membership.read", mfa=False) == "ALLOW"
        time.sleep(1.4)
        assert decide(A, ag2, "membership.read", mfa=False) == "DENY", "an expired delegation stops by itself"
        ok, out, err = as_a(ADM, f"SELECT count(*) FROM app.security_event WHERE event_type = 'delegation.revoked'")
        assert ok and int(out[0]) >= 1

    yield "TEST", "an agent's access ends the moment its initiator loses the permission, is suspended or disabled, or the delegation is revoked or expires", \
        delegation_dynamics

    # ---- denied attempts are recorded by the caller (migration 003) -------------------------------------------------------------
    def denial_audit():
        who = principal()
        member(A, who, role="member")
        count = lambda tenant=A, admin_who=ADM: int(run(with_token(tok(tenant, admin_who), "SELECT count(*) FROM app.security_event WHERE event_type = 'access.denied'"), "mr_app")[0])
        before = count()
        assert as_a(who, "SELECT identity_audit.record_denial('role.assign', 'DENY')")[0]
        assert count() == before + 1
        assert as_a(who, "SELECT identity_audit.record_denial('role.assign', 'DENY')")[0]
        assert count() == before + 1, "an identical denial within a minute is recorded once"
        assert as_a(who, "SELECT identity_audit.record_denial('role.assign', 'REQUIRE_STEP_UP')")[0]
        assert count() == before + 2
        for perm, outcome in (("nope", "DENY"), ("role.assign", "ALLOW"), ("ROLE.ASSIGN", "DENY"), ("role.assign'; --", "DENY"), ("role.assign", "ok")):
            assert as_a(who, f"SELECT identity_audit.record_denial($${perm}$$, $${outcome}$$)")[0]
        assert count() == before + 2, "invalid input must record nothing"
        assert q(with_token(mint(A), "SELECT identity_audit.record_denial('role.assign', 'DENY')"), "mr_app")[0]
        assert count() == before + 2, "a token with no principal records nothing"
        sees(with_token(tok(A, ADM), f"SELECT actor_principal || '|' || detail || '|' || (subject_membership IS NULL)::text FROM app.security_event "
                                      f"WHERE event_type = 'access.denied' AND actor_principal = '{who}' ORDER BY id"),
             [f"{who}|role.assign:DENY|true", f"{who}|role.assign:REQUIRE_STEP_UP|true"])
        sees(with_token(tok(A, who), "SELECT count(*) FROM app.security_event"), ["0"])
        sees(with_token(tok(B, OUT), "SELECT count(*) FROM app.security_event WHERE event_type = 'access.denied'"), ["0"])
        refused("SELECT identity_audit.record_denial('role.assign', 'DENY')", "permission denied", "mr_identity")

    yield "TEST", "a caller can record its own denial once a minute per kind; invalid input, a bare token and other tenants record or reveal nothing", denial_audit

    # ---- changes outside the runtime role leave a trace (migration 003) --------------------------------------------------------
    def admin_change_log():
        n = lambda: int(admin("SELECT count(*) FROM identity.admin_change")[0])
        before = n()
        who = principal()
        m = member(A, who, role="member")
        assert n() == before + 2
        sees(f"SELECT db_user || '|' || table_name || '|' || operation || '|' || detail FROM identity.admin_change WHERE row_id = '{m}'",
             ["postgres|app.membership|INSERT|active"], "postgres")
        mid = n()
        assert as_a(MGR, f"INSERT INTO app.membership (tenant_id, principal_id) VALUES ('{A}', '{principal()}')")[0]
        assert n() == mid, "runtime-role changes are recorded as security events, not here"
        for sql, needle in (("UPDATE identity.admin_change SET detail = 'x'", "append only"), ("DELETE FROM identity.admin_change", "append only"),
                            ("TRUNCATE identity.admin_change", "append only")):
            refused(sql, needle, "postgres")
        for role in ("mr_app", "mr_identity", "mr_platform"):
            refused("SELECT * FROM identity.admin_change", "permission denied", role)

    yield "TEST", "changes made by the owner or a superuser are logged with the database user; runtime changes are not; the log is append only", \
        admin_change_log

    # ---- transaction isolation (migration 003) -------------------------------------------------------------------------------------
    def isolation_run(level):
        who = principal()
        m = member(A, who, role="membership_manager")
        token = tok(A, who)
        box = {}

        def reader():
            box["r"] = q(f"BEGIN ISOLATION LEVEL {level}; SET LOCAL app.tenant_token = '{token}'; SELECT app.decide('membership.invite'); "
                         f"SELECT pg_sleep(2); SELECT app.decide('membership.invite'); COMMIT;", "mr_app")

        th = threading.Thread(target=reader)
        th.start()
        time.sleep(0.8)
        admin(f"UPDATE app.role_assignment SET state = 'revoked' WHERE membership_id = '{m}'")
        th.join()
        ok, out, err = box["r"]
        assert ok, err
        return out

    def read_committed_revocation():
        assert isolation_run("READ COMMITTED") == ["ALLOW", "DENY"], "at the default level a revocation applies to the next statement"

    yield "TEST", "at READ COMMITTED a revoked role stops working within the same transaction, at its next statement", read_committed_revocation

    def repeatable_read_staleness():
        assert isolation_run("REPEATABLE READ") == ["ALLOW", "ALLOW"]

    yield "HAZARD", "at REPEATABLE READ a revoked role keeps working until the transaction ends (the snapshot is fixed); runtime code must stay at READ COMMITTED", \
        repeatable_read_staleness

    def isolation_cannot_be_raised_after_tenant_set():
        who = principal()
        member(A, who, role="member")
        ok, _, err = q(f"BEGIN; SELECT set_config('app.tenant_token', '{tok(A, who)}', true); SET TRANSACTION ISOLATION LEVEL REPEATABLE READ; COMMIT;", "mr_app")
        assert not ok and "must be called before any query" in err, err

    yield "TEST", "a transaction that has already set its tenant token (as withTenant does) cannot then raise its isolation level", \
        isolation_cannot_be_raised_after_tenant_set

    # ---- privileges and catalogue on the full migrated schema ---------------------------------------------------------
    # Two checks have exactly-named, individually asserted exceptions; every other catalogue check must be empty.
    EXCEPTIONS = {
        "every foreign key includes tenant_id": ["ai_attempt_model_fkey", "customer_fact_attribute_fkey", "membership_principal_fk",
                                                  "role_assignment_role_fkey"],
        "every policy is exactly the tenant predicate, except the dispatcher on the outbox":
            [  # Phase 8: keys, routing, retention and erasure, exercised in run_event_tests.py
             "ai_proposal.operator_erases", "ai_proposal.retention_erases", "ai_task.queue_discovery",  # run_ai_tests.py
             "action.queue_discovery", "delivery_endpoint.operator_manages",  # run_action_tests.py
             "content_erasure.operator_erasure",
             "content_erasure.retention_log",
             "content_hold.operator_hold",
             "content_hold.retention_holds",
             "customer_entity.retention_erased_customers",
             "customer_erasure.monitoring",
             "customer_merge.monitoring",
             "customer_retention.retention_tenants",
             "duplicate_candidate.monitoring",
             "event_delivery.operator_redrive",
             "event_delivery.relay_keys",
             "event_replay.operator_log",
             "identity_decision.monitoring",
             "inbound_connection.ingress_route",
             "inbound_connection.operator_manage",
             "inbound_connection.retention_connections",
             "inbound_receipt.operator_content",
             "inbound_receipt.retention_receipts",
             "interaction_customer.retention_links",
             "interaction_sender.operator_erases",
             "interaction_sender.retention_erases",
             "interpretation.operator_erases",  # run_interpretation_tests.py
             "interpretation.retention_erases",
             # Phase 11: reading needs a knowledge permission, exercised in run_knowledge_tests.py
             "knowledge_document.readable",
             "knowledge_document.system_reads",
             "knowledge_passage.readable",
             "knowledge_retrieval.readable",
             "knowledge_source.readable",
             "knowledge_source.system_reads",
             "knowledge_version.readable",
             "knowledge_version.system_reads",
             "membership.administrator_guard",
             "role_assignment.administrator_guard",
             "security_event.readable",
            ],
    }
    for name in CATALOGUE_CHECKS:
        yield "TEST", "migrated schema keeps: " + name, \
            lambda name=name: sees(f"SELECT * FROM ({CATALOGUE[name]}) found ORDER BY 1", EXCEPTIONS.get(name, []), "postgres")

    yield "TEST", "the two foreign keys without tenant_id point at global catalogues in the identity schema, not at tenant data", lambda: sees(
        "SELECT k.conname || '>' || k.confrelid::regclass FROM pg_constraint k WHERE k.conname IN "
        "('membership_principal_fk', 'role_assignment_role_fkey') ORDER BY 1",
        ["membership_principal_fk>identity.principal", "role_assignment_role_fkey>identity.role"], "postgres")

    yield "TEST", "the event read gate only narrows the tenant predicate; the guard policies are read-only and for mr_guard alone", lambda: sees(
        "SELECT qual FROM pg_policies WHERE schemaname = 'app' AND tablename = 'security_event' AND policyname = 'readable'",
        ["((tenant_id = app.current_tenant()) AND (app.decide('security_event.read'::text) = 'ALLOW'::text))"], "postgres")

    yield "TEST", "migrated schema: security definer functions are exactly the six allow-listed ones", lambda: sees(
        "SELECT n.nspname || '.' || p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace "
        "WHERE p.prosecdef AND n.nspname NOT IN ('pg_catalog', 'information_schema') ORDER BY 1",
        ["app_verify.verify_active_tenant", "app_verify.verify_tenant", "identity_audit.record", "identity_audit.record_denial",
         "identity_guard.keep_administrator", "knowledge_guard.has_citable"], "postgres")

    yield "TEST", "migrated schema: no security definer function in the app or identity schemas", lambda: sees(
        "SELECT n.nspname || '.' || p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace "
        "WHERE p.prosecdef AND n.nspname IN ('app', 'identity')", [], "postgres")

    yield "TEST", "migrated schema: no login or runtime role has a privilege attribute or role membership", lambda: sees(
        "SELECT rolname FROM pg_roles r WHERE rolname IN ('mr_app', 'mr_dispatcher', 'mr_platform', 'mr_identity', "
        "'mr_verifier', 'mr_auditor', 'mr_owner') AND (rolsuper OR rolcreaterole OR rolcreatedb OR rolbypassrls OR rolreplication "
        "OR EXISTS (SELECT 1 FROM pg_auth_members m WHERE m.member = r.oid)) "
        "UNION ALL SELECT 'owns:' || c.relname FROM pg_class c JOIN pg_roles o ON o.oid = c.relowner "
        "WHERE o.rolname IN ('mr_app', 'mr_dispatcher', 'mr_platform', 'mr_identity')", [], "postgres")

    def identity_role_isolated():
        refused("SELECT * FROM app.customer", "permission denied", "mr_identity")
        refused("SELECT * FROM app.membership", "permission denied", "mr_identity")
        refused("SELECT * FROM platform.tenant", "permission denied", "mr_identity")
        refused("SELECT * FROM app_private.tenant_keys", "permission denied", "mr_identity")

    yield "TEST", "the identity role cannot read tenant data, memberships, the registry or signing keys", identity_role_isolated

    def platform_cannot_identity():
        refused("SELECT * FROM app.role_assignment", "permission denied", "mr_platform")
        refused("SELECT * FROM app.security_event", "permission denied", "mr_platform")

    yield "TEST", "the platform role cannot read role assignments or security events", platform_cannot_identity


def main():
    results = []
    with Cluster() as db:
        ok, _, err = db.session("CREATE DATABASE mr", "postgres", "postgres")
        assert ok, err
        for sql in ((HERE / "reference_schema.sql").read_text(encoding="utf-8"),
                    MIGRATION_001.read_text(encoding="utf-8"), MIGRATION_002.read_text(encoding="utf-8"),
                    MIGRATION_ID.read_text(encoding="utf-8"), MIGRATION_ID2.read_text(encoding="utf-8"),
                    MIGRATION_ID3.read_text(encoding="utf-8"),
                    *(pathlib.Path(p).read_text(encoding="utf-8") for p in LATER)):
            ok, _, err = db.session(sql, "postgres")
            assert ok, err
        for kind, name, check in tests(db):
            try:
                check()
                results.append((kind, name, True, ""))
            except AssertionError as failure:
                line = traceback.extract_tb(failure.__traceback__)[-1].lineno if failure.__traceback__ else 0
                results.append((kind, name, False, f"{str(failure).strip()} (line {line})"))
    for kind, name, passed, why in results:
        print(f"{'PASS' if passed else 'FAIL'} {kind:6} {name}" + ("" if passed else f": {why}"))
    failed = sum(not r[2] for r in results)
    hazards = sum(r[0] == "HAZARD" for r in results)
    print(f"{len(results)} cases ({len(results) - hazards} tests, {hazards} hazards); {failed} failed")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
