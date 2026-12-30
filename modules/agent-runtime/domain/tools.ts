// The tool catalogue. A tool exists because reviewed code declares it here; nothing at run time can add one.

export type Field = { type: "string"; max: number; min?: number };
export type Shape = Record<string, Field>; // every field required, no other field allowed

/** A read-only; B internal and reversible. C customer-facing, D consequential and E high-risk need Phases 15, 16 and 18. */
export type Category = "A" | "B" | "C" | "D" | "E";

export interface Tool {
  id: string;
  version: number;
  owner: string;              // the module whose data it touches
  category: Category;
  permission: string;         // checked for the requester when the tool runs, not when the plan is made
  alsoRequires?: string;      // a second permission, when the tool touches two modules' data
  purposes: readonly string[];
  plannable: boolean;         // false: only the runtime may use it, never a model's plan
  description: string;        // shown to the model; ours, never tenant text
  input: Shape;               // no tenant, principal or customer id: the runtime supplies those from the run
  /** The shape an answer must have. A tool returning anything else has not succeeded. */
  output(value: unknown): boolean;
  timeoutMs: number;
  maxOutputBytes: number;
}

export type Registry = ReadonlyMap<string, Tool>;

const record = (v: unknown, ...keys: string[]): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v) && Object.keys(v).length === keys.length
  && keys.every((k) => Object.hasOwn(v, k));
const texts = (v: unknown) => Array.isArray(v) && v.every((x) => typeof x === "string");

export function registry(tools: readonly Tool[]): Registry {
  const made = new Map<string, Tool>();
  for (const tool of tools) {
    if (tool.category !== "A" && tool.category !== "B") throw new Error(`${tool.id}: category ${tool.category} has no execution authority`);
    if (made.has(tool.id)) throw new Error(`${tool.id}: registered twice`);
    if (Object.keys(tool.input).some((k) => /^(tenant|principal|customer)_?id$/i.test(k))) throw new Error(`${tool.id}: takes an identity as input`);
    made.set(tool.id, Object.freeze({ ...tool }));
  }
  return made;
}

export const TOOLS: Registry = registry([
  { id: "customer.context.read", version: 1, owner: "customer", category: "A", permission: "customer.read",
    purposes: ["support_reply"], plannable: true, description: "The verified facts held about the customer this task is about.",
    input: {}, timeoutMs: 5_000, maxOutputBytes: 8_000,
    output: (v) => record(v, "linked", "facts", "conflicts") && typeof v.linked === "boolean" && texts(v.facts) && texts(v.conflicts) },
  { id: "case.history.read", version: 1, owner: "ai-runtime", category: "A", permission: "ai.use", alsoRequires: "customer.read",
    purposes: ["support_reply"], plannable: true, description: "Replies a person already approved for this customer's earlier messages.",
    input: {}, timeoutMs: 5_000, maxOutputBytes: 14_000,
    output: (v) => record(v, "linked", "replies") && typeof v.linked === "boolean" && texts(v.replies) },
  { id: "knowledge.search", version: 1, owner: "knowledge", category: "A", permission: "knowledge.read",
    purposes: ["support_reply"], plannable: true, description: "Published passages approved for customers that match a query.",
    input: { query: { type: "string", min: 1, max: 200 } }, timeoutMs: 5_000, maxOutputBytes: 16_000,
    output: (v) => record(v, "passages", "conflicting") && texts(v.passages) && typeof v.conflicting === "boolean" },
  { id: "reply.propose", version: 1, owner: "ai-runtime", category: "B", permission: "ai.use",
    purposes: ["support_reply"], plannable: false, description: "A draft reply for a person to approve or reject.",
    input: { reply: { type: "string", min: 1, max: 4_000 } }, timeoutMs: 5_000, maxOutputBytes: 1_000,
    output: (v) => record(v, "drafted") && v.drafted === true },
]);

/** What a run may be offered. The model never sees the rest. */
export function eligible(tools: Registry, purpose: string, disabled: ReadonlySet<string>): Tool[] {
  return [...tools.values()].filter((t) => t.plannable && t.purposes.includes(purpose) && !disabled.has(t.id));
}

/** What is wrong with the arguments, or null. Never echoes a value. */
export function badArguments(shape: Shape, value: unknown): string | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return "not_an_object";
  const given = value as Record<string, unknown>;
  if (Object.keys(given).some((k) => !Object.hasOwn(shape, k))) return "unexpected_field";
  for (const [name, field] of Object.entries(shape)) {
    const v = Object.hasOwn(given, name) ? given[name] : undefined;
    if (typeof v !== "string") return "missing_or_not_text";
    if (v.trim().length < (field.min ?? 0)) return "too_short";
    if (v.length > field.max) return "too_long";
  }
  return null;
}
