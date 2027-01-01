// Every consumer this worker runs. A consumer also needs its rows in events.subscription (added by a migration).
// This file connects modules that do not import each other: BC-03 says who sent an interaction, BC-04 decides who that is.
import type { Consumer } from "../../libs/events/src/relay.ts";
import { enqueue } from "../../modules/ai-runtime/api/index.ts";
import { resolve } from "../../modules/customer/api/index.ts";
import { senderFor } from "../../modules/interaction/api/index.ts";

export const consumers: Consumer[] = [{
  name: "customer.resolve",
  accepts: { "interaction.received": [1, 2] },
  async handle(event, tx) {
    // A web chat names only its own session. Resolving that would make a new customer per chat, which would then conflict
    // with the one the conversation it was invited from already belongs to.
    if ((event.data as { channel: string }).channel === "webchat") return;
    const { receiptId, connectionId } = event.data as { receiptId: string; connectionId: string };
    const sender = await senderFor(tx, receiptId);
    if (!sender) return; // nobody is named: the interaction stays without a customer
    await resolve(tx, { system: "connection", account: connectionId, recordId: receiptId, receiptId, observedAt: event.occurredAt,
      assertion: sender, correlationId: event.correlationId, causationId: event.id });
  },
}, {
  // Only queues. The model is called later, outside any delivery transaction.
  name: "ai.enqueue",
  accepts: { "interaction.received": [1, 2] },
  async handle(event, tx) {
    const { rows } = (await tx.query("SELECT automatic_triage AS triage, automatic_interpretation AS interpret, automatic_cited_reply AS cited FROM app.ai_policy WHERE enabled")) as
      { rows: { triage: boolean; interpret: boolean; cited: boolean }[] };
    const { receiptId } = event.data as { receiptId: string };
    if (rows[0]?.triage) await enqueue(tx, "triage", receiptId, event.correlationId);
    if (rows[0]?.interpret) await enqueue(tx, "interpret", receiptId, event.correlationId);
    if (rows[0]?.cited) await enqueue(tx, "cited_reply", receiptId, event.correlationId);
  },
}];
