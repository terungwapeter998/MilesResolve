// Keys, signatures and the published contract. Pure functions only: no database.
import assert from "node:assert/strict";
import { test } from "node:test";
import { backoff, endpointSecret, keyHash, looksLikeKey, newApiKey, signatureHeader } from "../../modules/developer/domain/keys.ts";
import { verifyWebhook } from "../../sdk/typescript/index.ts";
import { openapi, ROUTES } from "../api/routes.ts";

const master = "m".repeat(64), tenant = "00000000-0000-4000-8000-000000000001", endpoint = "00000000-0000-4000-8000-000000000002";

test("a key is recognised and only its digest is kept", () => {
  const key = newApiKey();
  assert.ok(looksLikeKey(key));
  assert.match(keyHash(key), /^[0-9a-f]{64}$/);
  assert.ok(!looksLikeKey(`${key}x`));
});

test("each address and version has its own secret", () => {
  const first = endpointSecret(master, tenant, endpoint, 1);
  assert.equal(first, endpointSecret(master, tenant, endpoint, 1));
  assert.notEqual(first, endpointSecret(master, tenant, endpoint, 2));
  assert.notEqual(first, endpointSecret(master, endpoint, tenant, 1));
  assert.throws(() => endpointSecret("short", tenant, endpoint, 1));
});

test("a receiver accepts what was signed, with either secret while rotating, and nothing else", () => {
  const body = '{"id":"1"}', header = signatureHeader(["new", "old"], 1000, body);
  assert.ok(verifyWebhook("new", header, body, 300, 1000));
  assert.ok(verifyWebhook("old", header, body, 300, 1000));
  assert.ok(!verifyWebhook("other", header, body, 300, 1000));
  assert.ok(!verifyWebhook("new", header, body + " ", 300, 1000));
  assert.ok(!verifyWebhook("new", header, body, 300, 2000)); // replayed later
});

test("retries wait longer, up to a bound", () => {
  assert.equal(backoff(1, 0), 30);
  assert.equal(backoff(3, 0), 120);
  assert.equal(backoff(20, 0), 3600);
});

test("the published description holds every route", () => {
  const paths = openapi().paths;
  for (const route of ROUTES) assert.ok(paths[route.path]?.[route.method.toLowerCase()], route.path);
});
