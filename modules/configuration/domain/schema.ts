// The typed field schema of everything a tenant may configure. One description is used three ways: the server validates
// against it, the browser draws its forms from it, and an unknown field is refused. Data only, no expressions, no code. Pure.

export const SCHEMA_VERSION = 1;
export const VALIDATOR_VERSION = "config-validator-1";

/** What exists right now in the subsystems a configuration may refer to. Gathered by the host, never taken from a caller. */
export interface Catalog {
  operations: { operation: string; active: boolean }[];
  decisionTypes: string[]; // those with a published Phase 15 policy
  eventTypes: string[];
}

export type Source = "operations" | "decisionTypes" | "eventTypes";
export type Field =
  | { type: "integer"; min: number; max: number; optional?: boolean; default?: number }
  | { type: "boolean"; optional?: boolean; default?: boolean }
  | { type: "text"; min: number; max: number; pattern?: string; optional?: boolean; default?: string }
  | { type: "choice"; choices: readonly string[]; optional?: boolean; default?: string }
  | { type: "reference"; source: Source; optional?: boolean; default?: string }
  | { type: "list"; max: number; min: number; pattern?: string; optional?: boolean; default?: string[] };
export type Fields = Readonly<Record<string, Field>>;

export interface Finding {
  code: string; severity: "error" | "warning"; level: "structure" | "semantic" | "dependency" | "security" | "runtime" | "business" | "resource" | "test";
  message: string; remedy: string; node?: string; field?: string;
}
export const finding = (level: Finding["level"], code: string, message: string, remedy: string, at: { node?: string; field?: string } = {},
  severity: Finding["severity"] = "error"): Finding => ({ level, code, severity, message, remedy, ...at });

export const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

const SIGNAL = "^[a-z][a-z0-9_]{1,59}$";
const minutes = (fallback: number): Field => ({ type: "integer", min: 1, max: 43_200, default: fallback });
const onTimeout: Field = { type: "choice", choices: ["fail", "continue"], default: "fail" };
const decisionType: Field = { type: "reference", source: "decisionTypes" };

export interface NodeType {
  version: 1; label: string; category: "human" | "control" | "decision" | "integration" | "signal";
  /** Which subsystem carries the step out. This platform only writes the definition. */
  executedBy: string;
  ports: readonly { name: "next" | "matched" | "declined"; required: boolean }[];
  fields: Fields;
}

const next = { name: "next", required: true } as const;

/** Exactly the step kinds Phase 17 runs. There is no node for anything that no runtime carries out. */
export const NODES: Readonly<Record<string, NodeType>> = {
  action: { version: 1, label: "External action", category: "integration", executedBy: "Phase 18 operation runner", ports: [next],
    fields: { operation: { type: "reference", source: "operations" }, compensate: { type: "reference", source: "operations", optional: true } } },
  approval: { version: 1, label: "Human approval", category: "human", executedBy: "Phase 17, approvers hold action.approve", ports: [next],
    fields: { approvals: { type: "integer", min: 1, max: 5, default: 1 }, expiresMinutes: minutes(1440) } },
  task: { version: 1, label: "Human task", category: "human", executedBy: "Phase 17 task",
    ports: [next, { name: "declined", required: false }],
    fields: { title: { type: "text", min: 3, max: 200 }, timeoutMinutes: minutes(1440), onTimeout } },
  wait: { version: 1, label: "Wait", category: "control", executedBy: "Phase 17 timer", ports: [next], fields: { minutes: minutes(60) } },
  decision: { version: 1, label: "Policy gate", category: "decision", executedBy: "Phase 15 decision, read by Phase 17", ports: [next],
    fields: { decisionType, timeoutMinutes: minutes(1440) } },
  branch: { version: 1, label: "Policy branch", category: "decision", executedBy: "Phase 15 decision, read by Phase 17",
    ports: [next, { name: "matched", required: true }],
    fields: { decisionType, when: { type: "choice", choices: ["approved", "rejected"], default: "rejected" }, timeoutMinutes: minutes(1440) } },
  signal: { version: 1, label: "Wait for signal", category: "signal", executedBy: "Phase 17 signal", ports: [next],
    fields: { signal: { type: "text", min: 2, max: 60, pattern: SIGNAL }, timeoutMinutes: minutes(1440), onTimeout } },
  event: { version: 1, label: "Wait for business event", category: "signal", executedBy: "Phase 8 event, matched by Phase 17", ports: [next],
    fields: { eventType: { type: "reference", source: "eventTypes" }, timeoutMinutes: minutes(1440), onTimeout } },
  parallel: { version: 1, label: "Parallel tasks and signals", category: "control", executedBy: "Phase 17", ports: [next],
    fields: { tasks: { type: "list", min: 0, max: 8, default: [] }, signals: { type: "list", min: 0, max: 8, pattern: SIGNAL, default: [] },
      timeoutMinutes: minutes(1440), onTimeout } },
  end: { version: 1, label: "End", category: "control", executedBy: "Phase 17", ports: [], fields: {} },
};

/** Every fault of one object against its fields, unknown fields included. */
export function checkFields(fields: Fields, value: unknown, at: { node?: string } = {}): Finding[] {
  if (!isObject(value)) return [finding("structure", "not_an_object", "The settings are not an object.", "Send an object.", at)];
  const found: Finding[] = [];
  for (const name of Object.keys(value)) {
    if (!Object.hasOwn(fields, name)) {
      found.push(finding("structure", "unknown_field", `Unknown setting ${name.slice(0, 60)}.`, "Remove it.", { ...at, field: name.slice(0, 60) }));
    }
  }
  for (const [name, field] of Object.entries(fields)) {
    const v = value[name], where = { ...at, field: name };
    if (v === undefined || v === null || v === "") {
      if (!field.optional) found.push(finding("structure", "missing_field", `${name} is required.`, "Fill it in.", where));
      continue;
    }
    const bad = (expected: string) => found.push(finding("structure", "invalid_field", `${name} must be ${expected}.`, "Correct the value.", where));
    const matches = (s: unknown, pattern: string | undefined) => typeof s === "string" && (!pattern || new RegExp(pattern).test(s));
    switch (field.type) {
      case "integer":
        if (!Number.isSafeInteger(v) || (v as number) < field.min || (v as number) > field.max) bad(`a whole number from ${field.min} to ${field.max}`);
        break;
      case "boolean":
        if (typeof v !== "boolean") bad("yes or no");
        break;
      case "text":
        if (!matches(v, field.pattern) || (v as string).trim().length < field.min || (v as string).length > field.max) {
          bad(`text of ${field.min} to ${field.max} characters${field.pattern ? " in lower case, digits and _" : ""}`);
        }
        break;
      case "choice":
        if (!field.choices.includes(v as string)) bad(`one of ${field.choices.join(", ")}`);
        break;
      case "reference":
        if (typeof v !== "string" || v.length > 80) bad("a name");
        break;
      case "list":
        if (!Array.isArray(v) || v.length < field.min || v.length > field.max
          || !v.every((x) => matches(x, field.pattern) && (x as string).trim().length >= 2 && (x as string).length <= 200)) {
          bad(`a list of up to ${field.max} entries${field.pattern ? " in lower case, digits and _" : " of 2 to 200 characters"}`);
        }
        break;
    }
  }
  return found;
}

/** References against what exists now. Asked again at publication, so a withdrawn dependency stops it. */
export function checkReferences(fields: Fields, value: Record<string, unknown>, catalog: Catalog, at: { node?: string } = {}): Finding[] {
  const found: Finding[] = [];
  for (const [name, field] of Object.entries(fields)) {
    const v = value[name];
    if (field.type !== "reference" || typeof v !== "string" || v === "") continue;
    const where = { ...at, field: name };
    if (field.source === "operations") {
      const op = catalog.operations.find((o) => o.operation === v);
      if (!op) found.push(finding("dependency", "unknown_operation", `There is no operation ${v}.`, "Choose a registered operation.", where));
      else if (!op.active) found.push(finding("dependency", "operation_disabled", `The operation ${v} is switched off.`, "Ask an operator to enable it, or remove the step.", where));
    } else if (!catalog[field.source].includes(v)) {
      const what = field.source === "decisionTypes" ? "published decision policy for" : "event type";
      found.push(finding("dependency", field.source === "decisionTypes" ? "no_published_policy" : "unknown_event",
        `There is no ${what} ${v}.`, field.source === "decisionTypes" ? "Publish a policy for it in Policies first." : "Choose a registered event.", where));
    }
  }
  return found;
}
