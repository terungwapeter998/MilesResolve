import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { hostOf, manifestFaults, mappingFaults } from "../domain/connector.ts";
import { providers } from "../domain/providers.ts";
import { backoffSeconds, faultOf, mapRecord } from "../domain/records.ts";

test("every manifest is valid and its built-in mapping takes an identifier", () => {
  for (const p of Object.values(providers)) assert.deepEqual(manifestFaults(p.manifest), [], p.manifest.id);
});

test("an account name is one label and cannot change the host", () => {
  const m = providers.shopify!.manifest;
  assert.equal(hostOf(m, "acme"), "acme.myshopify.com");
  for (const bad of [null, "evil.example", "acme/..", "acme@host", "a:443", "ACME"]) assert.equal(hostOf(m, bad), null, String(bad));
});

test("a stripe signature holds only for the same body, secret and time", () => {
  const secret = "whsec_0123456789abcdef", body = Buffer.from('{"type":"customer.updated"}'), t = 1_800_000_000;
  const v1 = createHmac("sha256", secret).update(`${t}.`).update(body).digest("hex");
  const headers = { "stripe-signature": `t=${t},v1=${v1}` };
  assert.ok(providers.stripe!.genuine([secret], headers, body, t + 10));
  assert.ok(!providers.stripe!.genuine([secret], headers, Buffer.from("{}"), t));
  assert.ok(!providers.stripe!.genuine([secret], headers, body, t + 301));
  assert.ok(!providers.stripe!.genuine(["another-secret-0000000"], headers, body, t));
  assert.ok(!providers.stripe!.genuine([], headers, body, t));
});

test("shopify and zendesk signatures are base64 over what each provider says it signs", () => {
  const secret = "a-shared-secret-of-enough-length", body = Buffer.from('{"id":1}');
  const shop = createHmac("sha256", secret).update(body).digest("base64");
  assert.ok(providers.shopify!.genuine([secret], { "x-shopify-hmac-sha256": shop }, body, 0));
  const stamp = "2026-12-31T00:00:00Z";
  const zen = createHmac("sha256", secret).update(stamp).update(body).digest("base64");
  const headers = { "x-zendesk-webhook-signature": zen, "x-zendesk-webhook-signature-timestamp": stamp };
  assert.ok(providers.zendesk!.genuine([secret], headers, body, Date.parse(stamp) / 1000));
  assert.ok(!providers.zendesk!.genuine([secret], headers, body, Date.parse(stamp) / 1000 + 3600));
});

test("shopify's next link gives only a cursor", () => {
  const page = providers.shopify!.page({ customers: [] }, { link: '<https://elsewhere.example/x?limit=100&page_info=abc123>; rel="next"' });
  assert.equal(page!.next, "abc123");
});

test("a record is mapped, its other fields named, and one without an id is rejected", () => {
  const rules = providers.shopify!.manifest.mapping;
  const m = mapRecord({ id: 7, first_name: "Ada", last_name: "Obi\u0000", email: "ADA@EXAMPLE.COM", note: "secret" }, rules)!;
  assert.deepEqual([m.externalId, m.name, m.email, m.unmapped], ["7", "Ada Obi", "ada@example.com", ["note"]]);
  assert.equal(mapRecord({ email: "a@b.c" }, rules), null);
  assert.equal(mapRecord([], rules), null);
});

test("a mapping cannot reach the prototype or name an unknown field", () => {
  assert.ok(mappingFaults({ externalId: ["id"], password: ["x"] }).length);
  assert.ok(mappingFaults({ externalId: ["__proto__.x.y.z"] }).length);
  assert.ok(mappingFaults({ name: ["name"] }).length);
  assert.equal(mapRecord({ id: "1" }, { ...providers.stripe!.manifest.mapping, name: ["constructor.name"] })!.name, null);
});

test("failures are told apart, and waiting respects what the provider asks", () => {
  assert.equal(faultOf({ status: 401 }), "authentication");
  assert.equal(faultOf({ status: 302 }), "invalid_response");
  assert.equal(faultOf({ error: "no_answer", code: "timeout" }), "timeout");
  assert.equal(backoffSeconds(1, "120", 0), 120);
  assert.equal(backoffSeconds(20, "999999", 1), 3600);
});
