// Turning a provider's record into ours, and a failed call into what to do next.
import { createHash } from "node:crypto";
import { FIELDS, type Field, type Manifest } from "./connector.ts";

export interface Mapped {
  externalId: string; name: string | null; email: string | null; phone: string | null; updatedAt: string | null;
  /** Names, not values, of what the provider sent that the mapping does not take. */
  unmapped: string[];
  sha256: string;
}

const at = (record: unknown, path: string): unknown => path.split(".").reduce<unknown>(
  (v, key) => (typeof v === "object" && v !== null && Object.hasOwn(v, key) ? (v as Record<string, unknown>)[key] : undefined), record);
// eslint-disable-next-line no-control-regex
const clean = (v: unknown, max: number) => (typeof v === "string" || typeof v === "number"
  ? String(v).replace(/[\u0000-\u001f\u007f]+/g, " ").trim().slice(0, max) || null : null);
const time = (v: unknown) => {
  const ms = typeof v === "number" ? v * 1000 : typeof v === "string" ? Date.parse(v) : NaN; // numbers are epoch seconds
  return Number.isFinite(ms) && ms > 0 && ms < 4e12 ? new Date(ms).toISOString() : null;
};

/** Null when the record has no usable identifier: it is counted as rejected, never invented. */
export function mapRecord(record: unknown, rules: Manifest["mapping"]): Mapped | null {
  if (typeof record !== "object" || record === null || Array.isArray(record)) return null;
  const join = (field: Field, max: number) =>
    rules[field] ? clean(rules[field].map((p) => clean(at(record, p), max)).filter(Boolean).join(" "), max) : null;
  const externalId = join("externalId", 100);
  if (!externalId || !/^[A-Za-z0-9_-]{1,100}$/.test(externalId)) return null;
  const email = join("email", 254);
  const taken = new Set(FIELDS.flatMap((f) => rules[f] ?? []).map((p) => p.split(".")[0]!));
  const mapped = { externalId, name: join("name", 200), email: email && /^[^\s@]+@[^\s@]+$/.test(email) ? email.toLowerCase() : null,
    phone: join("phone", 40), updatedAt: rules.updatedAt?.[0] ? time(at(record, rules.updatedAt[0])) : null };
  return { ...mapped, unmapped: Object.keys(record).filter((k) => !taken.has(k) && /^[A-Za-z0-9_]{1,60}$/.test(k)).sort().slice(0, 60),
    sha256: createHash("sha256").update(JSON.stringify(mapped)).digest("hex") };
}

export type Fault = "authentication" | "permission" | "not_found" | "rate_limited" | "provider_error" | "timeout" | "network"
  | "blocked_address" | "invalid_response" | "no_credential";

/** What a call's result means. Null: it worked. */
export function faultOf(answer: { status: number } | { error: "not_sent" | "no_answer"; code: string }): Fault | null {
  if ("error" in answer) {
    return answer.code === "blocked_address" ? "blocked_address" : answer.error === "no_answer" ? "timeout" : "network";
  }
  const s = answer.status;
  if (s >= 200 && s < 300) return null;
  if (s === 401) return "authentication";
  if (s === 403) return "permission";
  if (s === 404) return "not_found";
  if (s === 429) return "rate_limited";
  return s >= 500 ? "provider_error" : "invalid_response"; // a redirect or other refusal is not an answer
}

/** Worth asking again without anybody changing anything. These are reads, so asking twice does no harm. */
export const retryable = (f: Fault) => f === "rate_limited" || f === "provider_error" || f === "timeout" || f === "network";

export const MAX_ATTEMPTS = 6;

/** Exponential with full jitter, at least what the provider asked for, at most an hour. */
export function backoffSeconds(attempt: number, retryAfter: string | undefined, random = Math.random()): number {
  const asked = /^\d{1,5}$/.test(retryAfter ?? "") ? Number(retryAfter) : 0;
  const own = Math.ceil(random * Math.min(3600, 30 * 2 ** Math.max(0, attempt - 1)));
  return Math.min(3600, Math.max(asked, own, 5));
}
