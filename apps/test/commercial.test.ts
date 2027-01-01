import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { divideRounded, overage, paystack, proration, readEvent, stripe, tiered, total, verifySignature } from "../../modules/commercial/api/index.ts";

const ID = "0b5f9c1e-2a44-4c8e-9d51-7f1a2b3c4d5e";
const limit = { entitlement: "ai_tasks", limit: 100n, mode: "soft" as const, overageUnit: 10n, overageMinor: 25n };

test("money is whole numbers, halves go up, and large amounts stay exact", () => {
  assert.equal(divideRounded(5n, 2n), 3n);
  assert.equal(divideRounded(4n, 3n), 1n);
  assert.equal(divideRounded(9_007_199_254_740_993n, 1n), 9_007_199_254_740_993n);
  assert.throws(() => divideRounded(-1n, 2n));
});

test("overage is charged per started block and only on a soft, priced limit", () => {
  assert.equal(overage(limit, 100n), undefined);
  assert.equal(overage(limit, 101n)!.amountMinor, 25n);
  assert.equal(overage(limit, 111n)!.amountMinor, 50n);
  assert.equal(overage({ ...limit, mode: "hard" }, 500n), undefined);
  assert.equal(overage({ ...limit, limit: null }, 500n), undefined);
  assert.equal(total([overage(limit, 111n)!, overage(limit, 101n)!]), 75n);
});

test("an upgrade is charged for what is left of the period; a downgrade is not charged", () => {
  const start = new Date("2027-01-01T00:00:00Z"), end = new Date("2027-01-31T00:00:00Z");
  assert.equal(proration(1000n, 4000n, start, end, new Date("2027-01-16T00:00:00Z")), 1500n);
  assert.equal(proration(4000n, 1000n, start, end, start), 0n);
  assert.equal(proration(1000n, 4000n, start, end, new Date("2027-03-01T00:00:00Z")), 0n);
  assert.equal(proration(1000n, 4000n, start, end, new Date("2026-12-01T00:00:00Z")), 3000n);
});

test("signatures: right key accepted; wrong key, changed body and old time refused", () => {
  const body = Buffer.from(JSON.stringify({ event: "charge.success", data: { id: 7, reference: ID } }));
  const sig = createHmac("sha512", "k").update(body).digest("hex");
  assert.equal(verifySignature("paystack", ["old", "k"], body, sig, 0), true);
  assert.equal(verifySignature("paystack", ["x"], body, sig, 0), false);
  assert.equal(verifySignature("paystack", ["k"], Buffer.from("{}"), sig, 0), false);
  const v1 = createHmac("sha256", "w").update(`1000.${body.toString()}`).digest("hex");
  assert.equal(verifySignature("stripe", ["w"], body, `t=1000,v1=${v1}`, 1100), true);
  assert.equal(verifySignature("stripe", ["w"], body, `t=1000,v1=${v1}`, 2000), false);
  assert.equal(verifySignature("stripe", ["w"], body, "v1=zz", 1100), false);
  assert.deepEqual(readEvent("paystack", body), { eventId: "charge.success:7", paymentId: ID });
  assert.equal(readEvent("paystack", Buffer.from('{"data":{"reference":"x"}}')), undefined);
});

test("a lost answer is unknown, never refused; only a stated success is paid", async () => {
  const lost = paystack("k", async () => ({ error: "no_answer", code: "timeout" }));
  assert.deepEqual(await lost.start({ reference: ID, amountMinor: 100n, currency: "NGN", email: "a@b.c", description: "d", returnUrl: "https://x" }),
    { outcome: "unknown" });
  assert.deepEqual(await lost.status(ID), { outcome: "unknown" });
  const answer = (o: unknown) => async () => ({ status: 200, headers: {}, body: Buffer.from(JSON.stringify(o)) });
  assert.deepEqual(await stripe("k", answer({ status: "complete", payment_status: "unpaid" })).status("cs"), { outcome: "waiting" });
  assert.deepEqual(await paystack("k", answer({ data: { status: "success", amount: 100, currency: "NGN" } })).status(ID),
    { outcome: "paid", amountMinor: 100n, currency: "NGN" });
});

test("per seat and tiered: graduated charges each tier, volume charges all at the tier reached", () => {
  const tiers = [{ upTo: 5, unitMinor: 0 }, { upTo: 10, unitMinor: 800 }, { upTo: null, unitMinor: 500 }];
  assert.equal(total(tiered("seats", "graduated", tiers, 5n)), 0n);
  assert.equal(total(tiered("seats", "graduated", tiers, 12n)), 5n * 800n + 2n * 500n);
  assert.equal(total(tiered("seats", "volume", tiers, 12n)), 12n * 500n);
  assert.equal(total(tiered("seats", "volume", tiers, 10n)), 10n * 800n);
  assert.equal(total(tiered("seats", "graduated", [{ upTo: null, unitMinor: "900", flatMinor: "100" }], 3n)), 2800n);
  assert.deepEqual(tiered("seats", "graduated", tiers, 0n), []);
});
