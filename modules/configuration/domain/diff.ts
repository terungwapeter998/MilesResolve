// What changed between two versions, in terms of the thing configured rather than lines of JSON. Moving a node on the
// canvas is not a change. Pure.
import { isObject } from "./schema.ts";

export interface Change { what: string; kind: "added" | "removed" | "changed"; before?: unknown; after?: unknown; sensitive: boolean }

const same = (a: unknown, b: unknown): boolean => {
  if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((x, i) => same(x, b[i]));
  if (!isObject(a)) return a === b;
  return isObject(b) && Object.keys(a).length === Object.keys(b).length && Object.keys(a).every((k) => same(a[k], b[k]));
};

/** Settings whose change alters who must agree, what is done outside the platform, or how much is allowed unasked. */
const SENSITIVE = /approval|approvals|action|operation|compensate|autoApprove|decisionType|onTimeout|when|windowDays/i;

/** Named things: nodes by id, connections by where they leave from, targets by priority, tests by id, the rest by key. */
function parts(content: unknown): Map<string, { value: unknown; sensitive: boolean }> {
  const out = new Map<string, { value: unknown; sensitive: boolean }>();
  if (!isObject(content)) return out;
  const list = (v: unknown) => (Array.isArray(v) ? v.filter(isObject) : []);
  for (const [key, value] of Object.entries(content)) {
    if (key === "nodes") {
      for (const n of list(value)) {
        const risky = n.type === "action" || n.type === "approval";
        out.set(`step ${String(n.id)}`, { value: n.type, sensitive: risky });
        for (const [k, v] of Object.entries(isObject(n.config) ? n.config : {})) {
          out.set(`step ${String(n.id)}: ${k}`, { value: v, sensitive: risky || SENSITIVE.test(k) });
        }
      }
    } else if (key === "edges") {
      for (const e of list(value)) out.set(`connection ${String(e.from)} ${String(e.port)}`, { value: e.to, sensitive: true });
    } else if (key === "tests") {
      for (const t of list(value)) out.set(`test ${String(t.id)}`, { value: { answers: t.answers, expect: t.expect }, sensitive: false });
    } else if (key === "targets") {
      for (const t of list(value)) {
        for (const [k, v] of Object.entries(t)) if (k !== "priority") out.set(`priority ${String(t.priority)}: ${k}`, { value: v, sensitive: false });
      }
    } else if (key === "parameters" && isObject(value)) {
      for (const [k, v] of Object.entries(value)) out.set(`parameter ${k}`, { value: v, sensitive: true });
    } else {
      out.set(key, { value, sensitive: key === "start" || key === "template" });
    }
  }
  return out;
}

export function semanticDiff(before: unknown, after: unknown): Change[] {
  const a = parts(before), b = parts(after);
  const changes: Change[] = [];
  for (const [what, old] of a) {
    const now = b.get(what);
    if (!now) changes.push({ what, kind: "removed", before: old.value, sensitive: old.sensitive });
    else if (!same(old.value, now.value)) changes.push({ what, kind: "changed", before: old.value, after: now.value, sensitive: old.sensitive || now.sensitive });
  }
  for (const [what, now] of b) if (!a.has(what)) changes.push({ what, kind: "added", after: now.value, sensitive: now.sensitive });
  return changes.sort((x, y) => Number(y.sensitive) - Number(x.sensitive) || x.what.localeCompare(y.what));
}
