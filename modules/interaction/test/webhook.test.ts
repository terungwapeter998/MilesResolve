import { test } from "node:test";
import assert from "node:assert/strict";
import { signWebhook, verifyWebhook } from "../api/index.ts";

const secret = "s".repeat(32);
const now = 1_800_000_000;
const body = Buffer.from('{"text":"hello"}');
const headers = signWebhook({ secret, messageId: "msg-00000001", timestamp: now, body });
const verify = (over: Partial<Parameters<typeof verifyWebhook>[0]> = {}) =>
  verifyWebhook({ secrets: [secret], headers, body, now, ...over });

test("a correctly signed request is accepted and names its message", () =>
  assert.deepEqual(verify(), { ok: true, messageId: "msg-00000001", timestamp: now, secretSlot: 0 }));
test("a previous secret is accepted during rotation and reported", () =>
  assert.equal((verify({ secrets: ["n".repeat(32), secret] }) as { secretSlot: number }).secretSlot, 1));
test("tampering with body, message id, timestamp or signature is refused", () => {
  for (const bad of [
    { body: Buffer.from('{"text":"hellp"}') },
    { headers: { ...headers, "x-mr-message-id": "msg-00000002" } },
    { headers: { ...headers, "x-mr-timestamp": String(now + 1) } },
    { headers: { ...headers, "x-mr-signature": "v1=" + "0".repeat(64) } },
    { headers: { ...headers, "x-mr-signature": headers["x-mr-signature"].slice(3) } },
    { secrets: ["w".repeat(32)] },
    { secrets: [] },
  ]) assert.equal(verify(bad).ok, false, JSON.stringify(Object.keys(bad)));
});
test("outside the five minute window is refused in both directions", () => {
  assert.equal(verify({ now: now + 300 }).ok, true);
  assert.equal(verify({ now: now + 301 }).ok, false);
  assert.equal(verify({ now: now - 301 }).ok, false);
});
test("missing, repeated or malformed headers are refused without throwing", () => {
  for (const h of [{}, { ...headers, "x-mr-timestamp": "1e9" }, { ...headers, "x-mr-message-id": "a b" },
    { ...headers, "x-mr-signature": ["v1=00", "v1=11"] }]) assert.equal(verify({ headers: h as never }).ok, false);
});
test("a secret shorter than 32 bytes never verifies", () => {
  const weak = signWebhook({ secret: "short", messageId: "msg-00000001", timestamp: now, body });
  assert.equal(verify({ secrets: ["short"], headers: weak }).ok, false);
});

test("a captured request cannot be replayed as another message by moving the boundary between id and body", () => {
  const sent = signWebhook({ secret, messageId: "provider.msg.000123", timestamp: now, body });
  const moved = verifyWebhook({ secrets: [secret], now, body: Buffer.concat([Buffer.from("000123."), body]),
    headers: { ...sent, "x-mr-message-id": "provider.msg" } });
  assert.equal(moved.ok, false);
  assert.equal(verifyWebhook({ secrets: [secret], now, body, headers: sent }).ok, false, "an id with the separator in it is refused");
});
