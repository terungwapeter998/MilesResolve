import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { validateData } from "../src/contracts.ts";

const good = { receiptId: "0b6f3c1e-1111-4222-8333-944455556666", connectionId: "0b6f3c1e-1111-4222-8333-944455556667",
  channel: "webhook", bodySha256: "a".repeat(64) };
const check = (data: unknown) => validateData("interaction.received", 1, data);

test("a conforming payload has no errors", () => assert.deepEqual(check(good), []));
test("missing, extra, wrongly typed and malformed fields are each refused", () => {
  const { receiptId: _r, ...missing } = good;
  assert.ok(check(missing).length > 0);
  assert.ok(check({ ...good, email: "a@b.example" }).length > 0, "content must not ride along in an event");
  assert.ok(check({ ...good, receiptId: 7 }).length > 0);
  assert.ok(check({ ...good, bodySha256: "xyz" }).length > 0);
  assert.ok(check({ ...good, channel: "carrier-pigeon" }).length > 0);
  assert.ok(check(null).length > 0);
  assert.ok(check([good]).length > 0);
});
test("an unknown type or version is an error, never accepted by default", () => {
  assert.ok(validateData("interaction.received", 3, good).length > 0); // 2 is published; 3 is not
  assert.ok(validateData("nope.happened", 1, good).length > 0);
  assert.ok(validateData("../../package", 1, good).length > 0);
});
test("published contracts are frozen: change means a new version file and a new lock entry", () => {
  const dir = new URL("../contracts/", import.meta.url);
  const lock = JSON.parse(readFileSync(new URL("lock.json", dir), "utf8"));
  const found = Object.fromEntries(readdirSync(dir).filter((f) => f.endsWith(".schema.json")).sort()
    .map((f) => [f, createHash("sha256").update(readFileSync(new URL(f, dir), "utf8").replace(/\r\n/g, "\n")).digest("hex")]));
  assert.deepEqual(found, lock);
});
