// Whether a new message continues a conversation. Pure: the same inputs and rule version give the same answer. It prefers
// starting again to guessing: a doubtful join is offered to a person, never made. The database refuses joins without
// evidence whatever this says.
export const RULE_VERSION = "continuity-1";
export const WINDOW_HOURS = 72;

export type Outcome = "CONTINUITY_CONFIRMED" | "CONTINUITY_REJECTED" | "CONTINUITY_CANDIDATE" | "IDENTITY_UNRESOLVED"
  | "CONFLICTING_EVIDENCE" | "MANUAL_REVIEW_REQUIRED" | "NEW_CONVERSATION_REQUIRED";
export type Evidence = "same_sender" | "verified_customer" | "handoff_code" | "chat_session" | "human_confirmed" | "none";

export interface Arrival {
  /** Whether the message says who sent it at all. */
  hasSender: boolean;
  /** Phase 9's link for this message, if it made one. */
  customerId: string | null;
  /** True only when the sender's address is a verified identifier of that same customer. */
  senderVerified: boolean;
  /** Set when it was typed into a chat an agent invited from a conversation. */
  chat?: { conversationId: string; customerId: string | null };
}
export interface Candidate {
  conversationId: string;
  customerId: string | null;
  /** An earlier message of this sender on this same connection is in it, within the window. */
  sameSender: boolean;
  /** It is this customer's and was active within the window. */
  sameCustomer: boolean;
}
export interface Verdict { outcome: Outcome; evidence: Evidence; join: string | null; candidates: string[] }

const alone = (outcome: Outcome, candidates: Candidate[] = []): Verdict =>
  ({ outcome, evidence: "none", join: null, candidates: candidates.map((c) => c.conversationId).sort().slice(0, 20) });

export function evaluate(arrival: Arrival, found: Candidate[]): Verdict {
  if (arrival.chat) {
    const { conversationId, customerId } = arrival.chat;
    if (arrival.customerId !== null && customerId !== null && arrival.customerId !== customerId) {
      return { outcome: "CONFLICTING_EVIDENCE", evidence: "none", join: null, candidates: [conversationId] };
    }
    return { outcome: "CONTINUITY_CONFIRMED", evidence: "chat_session", join: conversationId, candidates: [] };
  }
  if (!arrival.hasSender) return alone("IDENTITY_UNRESOLVED");
  const conflicts = (c: Candidate) => arrival.customerId !== null && c.customerId !== null && c.customerId !== arrival.customerId;

  const sender = found.filter((c) => c.sameSender);
  // the address now resolves to somebody else: shared, reassigned or wrong, and a person has to look
  if (sender.some(conflicts)) return alone("CONFLICTING_EVIDENCE", sender);
  if (sender.length > 1) return alone("MANUAL_REVIEW_REQUIRED", sender);
  if (sender.length === 1) {
    return { outcome: "CONTINUITY_CONFIRMED", evidence: "same_sender", join: sender[0]!.conversationId, candidates: [] };
  }

  const theirs = found.filter((c) => c.sameCustomer && arrival.customerId !== null && c.customerId === arrival.customerId);
  if (theirs.length === 0) return alone("NEW_CONVERSATION_REQUIRED");
  // a matching but unverified address is a lead, not proof
  if (!arrival.senderVerified) return alone("CONTINUITY_CANDIDATE", theirs);
  if (theirs.length > 1) return alone("MANUAL_REVIEW_REQUIRED", theirs);
  return { outcome: "CONTINUITY_CONFIRMED", evidence: "verified_customer", join: theirs[0]!.conversationId, candidates: [] };
}
