// What a decision policy is, and everything that makes one unfit to run. Data only: a policy holds no code, names no function
// and reaches nothing outside the facts it declares. Pure.

export const LAYERS = ["platform_mandatory", "platform", "jurisdiction", "tenant", "tenant_config"] as const;
export type Layer = (typeof LAYERS)[number];
export const PLATFORM_LAYERS: readonly Layer[] = ["platform_mandatory", "platform", "jurisdiction"];
export const TENANT_LAYERS: readonly Layer[] = ["jurisdiction", "tenant", "tenant_config"];

/** Where a fact came from. A policy says which of these it believes. A model's extraction is never verified by being here. */
export const AUTHORITIES = ["verified_record", "external_system", "human_verified", "derived", "customer_assertion",
  "ai_extracted"] as const;
export type Authority = (typeof AUTHORITIES)[number];

export const TYPES = ["string", "integer", "boolean", "money", "timestamp", "enum"] as const;
export type FactType = (typeof TYPES)[number];
export interface Money { amountMinor: number; currency: string }
export type Value = string | number | boolean | Money;

/** The outcomes a rule may state. The others are only ever produced by the engine. */
export const RULE_OUTCOMES = ["APPROVED_BY_POLICY", "CONDITIONALLY_ELIGIBLE", "REQUIRES_HUMAN_REVIEW",
  "REQUIRES_ADDITIONAL_EVIDENCE", "REJECTED_BY_POLICY"] as const;
export type RuleOutcome = (typeof RULE_OUTCOMES)[number];

export const OPERATORS = ["eq", "ne", "lt", "lte", "gt", "gte", "in", "within_days", "older_than_days"] as const;
export type Operator = (typeof OPERATORS)[number];

export type Expr =
  | { all: Expr[] }
  | { any: Expr[] }
  | { not: Expr }
  | { present: string }
  /** `{ fact }` as the value compares two facts of the same type, such as a refund with the amount paid. */
  | { fact: string; op: Operator; value: Value | Value[] | { fact: string } };

export interface Input { type: FactType; required: boolean; accept: Authority[]; maxAgeSeconds?: number; values?: string[] }
export interface Rule { id: string; priority: number; when: Expr; outcome: RuleOutcome; reason: string; conditions?: string[] }
export interface Context { jurisdiction?: string; channel?: string; customerClass?: string; product?: string }

export interface TestFact { name: string; value: Value; authority: Authority; observedAt: string }
export interface PolicyTest {
  id: string; at: string; context?: Context; facts: TestFact[];
  /** Written from the business requirement, not copied from what the engine said. */
  expect: { outcome: string; reasons?: string[] };
}

export interface PolicyDocument {
  key: string; name: string; description: string; category: string;
  decisionType: string; layer: Layer;
  /** Days are counted as calendar days in this zone. */
  timeZone: string;
  jurisdictions?: string[]; channels?: string[]; customerClasses?: string[]; products?: string[];
  /** Two applicable policies of one layer in one group contradict each other by definition. */
  exclusiveGroup?: string;
  inputs: Record<string, Input>;
  preconditions?: Expr;
  rules: Rule[];
  /** When no rule matches and nothing is unknown. Never an approval. */
  otherwise: { outcome: Exclude<RuleOutcome, "APPROVED_BY_POLICY" | "CONDITIONALLY_ELIGIBLE">; reason: string };
  tests: PolicyTest[];
}

export const LIMITS = { bytes: 32_000, inputs: 50, rules: 100, depth: 6, nodes: 40, list: 100, text: 200, tests: 200 } as const;

const object = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const oneOf = <T extends string>(list: readonly T[], v: unknown): v is T => typeof v === "string" && (list as readonly string[]).includes(v);
const text = (v: unknown, min: number, max: number) => typeof v === "string" && v.trim().length >= min && v.length <= max;
const NAME = /^[a-z][a-z0-9_.-]{2,79}$/;
const FACT = /^[a-z][a-z0-9_]*(\.[a-z0-9_]+){0,3}$/;
const REASON = /^[a-z][a-z0-9_]{2,59}$/;
const JURISDICTION = /^[A-Z]{2}(-[A-Z0-9]{1,3})?$/;
const INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{3})?Z$/;

/** UTC instants only, and only ones that exist: 30 February is not silently moved into March. */
export function isInstant(v: unknown): v is string {
  if (typeof v !== "string" || !INSTANT.test(v)) return false;
  const at = Date.parse(v);
  return !Number.isNaN(at) && new Date(at).toISOString().slice(0, 19) === v.slice(0, 19);
}

export const isMoney = (v: unknown): v is Money => object(v) && Object.keys(v).length === 2 && Number.isSafeInteger(v.amountMinor)
  && typeof v.currency === "string" && /^[A-Z]{3}$/.test(v.currency);

/** Whether a value is of an input's type. Numbers are whole and exact: there is no floating point in a decision. */
export function fits(input: Input, v: unknown): v is Value {
  switch (input.type) {
    case "string": return typeof v === "string" && v.length <= LIMITS.text;
    case "enum": return typeof v === "string" && (input.values ?? []).includes(v);
    case "integer": return Number.isSafeInteger(v);
    case "boolean": return typeof v === "boolean";
    case "money": return isMoney(v);
    case "timestamp": return isInstant(v);
  }
}

const ORDERED: readonly FactType[] = ["integer", "money", "timestamp"];

function exprProblems(e: unknown, inputs: Record<string, Input>, depth: number, seen: { nodes: number }): string[] {
  if (++seen.nodes > LIMITS.nodes) return ["too many conditions"];
  if (depth > LIMITS.depth) return ["conditions are nested too deeply"];
  if (!object(e)) return ["a condition is not an object"];
  const keys = Object.keys(e).sort().join(",");
  if (keys === "all" || keys === "any") {
    const list = e[keys];
    if (!Array.isArray(list) || list.length === 0 || list.length > LIMITS.list) return [`${keys} needs a list of conditions`];
    return list.flatMap((x) => exprProblems(x, inputs, depth + 1, seen));
  }
  if (keys === "not") return exprProblems(e.not, inputs, depth + 1, seen);
  if (keys === "present") {
    return typeof e.present === "string" && Object.hasOwn(inputs, e.present) ? [] : ["present names an input that is not declared"];
  }
  if (keys !== "fact,op,value") return [`a condition has unknown fields: ${keys}`];
  const input = typeof e.fact === "string" && Object.hasOwn(inputs, e.fact) ? inputs[e.fact] : undefined;
  if (!input) return [`${String(e.fact)} is not a declared input`];
  if (!oneOf(OPERATORS, e.op)) return [`${String(e.op)} is not an operator`];
  if (e.op === "within_days" || e.op === "older_than_days") {
    if (input.type !== "timestamp") return [`${e.op} needs a timestamp`];
    return Number.isSafeInteger(e.value) && (e.value as number) >= 0 && (e.value as number) <= 36_500 ? [] : [`${e.op} needs a number of days`];
  }
  if (e.op === "in") {
    if (!Array.isArray(e.value) || e.value.length === 0 || e.value.length > LIMITS.list) return ["in needs a list"];
    return e.value.every((v) => input.type !== "money" && fits(input, v)) ? [] : [`${String(e.fact)}: a listed value has the wrong type`];
  }
  if ((e.op === "lt" || e.op === "lte" || e.op === "gt" || e.op === "gte") && !ORDERED.includes(input.type)) {
    return [`${e.op} needs an ordered type, not ${input.type}`];
  }
  if (object(e.value) && typeof e.value.fact === "string") {
    const other = Object.keys(e.value).length === 1 && Object.hasOwn(inputs, e.value.fact) ? inputs[e.value.fact] : undefined;
    return other && other.type === input.type ? [] : [`${String(e.fact)}: compared with something that is not a declared ${input.type}`];
  }
  return fits(input, e.value) ? [] : [`${String(e.fact)}: compared with a value of the wrong type`];
}

function zoneExists(zone: string): boolean {
  try {
    new Intl.DateTimeFormat("en", { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

/** Everything wrong with a document; an empty list when it may run. `owner` decides which layers it may claim. */
export function documentProblems(doc: unknown, owner: "platform" | "tenant"): string[] {
  if (!object(doc)) return ["the policy is not an object"];
  if (JSON.stringify(doc).length > LIMITS.bytes) return ["the policy is too large"];
  const found: string[] = [];
  const known = ["key", "name", "description", "category", "decisionType", "layer", "timeZone", "jurisdictions", "channels",
    "customerClasses", "products", "exclusiveGroup", "inputs", "preconditions", "rules", "otherwise", "tests"];
  for (const k of Object.keys(doc)) if (!known.includes(k)) found.push(`unknown field ${k}`);
  if (typeof doc.key !== "string" || !NAME.test(doc.key)) found.push("key: lower-case, 3 to 80 characters");
  if (typeof doc.decisionType !== "string" || !NAME.test(doc.decisionType)) found.push("decisionType: lower-case, 3 to 80 characters");
  if (!text(doc.name, 3, 120) || !text(doc.description, 10, 1000) || !text(doc.category, 3, 60)) found.push("name, description and category are required");
  const layers = owner === "platform" ? PLATFORM_LAYERS : TENANT_LAYERS;
  if (!oneOf(layers, doc.layer)) found.push(`layer must be one of ${layers.join(", ")}`);
  if (typeof doc.timeZone !== "string" || !zoneExists(doc.timeZone)) found.push("timeZone must be a known zone, such as UTC or Europe/Paris");
  for (const field of ["jurisdictions", "channels", "customerClasses", "products"] as const) {
    const list = doc[field];
    if (list === undefined) continue;
    const ok = Array.isArray(list) && list.length > 0 && list.length <= LIMITS.list
      && list.every((v) => typeof v === "string" && (field === "jurisdictions" ? JURISDICTION.test(v) : text(v, 1, 60)));
    if (!ok) found.push(`${field} must be a non-empty list`);
  }
  if (doc.layer === "jurisdiction" && doc.jurisdictions === undefined) found.push("a jurisdiction policy names its jurisdictions");
  if (doc.exclusiveGroup !== undefined && !text(doc.exclusiveGroup, 3, 60)) found.push("exclusiveGroup: 3 to 60 characters");

  if (!object(doc.inputs) || Object.keys(doc.inputs).length === 0 || Object.keys(doc.inputs).length > LIMITS.inputs) {
    return [...found, `inputs: between 1 and ${LIMITS.inputs}`];
  }
  const inputs: Record<string, Input> = {};
  for (const [name, raw] of Object.entries(doc.inputs)) {
    if (!FACT.test(name) || !object(raw)) { found.push(`${name}: not a usable input`); continue; }
    const extra = Object.keys(raw).filter((k) => !["type", "required", "accept", "maxAgeSeconds", "values"].includes(k));
    if (extra.length > 0) found.push(`${name}: unknown fields ${extra.join(", ")}`);
    if (!oneOf(TYPES, raw.type) || typeof raw.required !== "boolean") found.push(`${name}: needs a type and required`);
    if (!Array.isArray(raw.accept) || raw.accept.length === 0 || !raw.accept.every((a) => oneOf(AUTHORITIES, a))) {
      found.push(`${name}: accept must list the authorities it believes`);
    }
    if (raw.maxAgeSeconds !== undefined && !(Number.isSafeInteger(raw.maxAgeSeconds) && (raw.maxAgeSeconds as number) > 0)) {
      found.push(`${name}: maxAgeSeconds must be a positive whole number`);
    }
    if (raw.type === "enum" && !(Array.isArray(raw.values) && raw.values.length > 0 && raw.values.every((v) => text(v, 1, LIMITS.text)))) {
      found.push(`${name}: an enum lists its values`);
    }
    inputs[name] = raw as unknown as Input;
  }
  if (found.length > 0) return found;

  const approves = (o: unknown) => o === "APPROVED_BY_POLICY" || o === "CONDITIONALLY_ELIGIBLE";
  if (doc.preconditions !== undefined) found.push(...exprProblems(doc.preconditions, inputs, 1, { nodes: 0 }));
  if (!Array.isArray(doc.rules) || doc.rules.length === 0 || doc.rules.length > LIMITS.rules) return [...found, `rules: between 1 and ${LIMITS.rules}`];
  const ids = new Set<string>(), priorities = new Set<number>(), conditions = new Map<string, number>();
  for (const r of doc.rules) {
    if (!object(r) || typeof r.id !== "string" || !NAME.test(r.id)) { found.push("a rule has no usable id"); continue; }
    const extra = Object.keys(r).filter((k) => !["id", "priority", "when", "outcome", "reason", "conditions"].includes(k));
    if (extra.length > 0) found.push(`${r.id}: unknown fields ${extra.join(", ")}`);
    if (ids.has(r.id)) found.push(`${r.id}: the id is used twice`);
    ids.add(r.id);
    if (!Number.isSafeInteger(r.priority)) found.push(`${r.id}: needs a whole-number priority`);
    else if (priorities.has(r.priority as number)) found.push(`${r.id}: priority ${String(r.priority)} is used twice, so precedence would be ambiguous`);
    priorities.add(r.priority as number);
    if (!oneOf(RULE_OUTCOMES, r.outcome)) found.push(`${r.id}: unknown outcome`);
    if (typeof r.reason !== "string" || !REASON.test(r.reason)) found.push(`${r.id}: reason is a code such as outside_return_window`);
    const listed = r.conditions;
    if (listed !== undefined && !(Array.isArray(listed) && listed.every((c) => typeof c === "string" && REASON.test(c)))) {
      found.push(`${r.id}: conditions are codes`);
    }
    if (r.outcome === "CONDITIONALLY_ELIGIBLE" && !(Array.isArray(listed) && listed.length > 0)) found.push(`${r.id}: state the conditions`);
    found.push(...exprProblems(r.when, inputs, 1, { nodes: 0 }).map((p) => `${r.id as string}: ${p}`));
    const same = JSON.stringify(r.when);
    conditions.set(same, (conditions.get(same) ?? 0) + 1);
  }
  if ([...conditions.values()].some((n) => n > 1)) found.push("two rules have the same condition, so one can never decide");
  const other = doc.otherwise;
  if (!object(other) || !oneOf(RULE_OUTCOMES, other.outcome) || approves(other.outcome) || typeof other.reason !== "string" || !REASON.test(other.reason)) {
    found.push("otherwise: an outcome that is not an approval, and a reason code");
  }

  if (!Array.isArray(doc.tests) || doc.tests.length === 0 || doc.tests.length > LIMITS.tests) return [...found, `tests: between 1 and ${LIMITS.tests}`];
  const tests = new Set<string>();
  for (const t of doc.tests) {
    if (!object(t) || typeof t.id !== "string" || !NAME.test(t.id)) { found.push("a test has no usable id"); continue; }
    if (tests.has(t.id)) found.push(`${t.id}: the id is used twice`);
    tests.add(t.id);
    if (!isInstant(t.at) || !Array.isArray(t.facts) || !object(t.expect) || typeof t.expect.outcome !== "string") {
      found.push(`${t.id}: needs at (a UTC instant), facts and an expected outcome`);
    }
  }
  return found;
}

/** JSON with keys in order, so that equal values are equal text. */
export function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonical).join(",")}]`;
  if (object(v)) return `{${Object.keys(v).filter((k) => v[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${canonical(v[k])}`).join(",")}}`;
  return JSON.stringify(v) ?? "null";
}
