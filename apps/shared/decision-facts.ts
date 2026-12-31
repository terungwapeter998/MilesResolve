// Facts the server reads from records itself, so a policy can require them as verified_record without trusting the caller.
// Modules never import each other, so the host joins them. Today there is one: whether the message a decision is about has
// been linked to a customer record. The platform holds no orders or payments, so it can vouch for nothing about them.
import { linksFor } from "../../modules/customer/api/index.ts";
import { type DecisionFact } from "../../modules/policy/api/index.ts";

type Tx = { query(text: string, params?: unknown[]): Promise<unknown> };

export const SERVER_FACTS = ["customer.identity_linked"] as const;

/** Empty for a person who may not read customer records: the policy then finds the fact missing, which never approves. */
export async function serverFacts(tx: Tx, receiptId: string): Promise<DecisionFact[]> {
  const may = (await tx.query("SELECT app.decide('customer.read') AS d")) as { rows: { d: string }[] };
  if (may.rows[0]?.d !== "ALLOW") return [];
  const links = await linksFor(tx, [receiptId]);
  return [{ name: "customer.identity_linked", value: links.has(receiptId), authority: "verified_record", source: "customer",
    sourceRef: receiptId, observedAt: new Date().toISOString() }];
}
