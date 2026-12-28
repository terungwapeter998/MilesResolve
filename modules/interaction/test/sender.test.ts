import { test } from "node:test";
import assert from "node:assert/strict";
import { senderOf } from "../domain/sender.ts";

const mail = (s: string) => senderOf("email", Buffer.from(s));
const hook = (v: unknown) => senderOf("webhook", Buffer.from(JSON.stringify(v)));

test("mail gives the From address and name, never as verified", () => {
  assert.deepEqual(mail('Subject: hi\r\nFrom: "Ada L" <ada@x.test>\r\n\r\nFrom: fake@y.test'), { email: "ada@x.test", name: "Ada L", verified: false });
  assert.deepEqual(mail("From: ada@x.test\n\nbody"), { email: "ada@x.test", verified: false });
  assert.equal(mail("From: a@x.test, b@x.test\n\nx"), undefined, "two senders are no sender");
});
test("a webhook names its sender in one documented place", () => {
  assert.deepEqual(hook({ sender: { id: "u1", email: "a@x.test", verified: true } }), { externalId: "u1", email: "a@x.test", verified: true });
  assert.equal(hook({ email: "a@x.test" }), undefined);
  assert.equal(hook({ sender: { name: "Only a name" } }), undefined);
  assert.deepEqual(hook({ sender: { id: 7, phone: "+2348030001111", verified: "yes" } }), { phone: "+2348030001111", verified: false });
});

test("a byte order mark does not stop a webhook being read", () => {
  assert.deepEqual(senderOf("webhook", Buffer.from('\uFEFF{"sender":{"id":"u1"}}')), { externalId: "u1", verified: false });
});
test("a value the database would refuse is dropped, not passed on to sink the whole message", () => {
  assert.equal(hook({ sender: { email: "a" } }), undefined);
  assert.equal(hook({ sender: { id: "a\u0000b", phone: "1" } }), undefined);
  assert.deepEqual(hook({ sender: { id: "u1", email: "a@", name: "x\u0000" } }), { externalId: "u1", verified: false });
});
test("an enormous From header is given up on quickly", () => {
  const started = Date.now();
  assert.equal(mail(`From: <${"@".repeat(64_000)}\n\nx`), undefined);
  assert.ok(Date.now() - started < 1000);
});
