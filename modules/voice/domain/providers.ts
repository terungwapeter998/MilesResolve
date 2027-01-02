// The platform's own view of outside providers. Nothing here knows a vendor; an adapter translates into these shapes.

export const CATEGORIES = ["telephony", "realtime_speech", "speech_to_text", "text_to_speech", "language_identification",
  "reasoning"] as const;
export type Category = (typeof CATEGORIES)[number];

export interface Capabilities {
  streaming: boolean;
  interruption: boolean;
  languages: string[];                    // what the provider claims; qualification is separate
  maxSessionSeconds: number | null;
  requestsPerSecond: number | null;
  costMicrosPerMinute: number | null;
  latencyMs: number | null;               // measured, or null
  limitations: string[];
}

/** A declaration is checked, not trusted. Returns what is wrong with it. */
export function declarationProblems(value: unknown): string[] {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return ["not an object"];
  const v = value as Record<string, unknown>;
  const count = (x: unknown) => x === null || (Number.isInteger(x) && (x as number) >= 0);
  const strings = (x: unknown) => Array.isArray(x) && x.every((s) => typeof s === "string");
  const rules: Record<keyof Capabilities, (x: unknown) => boolean> = {
    streaming: (x) => typeof x === "boolean", interruption: (x) => typeof x === "boolean",
    languages: (x) => strings(x) && (x as string[]).every((l) => /^[a-z]{2,3}$/.test(l)),
    maxSessionSeconds: count, requestsPerSecond: count, costMicrosPerMinute: count, latencyMs: count, limitations: strings,
  };
  return [...Object.entries(rules).filter(([k, ok]) => !ok(v[k])).map(([k]) => `${k} is missing or wrong`),
    ...Object.keys(v).filter((k) => !(k in rules)).map((k) => `${k} is not a known capability`)];
}

// ---- failures ---------------------------------------------------------------------------------------------------------------
/** not_sent: nothing reached the provider. rejected, rate_limited, overloaded, authentication: it said it did not take it. */
export type FailureCategory = "not_sent" | "rejected" | "rate_limited" | "overloaded" | "authentication"
  | "timeout" | "connection_lost" | "server_error" | "malformed_response";

export class ProviderFailure extends Error {
  category: FailureCategory;
  constructor(category: FailureCategory) {
    super(`voice provider: ${category}`); // never the provider's own words
    this.category = category;
  }
}

/** A lost answer is not a "no": the request may have been carried out. */
export const effectOf = (c: FailureCategory): "none" | "unknown" =>
  ["timeout", "connection_lost", "server_error", "malformed_response"].includes(c) ? "unknown" : "none";
export const retrySafe = (c: FailureCategory) => c === "not_sent" || c === "rate_limited" || c === "overloaded";
/** Another provider may be tried only when the first certainly did nothing and the refusal is not about the request itself. */
export const failoverAllowed = (c: FailureCategory) => effectOf(c) === "none" && c !== "rejected";

// ---- routing ----------------------------------------------------------------------------------------------------------------
export interface Candidate {
  code: string;
  category: Category;
  state: "disabled" | "enabled" | "suspended";
  health: "unknown" | "healthy" | "degraded" | "down";
  regions: readonly string[];
  capabilities: Capabilities;
}
export interface Need {
  category: Category;
  region: string;
  language?: string;
  streaming?: boolean;
  interruption?: boolean;
  /** Providers qualified for the language; when given, a claim of support is not enough. */
  qualified?: ReadonlySet<string>;
}

/** Every candidate is either ranked or excluded with its reason, so that a routing choice can be explained. */
export function route(candidates: readonly Candidate[], need: Need): { ranked: Candidate[]; excluded: Record<string, string> } {
  const excluded: Record<string, string> = {};
  const why = (c: Candidate): string | null => {
    if (c.category !== need.category) return "category";
    if (c.state !== "enabled") return c.state;
    if (c.health === "down") return "down";
    if (!c.regions.includes(need.region)) return "region";
    if (declarationProblems(c.capabilities).length > 0) return "declaration";
    if (need.streaming && !c.capabilities.streaming) return "streaming";
    if (need.interruption && !c.capabilities.interruption) return "interruption";
    if (need.language && !c.capabilities.languages.includes(need.language)) return "language";
    if (need.qualified && !need.qualified.has(c.code)) return "not_qualified";
    return null;
  };
  const eligible = candidates.filter((c) => {
    const reason = why(c);
    if (reason) excluded[c.code] = reason;
    return !reason;
  });
  const health = { healthy: 0, unknown: 1, degraded: 2, down: 3 };
  const known = (n: number | null) => n ?? Number.MAX_SAFE_INTEGER; // an unmeasured figure is not a good one
  const ranked = [...eligible].sort((a, b) => health[a.health] - health[b.health]
    || known(a.capabilities.latencyMs) - known(b.capabilities.latencyMs)
    || known(a.capabilities.costMicrosPerMinute) - known(b.capabilities.costMicrosPerMinute)
    || a.code.localeCompare(b.code));
  return { ranked, excluded };
}

// ---- ports ------------------------------------------------------------------------------------------------------------------
export const EVENT_TYPES = ["ringing", "answered", "media_started", "media_lost", "media_resumed", "transfer_started",
  "transfer_completed", "transfer_failed", "ended", "failed"] as const;
export type EventType = (typeof EVENT_TYPES)[number];

/** A provider's event after its signature was checked and its shape translated. */
export interface ProviderEvent {
  eventId: string;
  providerRef: string;
  type: EventType;
  sequence: number | null;
  occurredAt: string;
  /** The dial's idempotency key, echoed back: how a call whose dial answer was lost is found again. */
  clientRef: string | null;
}

export interface Telephony {
  readonly code: string;
  /** The same key must never produce a second call. */
  dial(request: { idempotencyKey: string; to: string; correlationId: string }, signal: AbortSignal): Promise<{ providerRef: string }>;
  hangup(providerRef: string, signal: AbortSignal): Promise<void>;
}

// Speech ports (Phase 4). A transcript belongs to one turn: partial text may be revised, final text never is.
export interface Transcript {
  turn: string;
  text: string;
  final: boolean;
  /** What the provider heard it as, when it says. */
  language: string | null;
}
export interface SpeechSession {
  /** 16-bit mono PCM at 8 kHz. Returns false when the audio was dropped because the provider is not keeping up. */
  push(frame: Int16Array): boolean;
  /** The speaker paused: finish this turn. */
  commit(): void;
  /** A hint for what comes next. */
  language(code: string): void;
  close(): void;
}
export interface SpeechToText {
  readonly code: string;
  readonly model: string;
  open(options: { language: string | null }, on: { transcript(t: Transcript): void; failed(category: FailureCategory): void }): SpeechSession;
}
export interface TextToSpeech {
  readonly code: string;
  readonly model: string;
  /** 16-bit mono PCM at 24 kHz, as it is made. Stops when the signal aborts. */
  synthesise(text: string, options: { language: string }, signal: AbortSignal): AsyncIterable<Int16Array>;
}
export interface LanguageIdentification {
  readonly code: string;
  identify(audio: AsyncIterable<Uint8Array>, signal: AbortSignal): Promise<{ language: string; confidence: number }[]>;
}

const REF = /^[A-Za-z0-9._:-]{4,128}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** Null when the payload is not a well-formed event. The tenant is never read from it. */
export function parseEvent(value: unknown): ProviderEvent | null {
  const v = value as Partial<ProviderEvent> | null;
  if (typeof v !== "object" || v === null || typeof v.eventId !== "string" || typeof v.providerRef !== "string"
      || !REF.test(v.eventId) || !REF.test(v.providerRef) || !(EVENT_TYPES as readonly string[]).includes(v.type ?? "")
      || !(v.sequence === null || (Number.isSafeInteger(v.sequence) && v.sequence! >= 0))
      || typeof v.occurredAt !== "string" || Number.isNaN(Date.parse(v.occurredAt))) return null;
  const clientRef = typeof v.clientRef === "string" && UUID.test(v.clientRef) ? v.clientRef : null;
  return { eventId: v.eventId, providerRef: v.providerRef, type: v.type as EventType, sequence: v.sequence!,
    occurredAt: v.occurredAt, clientRef };
}
