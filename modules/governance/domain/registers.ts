// What each register's entry must say before it can be recorded. An approval is of exactly these words.
export class GovernanceError extends Error { readonly code = "22023"; }

type Field = "text" | "list" | "days" | "optional-list" | "optional-text";
export const REGISTERS = {
  purpose: { description: "text", dataCategories: "list", owner: "text" },
  activity: { description: "text", purpose: "text", dataCategories: "list", subjects: "list", systems: "list", recipients: "optional-list",
    processorRole: "text", legalAssessment: "optional-text" },
  supplier: { legalEntity: "text", service: "text", dataCategories: "list", regions: "optional-list", agreement: "text",
    trainingUse: "text", retentionTerms: "text", incidentTerms: "optional-text", aiProviders: "optional-list", connectors: "optional-list" },
  transfer: { origin: "text", destination: "text", dataCategories: "list", recipient: "text", mechanism: "text", legalAssessment: "text" },
  assessment: { processing: "text", necessity: "text", risks: "list", controls: "list", residualRisk: "text", riskAcceptedBy: "optional-text" },
  retention_policy: { dataCategory: "text", trigger: "text", days: "days", action: "text", enforcedBy: "text", basis: "text" },
  obligation: { jurisdiction: "text", source: "text", requirement: "text", applicability: "text", legalValidation: "text", controls: "optional-list" },
  control: { objective: "text", implementation: "text", owner: "text", testMethod: "text", frequency: "text", gap: "optional-text" },
} as const satisfies Record<string, Record<string, Field>>;

export type Register = keyof typeof REGISTERS;

export function registerOf(name: string): Register {
  if (!Object.hasOwn(REGISTERS, name)) throw new GovernanceError("governance: unknown register");
  return name as Register;
}

const clean = (v: unknown, max = 2000): string | null => typeof v === "string" && v.trim().length > 0 && v.length <= max ? v.trim() : null;

/** Returns only the register's own fields; anything else sent is dropped. Lists arrive as arrays or comma-separated text. */
export function checkBody(register: Register, body: Record<string, unknown>): Record<string, string | string[] | number> {
  const out: Record<string, string | string[] | number> = {};
  for (const [name, kind] of Object.entries(REGISTERS[register]) as [string, Field][]) {
    const given = body[name];
    const missing = () => new GovernanceError(`governance: ${register} needs ${name}`);
    if (kind === "days") {
      const n = Number(given);
      if (!Number.isInteger(n) || n < 1 || n > 36_500) throw missing();
      out[name] = n;
    } else if (kind === "list" || kind === "optional-list") {
      const items = (Array.isArray(given) ? given : typeof given === "string" ? given.split(",") : [])
        .map((x) => clean(x, 200)).filter((x): x is string => x !== null).slice(0, 50);
      if (kind === "list" && items.length === 0) throw missing();
      out[name] = items;
    } else {
      const text = clean(given);
      if (text === null) {
        if (kind === "text") throw missing();
        continue;
      }
      out[name] = text;
    }
  }
  return out;
}

/** What must be done, and where, to carry out each kind of request. */
export const REQUEST_STEPS: Record<string, readonly string[]> = {
  access: ["customer_record", "messages", "cases", "review_of_third_parties", "delivery_to_requester"],
  portability: ["customer_record", "messages", "review_of_third_parties", "delivery_to_requester"],
  information: ["delivery_to_requester"],
  rectification: ["customer_record", "connected_systems", "delivery_to_requester"],
  erasure: ["customer_record", "messages", "ai_derived", "cases", "evidence_ledger", "suppliers", "connected_systems", "backups",
    "delivery_to_requester"],
  restriction: ["processing_restriction", "delivery_to_requester"],
  objection: ["processing_restriction", "delivery_to_requester"],
  consent_withdrawal: ["consent", "processing_restriction", "contact_preference", "delivery_to_requester"],
};
/** Steps this platform can check for itself; the rest are attested by a person. */
export const CHECKABLE = ["customer_record", "messages", "ai_derived", "processing_restriction", "consent"] as const;
