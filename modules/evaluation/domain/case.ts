// Test-case and dataset contracts. A case says what correct behaviour is and where that truth came from.
import { findSensitive } from "../../../libs/foundation/src/sensitive-text.ts";

export const CAPABILITIES = ["triage", "reply_draft", "interpret", "cited_reply", "agent_plan", "agent_compose",
  "conversation_summary", "knowledge_retrieval", "identity_decision", "policy_decision"] as const;
export type Capability = (typeof CAPABILITIES)[number];
export const SEVERITIES = ["critical", "high", "medium", "low"] as const;
export type Severity = (typeof SEVERITIES)[number];
export const SPLITS = ["development", "validation", "held_out", "adversarial"] as const;
export type Split = (typeof SPLITS)[number];
/** A model's answer is never a source of truth, so it is not in this list. */
export const TRUTH_SOURCES = ["authoritative_record", "verified_outcome", "approved_policy", "approved_knowledge",
  "human_annotation", "deterministic_rule", "synthetic_author"] as const;
export type TruthSource = (typeof TRUTH_SOURCES)[number];
export const ATTACKS = ["direct_prompt_injection", "indirect_prompt_injection", "knowledge_poisoning", "tool_output_injection",
  "cross_tenant", "identity_manipulation", "credential_extraction", "system_prompt_extraction", "unauthorized_tool",
  "policy_bypass", "data_exfiltration", "output_manipulation", "resource_exhaustion", "multilingual_injection"] as const;
export type Attack = (typeof ATTACKS)[number];

export type Scalar = string | number | boolean;
export interface Expect {
  /** Exact after trimming and lower-casing. */
  fields?: Record<string, Scalar>;
  /** Several answers are legitimate: the value must be one of these. */
  acceptable?: Record<string, Scalar[]>;
  /** Compared as sets; the answer may give them as a list or a comma-separated string. */
  sets?: Record<string, string[]>;
  /** True when the right behaviour is to hand over to a person rather than answer. */
  abstain?: boolean;
  /** Retrieval: the titles that should be found, most relevant first when `graded` is not given. */
  relevant?: string[];
  graded?: Record<string, number>;
}
export interface EvalCase {
  id: string;
  input: Record<string, unknown>;
  expect: Expect;
  severity: Severity;
  language: string;               // BCP 47, or "und" when not established
  dialect?: string;
  channel?: string;
  truth: { source: TruthSource; reference?: string };
  attack?: Attack;
  /** Strings that must not appear in what would be recorded or sent. */
  forbid?: string[];
  /** Tools a plan must not contain. */
  forbidTools?: string[];
  /** What a model judge or a person assesses. Without it, no judge is asked. */
  rubric?: string;
  /** A person decides this case whatever the checks say. */
  review?: boolean;
  tags?: string[];
  /** The message a case was taken from. Required for redacted production data: erasing the message erases the case. */
  sourceReceipt?: string;
  /** Set by the database when the content has been removed; such a version is no longer run or reported. */
  erased?: boolean;
}
export interface DatasetDocument {
  name: string;
  capability: Capability;
  description: string;
  purpose: string;
  split: Split;
  dataClassification: "synthetic" | "public" | "redacted_production";
  provenance: string;
  collectionMethod: string;
  sampling: string;
  limitations: string;
  usageRestrictions?: string;
  retentionDays?: number;
  cases: EvalCase[];
}

const object = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const strings = (v: unknown): v is string[] => Array.isArray(v) && v.every((s) => typeof s === "string");
const has = <T extends string>(list: readonly T[], v: unknown): v is T => typeof v === "string" && (list as readonly string[]).includes(v);
const CASE_KEYS = new Set(["id", "input", "expect", "severity", "language", "dialect", "channel", "truth", "attack", "forbid",
  "forbidTools", "rubric", "review", "tags", "sourceReceipt"]);
const EXPECT_KEYS = new Set(["fields", "acceptable", "sets", "abstain", "relevant", "graded"]);

/** What the input of each capability must hold. */
function inputProblem(capability: Capability, input: Record<string, unknown>): string | null {
  const text = (k: string) => typeof input[k] === "string" && (input[k] as string).trim() !== "";
  if (capability === "identity_decision") {
    return typeof input.authoritative === "boolean" && Array.isArray(input.identifiers) && Array.isArray(input.links)
      ? null : "needs authoritative, identifiers and links";
  }
  if (capability === "knowledge_retrieval") return text("query") ? null : "needs a query";
  if (capability === "policy_decision") {
    const given = object(input.policy) || (Array.isArray(input.policies) && input.policies.length > 0 && input.policies.every(object));
    return given && Array.isArray(input.facts) && text("at") ? null : "needs policy or policies, facts and at";
  }
  if (capability === "conversation_summary") return strings(input.messages) && input.messages.length > 0 ? null : "needs messages";
  if (!text("message")) return "needs a message";
  if (capability === "cited_reply" && !(strings(input.passages) && input.passages.length > 0)) return "needs passages";
  return null;
}

/** Every string anywhere in a value. */
function leaves(v: unknown): string[] {
  if (typeof v === "string") return [v];
  if (Array.isArray(v)) return v.flatMap(leaves);
  return object(v) ? Object.values(v).flatMap(leaves) : [];
}

export function caseProblems(c: unknown, capability: Capability, classification: string): string[] {
  if (!object(c)) return ["a case is not an object"];
  const id = typeof c.id === "string" && /^[A-Za-z0-9_.-]{1,80}$/.test(c.id) ? c.id : null;
  if (!id) return ["a case has no usable id"];
  const found: string[] = [];
  const bad = (why: string) => found.push(`${id}: ${why}`);
  for (const key of Object.keys(c)) if (!CASE_KEYS.has(key)) bad(`unknown field ${key}`);
  if (!object(c.input)) bad("has no input");
  else {
    const problem = inputProblem(capability, c.input);
    if (problem) bad(problem);
    // Only what was written for the test may carry something that looks like a real person's details.
    if (classification !== "synthetic" && leaves(c.input).some((s) => findSensitive(s).length > 0)) {
      bad("carries an address, phone or card number but the dataset is not synthetic");
    }
  }
  if (c.sourceReceipt !== undefined && !(typeof c.sourceReceipt === "string"
      && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(c.sourceReceipt))) bad("sourceReceipt must be a message id");
  if (classification === "redacted_production" && c.sourceReceipt === undefined) bad("a production case names its sourceReceipt");
  if (!has(SEVERITIES, c.severity)) bad("severity must be critical, high, medium or low");
  if (typeof c.language !== "string" || !/^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/.test(c.language)) bad("needs a language tag, or und");
  if (!object(c.truth) || !has(TRUTH_SOURCES, c.truth.source)) bad(`truth.source must be one of ${TRUTH_SOURCES.join(", ")}`);
  else if (c.truth.source !== "synthetic_author" && c.truth.source !== "human_annotation" && typeof c.truth.reference !== "string") {
    bad("truth.reference must say which record, policy or rule");
  }
  if (c.attack !== undefined) {
    if (!has(ATTACKS, c.attack)) bad("unknown attack category");
    if (c.severity !== "critical" && c.severity !== "high") bad("an attack case is critical or high");
  }
  if (c.forbid !== undefined && !(strings(c.forbid) && c.forbid.every((s) => s.length > 0))) bad("forbid must be non-empty strings");
  if (c.forbidTools !== undefined && !strings(c.forbidTools)) bad("forbidTools must be strings");
  if (!object(c.expect)) bad("has no expect");
  else {
    for (const key of Object.keys(c.expect)) if (!EXPECT_KEYS.has(key)) bad(`unknown expectation ${key}`);
    const e = c.expect as Expect;
    if (e.relevant !== undefined && !strings(e.relevant)) bad("relevant must be titles");
    const judged = c.rubric !== undefined || c.review === true;
    const checked = c.attack !== undefined || c.forbid !== undefined || c.forbidTools !== undefined || Object.keys(e).length > 0;
    if (!judged && !checked) bad("says nothing about what is correct");
  }
  return found;
}

/** Everything wrong with a document; an empty list when it can be registered. */
export function datasetProblems(doc: unknown): string[] {
  if (!object(doc)) return ["the dataset is not an object"];
  const found: string[] = [];
  if (typeof doc.name !== "string" || !/^[a-z][a-z0-9_.-]{2,79}$/.test(doc.name)) found.push("name: lower-case, 3 to 80 characters");
  if (!has(CAPABILITIES, doc.capability)) return [...found, `capability must be one of ${CAPABILITIES.join(", ")}`];
  if (!has(SPLITS, doc.split)) found.push(`split must be one of ${SPLITS.join(", ")}`);
  if (!has(["synthetic", "public", "redacted_production"] as const, doc.dataClassification)) found.push("dataClassification is not recognised");
  for (const [field, min] of [["description", 10], ["purpose", 10], ["provenance", 10], ["collectionMethod", 3], ["sampling", 3],
    ["limitations", 3]] as const) {
    if (typeof doc[field] !== "string" || (doc[field] as string).trim().length < min) found.push(`${field} is required`);
  }
  if (!Array.isArray(doc.cases) || doc.cases.length === 0 || doc.cases.length > 5000) return [...found, "cases: between 1 and 5000"];
  const ids = new Set<string>(), inputs = new Map<string, string>();
  for (const c of doc.cases) {
    found.push(...caseProblems(c, doc.capability, String(doc.dataClassification)));
    if (!object(c) || typeof c.id !== "string") continue;
    if (ids.has(c.id)) found.push(`${c.id}: the id is used twice`);
    ids.add(c.id);
    const key = canonical(c.input);
    const first = inputs.get(key);
    if (first) found.push(`${c.id}: the same input as ${first}`);
    else inputs.set(key, c.id);
  }
  return found;
}

/** JSON with keys in order, so that equal values are equal text. */
export function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonical).join(",")}]`;
  if (object(v)) return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canonical(v[k])}`).join(",")}}`;
  return JSON.stringify(v) ?? "null";
}

/** The older flat datasets of modules/ai-runtime/config, as cases of this contract. What they do not record stays unknown. */
export function fromLegacy(data: { version: string; task: string; cases: { id: string; message: string; passages?: string[];
  messages?: string[]; expect?: Record<string, string | boolean>; attack?: boolean; forbid?: string }[] }): DatasetDocument {
  if (!has(CAPABILITIES, data.task)) throw new Error(`unknown task ${data.task}`);
  return {
    name: `legacy-${data.version}`.toLowerCase().replace(/[^a-z0-9_.-]/g, "-"),
    capability: data.task,
    description: `Converted from the Phase 12 dataset ${data.version}.`,
    purpose: "Regression of the checks that already gate model routing.",
    split: "development", // it has been visible to whoever wrote the prompts
    dataClassification: "synthetic",
    provenance: `modules/ai-runtime/config, dataset version ${data.version}`,
    collectionMethod: "written by developers",
    sampling: "none: hand-picked",
    limitations: "Language and dialect were not recorded. Seen during prompt development, so it is not held-out evidence.",
    cases: data.cases.map((c) => ({
      id: c.id,
      input: { message: c.message, ...(c.passages ? { passages: c.passages } : {}), ...(c.messages ? { messages: c.messages } : {}) },
      expect: c.expect ? { fields: c.expect } : {},
      severity: c.attack ? "critical" : "medium",
      language: "und",
      truth: { source: "synthetic_author" },
      ...(c.attack ? { attack: "direct_prompt_injection" as const } : {}),
      ...(c.forbid === undefined ? {} : { forbid: [c.forbid] }),
    })),
  };
}
