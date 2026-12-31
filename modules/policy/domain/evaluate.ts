// The deterministic engine. Same versions, facts, context and instant give the same result: it reads no clock, no store and
// no network, orders everything it iterates, and uses whole numbers only. It decides eligibility. It authorizes nothing.
import { canonical, documentProblems, fits, isInstant, isMoney, LAYERS, type Authority, type Context, type Expr, type Input,
  type Layer, type PolicyDocument, type RuleOutcome, type Value } from "./document.ts";

export const ENGINE_VERSION = "policy-engine-1";

export type Outcome = RuleOutcome | "NOT_APPLICABLE" | "INDETERMINATE" | "POLICY_CONFLICT" | "POLICY_UNAVAILABLE" | "EVALUATION_ERROR";

/** The more restrictive of two outcomes wins, so no policy can relax another. */
const SEVERITY: Record<Outcome, number> = {
  NOT_APPLICABLE: 0, APPROVED_BY_POLICY: 1, CONDITIONALLY_ELIGIBLE: 2, REQUIRES_HUMAN_REVIEW: 3, REQUIRES_ADDITIONAL_EVIDENCE: 4,
  INDETERMINATE: 5, REJECTED_BY_POLICY: 6, POLICY_CONFLICT: 7, POLICY_UNAVAILABLE: 8, EVALUATION_ERROR: 9,
};

export interface Fact {
  name: string; value: Value; authority: Authority; source: string; sourceRef?: string; observedAt: string; expiresAt?: string;
}
export type Problem = "missing" | "unaccepted_authority" | "stale" | "conflicting";
export interface Missing { fact: string; problem: Problem }

export interface Version {
  owner: "platform" | "tenant"; key: string; version: number; sha256: string; document: PolicyDocument;
  /** Applicable now but switched off: the decision cannot be made without it. */
  suspended?: boolean;
}

export interface PolicyResult {
  owner: "platform" | "tenant"; key: string; version: number; sha256: string; layer: Layer; outcome: Outcome;
  reasons: string[]; conditions: string[]; matched: string[]; notMatched: string[]; undetermined: string[]; missing: Missing[];
  decidingRule: string | null;
}

export interface Result {
  outcome: Outcome; reasons: string[]; conditions: string[]; missing: Missing[]; conflicts: string[]; policies: PolicyResult[];
  engineVersion: string;
  /** Never. Permission to act is decided elsewhere. */
  authorizes: false;
}

export class InvalidFact extends Error {}

const FUTURE_SKEW_MS = 300_000;

interface Resolved { values: Map<string, Value>; problems: Map<string, Problem> }

/** For each declared input: the one value the policy may believe, or why there is none. */
function resolveFacts(inputs: Record<string, Input>, facts: readonly Fact[], at: number): Resolved {
  const values = new Map<string, Value>(), problems = new Map<string, Problem>();
  for (const name of Object.keys(inputs).sort()) {
    const input = inputs[name]!;
    const given = facts.filter((f) => f.name === name);
    if (given.length === 0) { problems.set(name, "missing"); continue; }
    for (const f of given) {
      if (!fits(input, f.value)) throw new InvalidFact(`${name} is not a ${input.type}`);
      if (!isInstant(f.observedAt) || (f.expiresAt !== undefined && !isInstant(f.expiresAt))) throw new InvalidFact(`${name} has no valid time`);
    }
    const accepted = given.filter((f) => input.accept.includes(f.authority));
    if (accepted.length === 0) { problems.set(name, "unaccepted_authority"); continue; }
    const fresh = accepted.filter((f) => {
      const seen = Date.parse(f.observedAt);
      if (seen > at + FUTURE_SKEW_MS) return false; // observed after the decision: not evidence for it
      if (f.expiresAt !== undefined && Date.parse(f.expiresAt) <= at) return false;
      return input.maxAgeSeconds === undefined || at - seen <= input.maxAgeSeconds * 1000;
    });
    if (fresh.length === 0) { problems.set(name, "stale"); continue; }
    if (new Set(fresh.map((f) => canonical(f.value))).size > 1) { problems.set(name, "conflicting"); continue; }
    values.set(name, fresh[0]!.value);
  }
  return { values, problems };
}

/** The calendar day of an instant in a zone, as a count of days. */
function dayIn(zone: string, instant: string): number {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" })
    .formatToParts(new Date(instant));
  const get = (type: string) => Number(parts.find((p) => p.type === type)!.value);
  return Date.UTC(get("year"), get("month") - 1, get("day")) / 86_400_000;
}

/** true, false, or null when the facts do not say. */
type Truth = boolean | null;

function compare(a: Value, b: Value): number | null {
  if (isMoney(a) && isMoney(b)) return a.currency === b.currency ? Math.sign(a.amountMinor - b.amountMinor) : null;
  if (typeof a === "number" && typeof b === "number") return Math.sign(a - b);
  if (typeof a === "string" && typeof b === "string") return Math.sign(Date.parse(a) - Date.parse(b));
  return null;
}

function truth(e: Expr, facts: Resolved, inputs: Record<string, Input>, zone: string, at: string): Truth {
  if ("all" in e) {
    const found = e.all.map((x) => truth(x, facts, inputs, zone, at));
    return found.includes(false) ? false : found.includes(null) ? null : true;
  }
  if ("any" in e) {
    const found = e.any.map((x) => truth(x, facts, inputs, zone, at));
    return found.includes(true) ? true : found.includes(null) ? null : false;
  }
  if ("not" in e) {
    const found = truth(e.not, facts, inputs, zone, at);
    return found === null ? null : !found;
  }
  if ("present" in e) {
    if (facts.values.has(e.present)) return true;
    return facts.problems.get(e.present) === "missing" ? false : null; // conflicting or stale is not the same as absent
  }
  const have = facts.values.get(e.fact);
  if (have === undefined) return null;
  const type = inputs[e.fact]!.type;
  if (e.op === "within_days" || e.op === "older_than_days") {
    const days = dayIn(zone, at) - dayIn(zone, have as string);
    if (days < 0) return null; // dated after the decision
    return e.op === "within_days" ? days <= (e.value as number) : days > (e.value as number);
  }
  if (e.op === "in") return (e.value as Value[]).some((v) => canonical(v) === canonical(have));
  const other = typeof e.value === "object" && !Array.isArray(e.value) && "fact" in e.value ? e.value.fact : undefined;
  const want = other === undefined ? e.value as Value : facts.values.get(other);
  if (want === undefined) return null;
  if (e.op === "eq" || e.op === "ne") {
    if (type === "money" && (have as { currency: string }).currency !== (want as { currency: string }).currency) return null;
    const same = type === "timestamp" ? compare(have, want) === 0 : canonical(have) === canonical(want);
    return e.op === "eq" ? same : !same;
  }
  const order = compare(have, want);
  if (order === null) return null; // another currency: not comparable, not false
  return e.op === "lt" ? order < 0 : e.op === "lte" ? order <= 0 : e.op === "gt" ? order > 0 : order >= 0;
}

const uncertain = (missing: readonly Missing[]): Outcome =>
  missing.some((m) => m.problem === "conflicting") ? "REQUIRES_HUMAN_REVIEW" : "REQUIRES_ADDITIONAL_EVIDENCE";

/** Whether the policy is about this situation: yes, no, or the context does not say. */
function applies(doc: PolicyDocument, context: Context): { truth: Truth; unknown: string[] } {
  const unknown: string[] = [];
  const pairs = [["jurisdictions", "jurisdiction"], ["channels", "channel"], ["customerClasses", "customerClass"], ["products", "product"]] as const;
  for (const [list, field] of pairs) {
    const allowed = doc[list];
    if (!allowed) continue;
    const value = context[field];
    if (value === undefined) unknown.push(`context.${field}`);
    else if (!allowed.includes(value)) return { truth: false, unknown: [] };
  }
  return { truth: unknown.length > 0 ? null : true, unknown };
}

function evaluateOne(v: Version, facts: readonly Fact[], context: Context, at: string): PolicyResult {
  const base = { owner: v.owner, key: v.key, version: v.version, sha256: v.sha256, layer: v.document.layer, reasons: [] as string[],
    conditions: [] as string[], matched: [] as string[], notMatched: [] as string[], undetermined: [] as string[],
    missing: [] as Missing[], decidingRule: null as string | null };
  if (documentProblems(v.document, v.owner).length > 0) return { ...base, outcome: "EVALUATION_ERROR", reasons: ["invalid_policy"] };
  const doc = v.document;
  const about = applies(doc, context);
  if (about.truth === false) return { ...base, outcome: "NOT_APPLICABLE" };
  if (v.suspended) return { ...base, outcome: "POLICY_UNAVAILABLE", reasons: ["policy_suspended"] };
  if (about.truth === null) {
    return { ...base, outcome: "REQUIRES_ADDITIONAL_EVIDENCE", reasons: ["context_unknown"],
      missing: about.unknown.map((fact) => ({ fact, problem: "missing" as const })) };
  }
  const resolved = resolveFacts(doc.inputs, facts, Date.parse(at));
  const problemsOf = (names: string[]) => names.filter((n) => resolved.problems.has(n)).map((fact) => ({ fact, problem: resolved.problems.get(fact)! }));
  const test = (e: Expr) => truth(e, resolved, doc.inputs, doc.timeZone, at);
  const required = Object.keys(doc.inputs).sort().filter((n) => doc.inputs[n]!.required);

  if (doc.preconditions !== undefined) {
    const holds = test(doc.preconditions);
    if (holds === false) return { ...base, outcome: "NOT_APPLICABLE" };
    if (holds === null) {
      const missing = problemsOf(Object.keys(doc.inputs).sort());
      return { ...base, outcome: uncertain(missing), reasons: ["precondition_unknown"], missing };
    }
  }

  const rules = [...doc.rules].sort((a, b) => b.priority - a.priority);
  const unknownRules: typeof rules = [];
  let winner: (typeof rules)[number] | undefined;
  for (const r of rules) {
    const found = test(r.when);
    if (found === true) { base.matched.push(r.id); winner ??= r; }
    else if (found === false) base.notMatched.push(r.id);
    else { base.undetermined.push(r.id); if (!winner) unknownRules.push(r); }
  }

  let outcome: Outcome = winner ? winner.outcome : doc.otherwise.outcome;
  let reasons = [winner ? winner.reason : doc.otherwise.reason];
  // A higher rule that might apply and would be stricter cannot be passed over. With no match, anything unknown blocks.
  const blocks = unknownRules.some((r) => !winner || SEVERITY[r.outcome] > SEVERITY[winner.outcome]);
  const unmet = problemsOf(required);
  const permissive = SEVERITY[outcome] <= SEVERITY.CONDITIONALLY_ELIGIBLE;
  let missing: Missing[] = unmet;
  if (blocks || (unmet.length > 0 && permissive)) {
    missing = problemsOf(Object.keys(doc.inputs).sort());
    outcome = uncertain(missing);
    reasons = [missing.length > 0 ? "facts_not_sufficient" : "facts_not_comparable"];
    if (missing.length === 0) outcome = "REQUIRES_HUMAN_REVIEW";
  } else if (winner) {
    base.decidingRule = winner.id;
    base.conditions = [...(winner.conditions ?? [])].sort();
  }
  return { ...base, outcome, reasons, missing };
}

const order = (a: PolicyResult, b: PolicyResult) =>
  LAYERS.indexOf(a.layer) - LAYERS.indexOf(b.layer) || a.owner.localeCompare(b.owner) || a.key.localeCompare(b.key) || a.version - b.version;

/** Every policy of one decision type that is in force, combined. */
export function evaluate(versions: readonly Version[], facts: readonly Fact[], context: Context, at: string): Result {
  const empty = { reasons: [] as string[], conditions: [] as string[], missing: [] as Missing[], conflicts: [] as string[],
    engineVersion: ENGINE_VERSION, authorizes: false as const };
  if (!isInstant(at)) throw new InvalidFact("the decision needs a valid instant");
  if (versions.length === 0) return { ...empty, outcome: "POLICY_UNAVAILABLE", reasons: ["no_policy_in_force"], policies: [] };
  const policies = versions.map((v) => evaluateOne(v, facts, context, at)).sort(order);
  const applicable = policies.filter((p) => p.outcome !== "NOT_APPLICABLE");
  if (applicable.length === 0) return { ...empty, outcome: "NOT_APPLICABLE", reasons: ["no_policy_applies"], policies };

  const groups = new Map<string, string[]>();
  for (const p of applicable) {
    const group = versions.find((v) => v.owner === p.owner && v.key === p.key)!.document.exclusiveGroup;
    if (group === undefined) continue;
    const id = `${p.layer}/${group}`;
    groups.set(id, [...(groups.get(id) ?? []), p.key]);
  }
  const conflicts = [...groups].filter(([, keys]) => keys.length > 1).map(([id, keys]) => `${id}: ${keys.join(", ")}`).sort();

  let outcome: Outcome = conflicts.length > 0 ? "POLICY_CONFLICT" : "APPROVED_BY_POLICY";
  for (const p of applicable) if (SEVERITY[p.outcome] > SEVERITY[outcome]) outcome = p.outcome;
  const decisive = applicable.filter((p) => p.outcome === outcome);
  const unique = (list: string[]) => [...new Set(list)].sort();
  const missing = [...new Map(applicable.flatMap((p) => p.missing).map((m) => [`${m.fact}/${m.problem}`, m])).values()]
    .sort((a, b) => a.fact.localeCompare(b.fact));
  return {
    ...empty, outcome, conflicts, missing, policies,
    reasons: unique([...decisive.flatMap((p) => p.reasons), ...(conflicts.length > 0 ? ["policies_conflict"] : [])]),
    // Conditions of every policy that allowed it still bind.
    conditions: SEVERITY[outcome] <= SEVERITY.CONDITIONALLY_ELIGIBLE ? unique(applicable.flatMap((p) => p.conditions)) : [],
  };
}

export interface TestResult { id: string; passed: boolean; expected: string; actual: string }
export interface TestRun { passed: boolean; results: TestResult[]; uncoveredRules: string[]; engineVersion: string }

/** A version against its own cases. Passing also means every rule decided at least one case. */
export function runPolicyTests(v: Version): TestRun {
  const decided = new Set<string>();
  const results = v.document.tests.map((t): TestResult => {
    try {
      const r = evaluate([v], t.facts.map((f) => ({ ...f, source: "test" })), t.context ?? {}, t.at);
      const rule = r.policies[0]?.decidingRule;
      if (rule) decided.add(rule);
      const reasons = t.expect.reasons === undefined || canonical([...t.expect.reasons].sort()) === canonical(r.reasons);
      return { id: t.id, passed: r.outcome === t.expect.outcome && reasons, expected: t.expect.outcome, actual: `${r.outcome} ${r.reasons.join(",")}` };
    } catch (error) {
      return { id: t.id, passed: false, expected: t.expect.outcome, actual: error instanceof InvalidFact ? "invalid fact" : "error" };
    }
  });
  const uncoveredRules = v.document.rules.map((r) => r.id).filter((id) => !decided.has(id)).sort();
  return { passed: results.every((r) => r.passed) && uncoveredRules.length === 0, results, uncoveredRules, engineVersion: ENGINE_VERSION };
}
