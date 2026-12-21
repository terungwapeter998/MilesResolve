import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PERMISSIONS, ROLES } from "../api/index.ts";

const sql = readFileSync(new URL("../../../libs/identity/sql/001_identity_foundation.sql", import.meta.url), "utf8");

test("the TypeScript permission list equals the permissions seeded in the migration", () => {
  const block = /INSERT INTO identity\.permission \(code, description\) VALUES([\s\S]*?);/.exec(sql)?.[1] ?? "";
  const seeded = [...block.matchAll(/^\s*\('([a-z_.]+)',/gm)].map((m) => m[1]).sort();
  assert.deepEqual(seeded, [...PERMISSIONS].sort());
});
test("the TypeScript roles equal the roles and role-permission rows seeded in the migration", () => {
  const roles = [...(/INSERT INTO identity\.role \(name\) VALUES([\s\S]*?);/.exec(sql)?.[1] ?? "").matchAll(/\('([a-z_]+)'\)/g)].map((m) => m[1]).sort();
  assert.deepEqual(roles, Object.keys(ROLES).sort());
  const granted: Record<string, Set<string>> = {};
  for (const m of sql.matchAll(/\('([a-z_]+)', '([a-z_.]+)'\)/g)) (granted[m[1] as string] ??= new Set()).add(m[2] as string);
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
