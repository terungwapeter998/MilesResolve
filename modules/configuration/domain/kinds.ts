// The configuration kinds other than workflows: service-level targets, which Phase 20 keeps and applies, and policy
// parameters, which become a Phase 15 draft. Neither is evaluated here. Pure.
import { checkFields, finding, isObject, type Fields, type Finding } from "./schema.ts";

export interface SlaTarget {
  priority: number; firstResponseMinutes: number; resolutionMinutes: number; warningPercent: number; pauseOnCustomer: boolean;
  pauseOnExternal: boolean;
}
export const SLA_FIELDS: Fields = {
  priority: { type: "integer", min: 1, max: 4 }, firstResponseMinutes: { type: "integer", min: 1, max: 525_600 },
  resolutionMinutes: { type: "integer", min: 1, max: 525_600 }, warningPercent: { type: "integer", min: 1, max: 99, default: 80 },
  pauseOnCustomer: { type: "boolean", default: true }, pauseOnExternal: { type: "boolean", default: false },
};

export function compileSla(content: unknown): { findings: Finding[]; compiled: { targets: SlaTarget[] } | null } {
  const refuse = (f: Finding[]) => ({ findings: f, compiled: null });
  if (!isObject(content) || Object.keys(content).join() !== "targets" || !Array.isArray(content.targets) || content.targets.length === 0
    || content.targets.length > 4) {
    return refuse([finding("structure", "malformed", "Service levels are a list of one to four targets.", "Add a target.")]);
  }
  const found = content.targets.flatMap((t, i) => checkFields(SLA_FIELDS, t, { node: `target ${i + 1}` }));
  if (found.length > 0) return refuse(found);
  const targets = (content.targets as SlaTarget[]).map((t) => ({ priority: t.priority, firstResponseMinutes: t.firstResponseMinutes,
    resolutionMinutes: t.resolutionMinutes, warningPercent: t.warningPercent, pauseOnCustomer: t.pauseOnCustomer,
    pauseOnExternal: t.pauseOnExternal })).sort((a, b) => a.priority - b.priority);
  if (new Set(targets.map((t) => t.priority)).size !== targets.length) {
    found.push(finding("semantic", "priority_twice", "One priority has two targets.", "Keep one."));
  }
  for (const t of targets) {
    if (t.firstResponseMinutes > t.resolutionMinutes) {
      found.push(finding("business", "response_after_resolution", `Priority ${t.priority} must be resolved before it is first answered.`,
        "Make the first response no later than the resolution.", { node: `priority ${t.priority}` }));
    }
  }
  return found.some((f) => f.severity === "error") ? refuse(found) : { findings: found, compiled: { targets } };
}

// ---- voice settings ------------------------------------------------------------------------------------------------------------

export interface VoicePolicy {
  inbound: boolean; outbound: boolean; timeZone: string; callingHours: { from: number; to: number }; defaultLanguage: string;
  fallbackLanguages: string[]; retentionDays: number;
}

/** What a workspace allows of voice. Recording is not a setting: it cannot be switched on. */
export function compileVoice(name: string, content: unknown): { findings: Finding[]; compiled: VoicePolicy | null } {
  const bad = (code: string, message: string, fix: string) => ({ findings: [finding("structure", code, message, fix)], compiled: null });
  if (name !== "voice") return bad("voice_name", "A workspace has one voice configuration, named voice.", "Name it voice.");
  const keys = ["inbound", "outbound", "timeZone", "callingHours", "defaultLanguage", "fallbackLanguages", "retentionDays"];
  if (!isObject(content) || Object.keys(content).sort().join() !== [...keys].sort().join()) {
    return bad("malformed", `Voice settings are exactly: ${keys.join(", ")}.`, "Start from the empty configuration.");
  }
  const c = content as unknown as VoicePolicy;
  const language = (l: unknown) => typeof l === "string" && /^[a-z]{2,3}$/.test(l);
  const hour = (h: unknown) => Number.isInteger(h) && (h as number) >= 0 && (h as number) <= 24;
  if (typeof c.inbound !== "boolean" || typeof c.outbound !== "boolean") {
    return bad("malformed", "Inbound and outbound are yes or no.", "Use true or false.");
  }
  try {
    // names only: the database reads an offset such as +01:00 with the opposite sign
    if (typeof c.timeZone !== "string" || !/^[A-Za-z]/.test(c.timeZone)) throw new Error("not a zone name");
    new Intl.DateTimeFormat("en", { timeZone: c.timeZone });
  } catch { return bad("time_zone", "That is not a time zone.", "Use one such as Africa/Lagos."); }
  if (!isObject(c.callingHours) || !hour(c.callingHours.from) || !hour(c.callingHours.to) || c.callingHours.from >= c.callingHours.to) {
    return bad("calling_hours", "Calling hours are whole hours, from before to.", "For example from 9 to 18.");
  }
  if (!language(c.defaultLanguage) || !Array.isArray(c.fallbackLanguages) || c.fallbackLanguages.length > 12
    || !c.fallbackLanguages.every(language)) {
    return bad("language", "Languages are two or three letter codes; Nigerian Pidgin is pcm.", "For example en, fr, yo.");
  }
  if (!Number.isInteger(c.retentionDays) || c.retentionDays < 1 || c.retentionDays > 3650) {
    return bad("retention", "Numbers are kept between 1 and 3650 days.", "For example 90.");
  }
  return { findings: [], compiled: { inbound: c.inbound, outbound: c.outbound, timeZone: c.timeZone,
    callingHours: { from: c.callingHours.from, to: c.callingHours.to }, defaultLanguage: c.defaultLanguage,
    fallbackLanguages: [...new Set(c.fallbackLanguages)], retentionDays: c.retentionDays } };
}

// ---- policy parameters --------------------------------------------------------------------------------------------------------

/** Set by the platform, not adjustable: the most a workspace's parameters may approve without a person, in minor units. */
export const PLATFORM_AUTO_APPROVE_CEILING_MINOR = 1_000_000;

const CURRENCY = "^[A-Z]{3}$";
export const POLICY_TEMPLATES: Readonly<Record<string, { label: string; decisionType: string; fields: Fields }>> = {
  return_window: { label: "Return window", decisionType: "return.eligibility", fields: {
    windowDays: { type: "integer", min: 1, max: 365, default: 30 } } },
  refund_review_threshold: { label: "Refund review threshold", decisionType: "refund.eligibility", fields: {
    currency: { type: "text", min: 3, max: 3, pattern: CURRENCY, default: "USD" },
    autoApproveMaxMinor: { type: "integer", min: 0, max: PLATFORM_AUTO_APPROVE_CEILING_MINOR, default: 5000 } } },
};

const TEST_AT = "2026-06-15T12:00:00Z";
const daysBefore = (days: number) => new Date(Date.parse(TEST_AT) - days * 86_400_000).toISOString();

/** A Phase 15 policy document. The host checks it with Phase 15's own validator; Phase 15 then governs the draft. */
function document(name: string, template: string, p: Record<string, unknown>) {
  const head = { key: `tenant.${name}`, description: `Generated from the ${template} parameters of configuration ${name}.`,
    category: "support", decisionType: POLICY_TEMPLATES[template]!.decisionType, layer: "tenant", timeZone: "UTC" };
  const record = ["verified_record", "external_system", "human_verified"];
  if (template === "return_window") {
    const days = p.windowDays as number;
    const at = (id: string, age: number, damaged: boolean, outcome: string) => ({ id, at: TEST_AT, facts: [
      { name: "order.delivered_at", value: daysBefore(age), authority: "verified_record", observedAt: TEST_AT },
      { name: "item.damaged", value: damaged, authority: "human_verified", observedAt: TEST_AT }], expect: { outcome } });
    return { ...head, name: `Returns within ${days} days`,
      inputs: { "order.delivered_at": { type: "timestamp", required: true, accept: record },
        "item.damaged": { type: "boolean", required: true, accept: record } },
      rules: [
        { id: "damaged_goes_to_a_person", priority: 200, when: { fact: "item.damaged", op: "eq", value: true },
          outcome: "REQUIRES_HUMAN_REVIEW", reason: "damaged_item" },
        { id: "inside_the_window", priority: 100, when: { fact: "order.delivered_at", op: "within_days", value: days },
          outcome: "APPROVED_BY_POLICY", reason: "inside_return_window" }],
      otherwise: { outcome: "REJECTED_BY_POLICY", reason: "outside_return_window" },
      tests: [at("last_day", days, false, "APPROVED_BY_POLICY"), at("one_day_late", days + 1, false, "REJECTED_BY_POLICY"),
        at("damaged", 1, true, "REQUIRES_HUMAN_REVIEW")] };
  }
  const max = p.autoApproveMaxMinor as number, currency = p.currency as string;
  const amount = (id: string, amountMinor: number, outcome: string) => ({ id, at: TEST_AT, facts: [
    { name: "refund.amount", value: { amountMinor, currency }, authority: "verified_record", observedAt: TEST_AT }], expect: { outcome } });
  return { ...head, name: "Refund review threshold",
    inputs: { "refund.amount": { type: "money", required: true, accept: record } },
    rules: [
      { id: "small_refund", priority: 100, when: { fact: "refund.amount", op: "lte", value: { amountMinor: max, currency } },
        outcome: "APPROVED_BY_POLICY", reason: "within_threshold" },
      { id: "large_refund", priority: 90, when: { fact: "refund.amount", op: "gt", value: { amountMinor: max, currency } },
        outcome: "REQUIRES_HUMAN_REVIEW", reason: "above_threshold" }],
    otherwise: { outcome: "REQUIRES_HUMAN_REVIEW", reason: "unmatched_amount" },
    tests: [amount("at_threshold", max, "APPROVED_BY_POLICY"), amount("just_over", max + 1, "REQUIRES_HUMAN_REVIEW")] };
}

export function compilePolicy(name: string, content: unknown): { findings: Finding[]; compiled: { document: ReturnType<typeof document> } | null } {
  const refuse = (f: Finding[]) => ({ findings: f, compiled: null });
  if (!isObject(content) || Object.keys(content).sort().join() !== "parameters,template" || typeof content.template !== "string"
    || !Object.hasOwn(POLICY_TEMPLATES, content.template)) {
    return refuse([finding("structure", "malformed", "Choose a policy template and its parameters.", "Choose a template.")]);
  }
  const found = checkFields(POLICY_TEMPLATES[content.template]!.fields, content.parameters);
  if (found.length > 0) return refuse(found);
  return { findings: [], compiled: { document: document(name, content.template, content.parameters as Record<string, unknown>) } };
}
