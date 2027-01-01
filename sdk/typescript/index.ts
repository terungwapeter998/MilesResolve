// Client for the MilesResolve public API v1, and verification of its webhooks. Nothing is retried for you: repeat a write
// only with the same idempotency key.
import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";

export interface Case {
  id: string; reference: string; subject: string | null; state: string; priority: number;
  createdAt: string; lastActivityAt?: string; resolvedAt?: string | null; closedAt?: string | null;
}
export class ApiError extends Error {
  status: number; code: string; requestId: string | undefined;
  constructor(status: number, code: string, message: string, requestId?: string) {
    super(message); this.status = status; this.code = code; this.requestId = requestId;
  }
}

export class MilesResolve {
  #key: string; #base: string; #timeoutMs: number;
  /** baseUrl is your region's API address. */
  constructor(o: { apiKey: string; baseUrl: string; timeoutMs?: number }) {
    if (!o.baseUrl.startsWith("https://") && !/^http:\/\/(127\.0\.0\.1|localhost)[:/]/.test(o.baseUrl)) {
      throw new Error("the key is only sent over https");
    }
    this.#key = o.apiKey; this.#base = o.baseUrl.replace(/\/+$/, ""); this.#timeoutMs = o.timeoutMs ?? 15_000;
  }

  async #call<T>(method: "GET" | "POST", path: string, body?: unknown, idempotencyKey?: string, signal?: AbortSignal): Promise<T> {
    const limit = AbortSignal.timeout(this.#timeoutMs);
    const res = await fetch(this.#base + path, {
      method, redirect: "error", signal: signal ? AbortSignal.any([signal, limit]) : limit,
      headers: { authorization: `Bearer ${this.#key}`, ...(body ? { "content-type": "application/json" } : {}),
        ...(idempotencyKey ? { "idempotency-key": idempotencyKey } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const value = await res.json().catch(() => undefined) as { error?: { code: string; message: string; requestId?: string } } | undefined;
    if (!res.ok) throw new ApiError(res.status, value?.error?.code ?? "unknown", value?.error?.message ?? "request failed", value?.error?.requestId);
    return value as T;
  }

  listCases(page = 0, signal?: AbortSignal) {
    return this.#call<{ data: Case[]; nextPage: number | null }>("GET", `/v1/cases?page=${page}`, undefined, undefined, signal);
  }
  async *cases(signal?: AbortSignal): AsyncGenerator<Case> {
    for (let page: number | null = 0; page !== null;) {
      const found: { data: Case[]; nextPage: number | null } = await this.listCases(page, signal);
      yield* found.data;
      page = found.nextPage;
    }
  }
  getCase(id: string, signal?: AbortSignal) {
    return this.#call<Case>("GET", `/v1/cases/${encodeURIComponent(id)}`, undefined, undefined, signal);
  }
  createCase(subject: string, idempotencyKey: string = randomUUID()) {
    return this.#call<{ id: string }>("POST", "/v1/cases", { subject }, idempotencyKey);
  }
  addNote(caseId: string, body: string, idempotencyKey: string = randomUUID()) {
    return this.#call<{ id: string }>("POST", `/v1/cases/${encodeURIComponent(caseId)}/notes`, { body }, idempotencyKey);
  }
}

/** True when `header` (mr-signature) signs exactly this body with this secret, recently. Use the raw body as received, and
 * ignore an event id you have already handled: delivery is at least once and in no promised order. */
export function verifyWebhook(secret: string, header: string, rawBody: string, toleranceSeconds = 300,
  now = Math.floor(Date.now() / 1000)): boolean {
  const parts = header.split(",").map((p) => p.split("=", 2) as [string, string]);
  const t = Number(parts.find(([k]) => k === "t")?.[1]);
  if (!Number.isInteger(t) || Math.abs(now - t) > toleranceSeconds) return false;
  const expected = Buffer.from(createHmac("sha256", secret).update(`${t}.${rawBody}`).digest("hex"));
  return parts.some(([k, v]) => {
    const given = Buffer.from(v ?? "");
    return k === "v1" && given.length === expected.length && timingSafeEqual(given, expected);
  });
}
