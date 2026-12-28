import { test } from "node:test";
import assert from "node:assert/strict";
import { decide, normalize, mask, type Link } from "../domain/rules.ts";

const ext = (value: string, namespace = "crm") => ({ kind: "external" as const, namespace, value });
const mail = (value: string, verified = false) => ({ kind: "email" as const, namespace: "", value, assertedVerified: verified });
const link = (i: { kind: Link["kind"]; namespace: string; value: string }, customerId: string, state: Link["state"] = "verified"): Link =>
  ({ kind: i.kind, namespace: i.namespace, value: i.value, customerId, state });
const run = (authoritative: boolean, ids: Parameters<typeof decide>[0]["identifiers"], links: Link[] = []) =>
  decide({ authoritative, identifiers: ids, links });

test("values are normalised only where the meaning cannot change", () => {
  assert.equal(normalize("email", "  Ada@Example.COM "), "ada@example.com");
  assert.equal(normalize("email", "not-an-address"), undefined);
  assert.equal(normalize("phone", "+234 (803) 000-1111"), "+2348030001111");
  assert.equal(normalize("phone", "0803 000 1111"), undefined, "a national number could be several people's");
  assert.equal(normalize("external", " AbC-1 "), "AbC-1");
});
test("a verified provider identifier is an exact match, only in its own namespace", () => {
  const a = run(true, [ext("42")], [link(ext("42"), "c1")]);
  assert.deepEqual([a.outcome, a.customerId], ["EXACT_VERIFIED_MATCH", "c1"]);
  assert.equal(run(true, [ext("42", "shop")], [link(ext("42"), "c1")]).outcome, "NEW_CUSTOMER");
});
test("an unverified shared address never associates", () => {
  for (const state of ["observed", "verified"] as const) {
    const r = run(false, [mail("a@x.test")], [link(mail("a@x.test"), "c1", state)]);
    assert.deepEqual([r.outcome, r.customerId], [state === "verified" ? "PROBABLE_MATCH" : "POSSIBLE_MATCH", undefined]);
  }
  assert.equal(run(false, [mail("a@x.test", true)], [link(mail("a@x.test"), "c1")]).outcome, "PROBABLE_MATCH",
    "a source that is not authoritative cannot assert verification");
});
test("an authoritative source's verified address matching one verified owner is deterministic", () => {
  const r = run(true, [mail("a@x.test", true)], [link(mail("a@x.test"), "c1")]);
  assert.deepEqual([r.outcome, r.customerId], ["DETERMINISTIC_MATCH", "c1"]);
});
test("contradictions are conflicts, never a choice", () => {
  const two = run(true, [ext("1"), mail("a@x.test", true)], [link(ext("1"), "c1"), link(mail("a@x.test"), "c2")]);
  assert.deepEqual([two.outcome, two.customerId, two.candidates], ["CONFLICT", undefined, ["c1", "c2"]]);
  const sameProvider = run(true, [ext("2"), mail("a@x.test", true)], [link(mail("a@x.test"), "c1"), link(ext("1"), "c1")]);
  assert.equal(sameProvider.outcome, "CONFLICT", "the provider says this is a different person");
});
test("a trusted system's unknown identifier is a new record even if it shares an unverified address", () => {
  const r = run(true, [ext("9"), mail("a@x.test")], [link(mail("a@x.test"), "c1", "observed")]);
  assert.deepEqual([r.outcome, r.customerId, r.candidates], ["NEW_CUSTOMER", undefined, ["c1"]]);
});
test("a new customer is created only for an authoritative source's own identifier", () => {
  assert.equal(run(true, [ext("9")]).outcome, "NEW_CUSTOMER");
  assert.equal(run(false, [ext("9")]).outcome, "NO_MATCH");
  assert.equal(run(true, [mail("a@x.test")]).outcome, "NO_MATCH");
  assert.equal(run(true, []).outcome, "INSUFFICIENT_EVIDENCE");
});
test("identifiers are masked for ordinary reading", () => {
  assert.equal(mask("email", "ada@example.com"), "a***@example.com");
  assert.equal(mask("phone", "+2348030001111"), "***11");
  assert.equal(mask("external", "cus_123456"), "***56");
});
