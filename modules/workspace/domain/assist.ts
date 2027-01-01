// Assistance worked out from the case's own records. No model: each line is a rule, so it can be checked and is never
// presented as more than what the records say.
export interface CaseFacts {
  state: string; priority: number; riskFlags: string[]; categoryId: string | null; customerId: string | null; assignedTo: string | null;
  firstRespondedAt: Date | string | null; slaState: string; language: string | null; reopenCount: number;
  openEscalations: number; unmet: string[]; pendingActions: number; unknownActions: number;
}
export interface Suggestion { kind: "missing" | "next_step" | "escalate" | "caution"; text: string; because: string }

export function fromRecords(c: CaseFacts): Suggestion[] {
  const out: Suggestion[] = [];
  const add = (kind: Suggestion["kind"], text: string, because: string) => out.push({ kind, text, because });
  if (c.state === "closed" || c.state === "cancelled") return out;

  if (!c.customerId) add("missing", "Identify the customer before discussing account details.", "No verified link to a customer record.");
  if (!c.categoryId) add("missing", "Classify the case.", "It has no category, so no queue rule or closure requirement applies.");
  if (c.unknownActions > 0) add("caution", "Check what happened before doing anything again.", "An external action's outcome is unknown.");
  if (c.pendingActions > 0) add("caution", "Do not tell the customer it is done.", "An action is still waiting or in progress.");
  if (c.riskFlags.length > 0 && c.openEscalations === 0) {
    add("escalate", "Consider escalating to a specialist.", `Risk flags: ${c.riskFlags.join(", ")}, and nothing is open.`);
  }
  if (c.reopenCount >= 2) add("escalate", "Consider escalating.", `The case has been reopened ${c.reopenCount} times.`);
  if (c.slaState === "breached") add("caution", "Tell the customer where things stand.", "A service-level target has passed.");

  if (!c.assignedTo) add("next_step", "Take the case or assign it.", "Nobody owns it.");
  else if (!c.firstRespondedAt) add("next_step", "Send a first reply.", "The customer has not had one.");
  if (c.unmet.length > 0) add("next_step", `To finish: ${c.unmet.join(", ").replaceAll("_", " ")}.`, "The resolution's category requires it.");
  else if (c.state === "resolved") add("next_step", "Close the case when you are satisfied it is finished.", "Nothing required is missing.");
  return out;
}
