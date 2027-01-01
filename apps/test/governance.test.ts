import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { checkBackup, checkHost, secretIn, checkBody, CLASSES, classOf, REGISTERS, registerOf, REQUEST_STEPS, CHECKABLE } from "../../modules/governance/api/index.ts";

const owned = Object.keys(JSON.parse(readFileSync(new URL("../../architecture/data-ownership.json", import.meta.url), "utf8")))
  .filter((k) => /^[a-z_]+\.[a-z_0-9]+$/.test(k));

test("every table of the platform is classified, once", () => {
  const all = Object.values(CLASSES).flat() as string[];
  assert.equal(new Set(all).size, all.length, "a table has two classes");
  assert.deepEqual(owned.filter((t) => !all.includes(t)), [], "unclassified tables");
  assert.deepEqual(all.filter((t) => !owned.includes(t)), [], "classified tables that do not exist");
});

test("an unclassified table is treated as the most restricted", () => {
  assert.equal(classOf("app.something_new"), "personal_content");
});

test("a register entry says everything it must, and nothing else is kept", () => {
  assert.throws(() => checkBody("purpose", { description: "x", owner: "y" }), /dataCategories/);
  assert.deepEqual(checkBody("purpose", { description: " support ", dataCategories: "name, messages", owner: "ops", extra: "no" }),
    { description: "support", dataCategories: ["name", "messages"], owner: "ops" });
  assert.throws(() => checkBody("retention_policy", { dataCategory: "m", trigger: "closed", days: 0, action: "delete", enforcedBy: "x", basis: "y" }), /days/);
  assert.throws(() => registerOf("__proto__"), /unknown register/);
  for (const fields of Object.values(REGISTERS)) assert.ok(Object.keys(fields).length > 0);
});

test("text that looks like a credential is recognised, and ordinary text is not", () => {
  assert.ok(secretIn("password: hunter2hunter2"));
  assert.ok(secretIn({ note: ["postgres://app:s3cretpass@db/x"] }));
  assert.ok(!secretIn("Rotate the password every quarter; see the token policy."));
});

test("host checks name what failed and never repeat a value", () => {
  const checks = checkHost({ platform: "linux", file: () => undefined,
    env: { MR_API_KEY: "abc123value", MR_TOKEN_KEY_FILE: "/nowhere", PGHOST: "db.internal", MR_TOKEN_KID: "k1" } });
  const failed = checks.filter((c) => c.outcome === "failed").map((c) => c.check).sort();
  assert.deepEqual(failed, ["database_transport", "secret_file:MR_TOKEN_KEY_FILE", "secret_in_environment:MR_API_KEY"]);
  assert.ok(!JSON.stringify(checks).includes("abc123value"));
});

test("a plain dump is not mistaken for an encrypted backup", () => {
  assert.equal(checkBackup(Buffer.from("PGDMP\x01\x0e")).outcome, "failed");
  assert.equal(checkBackup(Buffer.from("age-encryption.org/v1\n")).outcome, "passed");
  assert.equal(checkBackup(Buffer.from("something else")).outcome, "not_checked");
});

test("an erasure covers every system, and only some steps can be checked here", () => {
  for (const system of ["customer_record", "messages", "ai_derived", "cases", "evidence_ledger", "suppliers", "backups"]) {
    assert.ok(REQUEST_STEPS.erasure!.includes(system), system);
  }
  assert.ok(!(CHECKABLE as readonly string[]).includes("backups"));
});
