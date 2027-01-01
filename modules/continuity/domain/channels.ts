// What each channel the platform actually has can do, and what a message's sending state honestly means. Nothing here
// claims more than an adapter has been shown to do.
export type Support = "supported" | "unsupported" | "unverified";
export const CAPABILITY_VERSION = 1;

const common = { inbound: "supported", replyThroughAction: "unverified", deliveryReceipts: "unsupported", readReceipts: "unsupported",
  attachments: "unsupported", messageEdits: "unsupported", messageDeletion: "unsupported", voice: "unsupported",
  templates: "unsupported", identityEvidence: "unsupported" } as const satisfies Record<string, Support>;
// A gateway may report delivery and reading, signed; no particular provider has been shown to.
const gateway = { ...common, deliveryReceipts: "unverified", readReceipts: "unverified" } as const satisfies Record<string, Support>;
/** The kinds of inbound connection that exist. SMS, voice and social arrive through a gateway the operator runs, in one signed
 *  shape: there is no provider-specific adapter. Voice is a call's record and transcript, never live audio. */
export const CHANNELS: Record<string, Record<string, Support>> = {
  webhook: { ...gateway }, email: { ...gateway }, sms: { ...gateway }, social: { ...gateway },
  voice: { ...gateway, voice: "unsupported", readReceipts: "unsupported" },
  webchat: { ...common, replyThroughAction: "unsupported", readReceipts: "supported", attachments: "supported" },
};

export type Delivery = "VALIDATED" | "QUEUED" | "DISPATCHING" | "RETRY_SCHEDULED" | "PROVIDER_ACCEPTED" | "PROVIDER_REJECTED"
  | "FAILED" | "EXPIRED" | "CANCELLED" | "UNKNOWN" | "DELIVERED" | "READ";

/** From a Phase 18 operation state and the gateway's signed reports. DELIVERED and READ need a report; a report counts only
 *  for a reply that was actually sent. */
export function deliveryOf(state: string, reports: string[] = []): Delivery {
  if (["executing", "retrying", "accepted", "succeeded", "unknown"].includes(state)) {
    if (reports.includes("read")) return "READ";
    if (reports.includes("delivered")) return "DELIVERED";
    if (reports.includes("failed")) return "FAILED";
  }
  switch (state) {
    case "awaiting_approval": return "VALIDATED";
    case "approved": return "QUEUED";
    case "executing": return "DISPATCHING";
    case "retrying": return "RETRY_SCHEDULED";
    case "accepted": case "succeeded": return "PROVIDER_ACCEPTED";
    case "rejected": case "denied": case "cancelled": return "CANCELLED";
    case "failed": return "FAILED";
    case "expired": return "EXPIRED";
    default: return "UNKNOWN"; // including 'unknown' itself, and anything new: never read as success
  }
}

export interface Timed { receivedAt: Date; signedAt: Date; connectionId: string }
const LATE_MS = 5 * 60_000, CLOSE_MS = 5_000;
/** Messages are shown in the order the platform received them; this says where that order should not be leaned on. */
export function orderingDoubts(items: Timed[]): string[][] {
  return items.map((m, i) => {
    const doubts: string[] = [];
    if (m.receivedAt.getTime() - m.signedAt.getTime() > LATE_MS) doubts.push("arrived_late");
    const before = items[i - 1];
    if (before && before.connectionId !== m.connectionId && m.receivedAt.getTime() - before.receivedAt.getTime() < CLOSE_MS) {
      doubts.push("order_across_channels_uncertain");
    }
    return doubts;
  });
}
