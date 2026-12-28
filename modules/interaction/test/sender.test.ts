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
