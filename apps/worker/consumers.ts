// Every consumer this worker runs. A consumer also needs its rows in events.subscription (added by a migration).
// This file connects modules that do not import each other: BC-03 says who sent an interaction, BC-04 decides who that is.
import type { Consumer } from "../../libs/events/src/relay.ts";
import { enqueue } from "../../modules/ai-runtime/api/index.ts";
import { resolve } from "../../modules/customer/api/index.ts";
import { senderFor } from "../../modules/interaction/api/index.ts";

export const consumers: Consumer[] = [{
  name: "customer.resolve",
  accepts: { "interaction.received": [1] },
  async handle(event, tx) {
    const { receiptId, connectionId } = event.data as { receiptId: string; connectionId: string };
    const sender = await senderFor(tx, receiptId);
    if (!sender) return; // nobody is named: the interaction stays without a customer
    await resolve(tx, { system: "connection", account: connectionId, recordId: receiptId, receiptId, observedAt: event.occurredAt,
      assertion: sender, correlationId: event.correlationId, causationId: event.id });
  },
}, {
  // Only queues. The model is called later, outside any delivery transaction.
  name: "ai.enqueue",
  accepts: { "interaction.received": [1] },
  async handle(event, tx) {
    const policy = (await tx.query("SELECT 1 FROM app.ai_policy WHERE enabled AND automatic_triage")) as { rows: unknown[] };
    if (policy.rows.length > 0) await enqueue(tx, "triage", (event.data as { receiptId: string }).receiptId, event.correlationId);
  },
}];
