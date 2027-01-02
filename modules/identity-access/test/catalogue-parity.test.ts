import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PERMISSIONS, ROLES } from "../api/index.ts";

const read = (path: string) => readFileSync(new URL(`../../../libs/${path}`, import.meta.url), "utf8");
const sql = read("identity/sql/001_identity_foundation.sql");
const added = read("customer/sql/001_customer_identity.sql") // permissions and roles added after the foundation
  + read("ai-runtime/sql/001_ai_runtime.sql") + read("knowledge/sql/001_knowledge.sql") + read("policy/sql/001_policy.sql")
  + read("policy/sql/003_decision_policy.sql")
  + read("evaluation/sql/001_evaluation.sql") + read("evaluation/sql/002_review_monitoring_retention.sql")
  + read("authorization/sql/001_authorization_control.sql") + read("workflow/sql/002_durable_orchestration.sql")
  + read("ledger/sql/001_evidence_ledger.sql") + read("support/sql/001_support.sql") + read("workspace/sql/001_workspace.sql")
  + read("integration/sql/001_integration.sql") + read("configuration/sql/001_configuration.sql")
  + read("analytics/sql/001_analytics.sql")
  + read("governance/sql/001_governance.sql") + read("commercial/sql/001_commercial.sql") // later commercial migrations add no permissions
  + read("developer/sql/001_developer.sql") + read("voice/sql/001_voice.sql")
  + read("voice/sql/002_provisioning.sql");

test("the TypeScript permission list equals the permissions seeded in the migration", () => {
  const block = /INSERT INTO identity\.permission \(code, description\) VALUES([\s\S]*?);/.exec(sql)?.[1] ?? "";
  const seeded = [...block.matchAll(/^\s*\('([a-z_.]+)',/gm)].map((m) => m[1]).sort();
  const later = [...added.matchAll(/INSERT INTO identity\.permission \(code, description, requires_mfa\) VALUES([\s\S]*?);\r?\n/g)].map((m) => m[1]).join("\n");
  seeded.push(...[...later.matchAll(/^\s*\('([a-z_.]+)',/gm)].map((m) => m[1]));
  assert.deepEqual(seeded.sort(), [...PERMISSIONS].sort());
});
test("the TypeScript roles equal the roles and role-permission rows seeded in the migration", () => {
  const roles = [...(/INSERT INTO identity\.role \(name\) VALUES([\s\S]*?);/.exec(sql)?.[1] ?? "").matchAll(/\('([a-z_]+)'\)/g)].map((m) => m[1]).sort();
  for (const insert of added.matchAll(/INSERT INTO identity\.role \(name\) VALUES([\s\S]*?);/g)) {
    roles.push(...[...insert[1]!.matchAll(/\('([a-z_]+)'\)/g)].map((m) => m[1] as string));
  }
  assert.deepEqual(roles.sort(), Object.keys(ROLES).sort());
  const granted: Record<string, Set<string>> = {};
  for (const m of (sql + added).matchAll(/\('([a-z_]+)', '([a-z_.]+)'\)/g)) (granted[m[1] as string] ??= new Set()).add(m[2] as string);
  granted["tenant_admin"] = new Set(PERMISSIONS); // seeded with INSERT ... SELECT: every permission
  assert.match(sql, /SELECT 'tenant_admin', code FROM identity\.permission/);
  for (const [role, perms] of Object.entries(ROLES)) assert.deepEqual([...(granted[role] ?? [])].sort(), [...perms].sort(), role);
});
test("no permission or role name is a wildcard", () => {
  for (const n of [...PERMISSIONS, ...Object.keys(ROLES)]) assert.ok(!n.includes("*"));
});

const sql2 = readFileSync(new URL("../../../libs/identity/sql/002_sessions_and_privileged_grants.sql", import.meta.url), "utf8");

test("the TypeScript limits for grants and sessions equal the limits the migration enforces", async () => {
  const { privileged, session } = await import("../api/index.ts");
  assert.match(sql2, /WHEN 'standard' THEN interval '8 hours' ELSE interval '1 hour'/);
  assert.equal(privileged.MAX_SECONDS.standard, 8 * 3600);
  assert.equal(privileged.MAX_SECONDS.break_glass, 3600);
  assert.match(sql2, new RegExp(`length\\(btrim\\(reason\\)\\) >= ${privileged.MIN_REASON_LENGTH}\\)`));
  assert.match(sql2, /idle_seconds\s+integer\s+NOT NULL CHECK \(idle_seconds BETWEEN 1 AND 1800\)/);
  assert.equal(session.MAX_IDLE_SECONDS, 1800);
  assert.match(sql2, /absolute_expires_at <= issued_at \+ interval '12 hours'/);
  assert.equal(session.MAX_ABSOLUTE_SECONDS, 12 * 3600);
});
