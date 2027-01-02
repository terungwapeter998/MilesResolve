// Phase 24, without a database: the continuity rules, their invariants over every combination of inputs, and what a
// sending state and an ordering are allowed to claim. Ids (S-nnn) are those of the adversarial catalogue.
import { test } from "node:test";
import assert from "node:assert/strict";
import { CHANNELS, deliveryOf, evaluate, orderingDoubts, type Arrival, type Candidate } from "../../modules/continuity/api/index.ts";

const arrival = (over: Partial<Arrival> = {}): Arrival => ({ hasSender: true, customerId: null, senderVerified: false, ...over });
const candidate = (id: string, over: Partial<Candidate> = {}): Candidate =>
  ({ conversationId: id, customerId: null, sameSender: false, sameCustomer: false, ...over });

test("S-001..S-008 what is joined, what is offered and what is kept apart", () => {
  const got = (a: Arrival, c: Candidate[]) => [evaluate(a, c).outcome, evaluate(a, c).evidence, evaluate(a, c).join];
  assert.deepEqual(got(arrival({ hasSender: false }), [candidate("x", { sameSender: true })]), ["IDENTITY_UNRESOLVED", "none", null]);
  assert.deepEqual(got(arrival(), []), ["NEW_CONVERSATION_REQUIRED", "none", null]);
  assert.deepEqual(got(arrival(), [candidate("x", { sameSender: true })]), ["CONTINUITY_CONFIRMED", "same_sender", "x"]);
  assert.deepEqual(got(arrival(), [candidate("x", { sameSender: true }), candidate("y", { sameSender: true })]),
    ["MANUAL_REVIEW_REQUIRED", "none", null]);
  assert.deepEqual(got(arrival({ customerId: "B" }), [candidate("x", { sameSender: true, customerId: "A" })]),
    ["CONFLICTING_EVIDENCE", "none", null]); // a reassigned or shared address
  const mine = candidate("x", { customerId: "A", sameCustomer: true });
  assert.deepEqual(got(arrival({ customerId: "A" }), [mine]), ["CONTINUITY_CANDIDATE", "none", null]); // matching is not verified
  assert.deepEqual(got(arrival({ customerId: "A", senderVerified: true }), [mine]), ["CONTINUITY_CONFIRMED", "verified_customer", "x"]);
  assert.deepEqual(got(arrival({ customerId: "A", senderVerified: true }), [mine, candidate("y", { customerId: "A", sameCustomer: true })]),
    ["MANUAL_REVIEW_REQUIRED", "none", null]);
});

test("S-009..S-012 invariants hold for every combination of inputs, and order does not matter", () => {
  const ids = [null, "A", "B"];
  const shapes: Candidate[] = [];
  for (const customerId of ids) for (const sameSender of [true, false]) for (const sameCustomer of [true, false]) {
    shapes.push(candidate(`c${shapes.length}`, { customerId, sameSender, sameCustomer }));
  }
  let cases = 0;
  for (const hasSender of [true, false]) for (const customerId of ids) for (const senderVerified of [true, false]) {
    for (const a of shapes) for (const b of shapes) {
      const input = arrival({ hasSender, customerId, senderVerified });
      const pair = a === b ? [a] : [a, b];
      const verdict = evaluate(input, pair);
      cases++;
      assert.deepEqual(evaluate(input, [...pair].reverse()), verdict);                                   // S-009 deterministic
      if (verdict.join === null) continue;
      const joined = pair.find((c) => c.conversationId === verdict.join)!;
      assert.equal(verdict.outcome, "CONTINUITY_CONFIRMED");                                             // S-010
      assert.ok(!(customerId && joined.customerId && customerId !== joined.customerId));                 // S-011 never across people
      assert.ok(joined.sameSender || (senderVerified && joined.customerId === customerId && customerId)); // S-012 never on a guess
    }
  }
  assert.equal(cases, 1728);
});

test("S-013..S-015 nothing is called delivered or read, and an unknown state is not success", () => {
  const states = ["denied", "awaiting_approval", "approved", "rejected", "cancelled", "expired", "executing", "retrying", "accepted",
    "succeeded", "failed", "unknown", "something_new"];
  const seen = states.map((s) => deliveryOf(s)) as string[];
  assert.ok(!seen.includes("DELIVERED") && !seen.includes("READ"));                                      // S-013
  assert.equal(deliveryOf("unknown"), "UNKNOWN");
  assert.equal(deliveryOf("something_new"), "UNKNOWN");                                                  // S-014
  // S-015: no receipt is claimed that has not been seen working. Gateway reports are built but never verified against a
  // provider; only the platform's own chat window can know a message was read.
  for (const [name, channel] of Object.entries(CHANNELS)) {
    assert.notEqual(channel.deliveryReceipts, "supported", name);
    if (name !== "webchat") assert.notEqual(channel.readReceipts, "supported", name);
  }
});

test("S-016..S-017 doubtful ordering is said", () => {
  const at = (ms: number, connectionId: string, late = 0) => ({ receivedAt: new Date(ms), signedAt: new Date(ms - late), connectionId });
  assert.deepEqual(orderingDoubts([at(1_000_000, "a"), at(1_001_000, "b")])[1], ["order_across_channels_uncertain"]);
  assert.deepEqual(orderingDoubts([at(1_000_000, "a", 600_000)])[0], ["arrived_late"]);
});
