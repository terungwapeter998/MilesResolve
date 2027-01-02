// What the platform does with calls. Every rule that matters is in the database; this carries requests to it, keeps
// provider calls outside transactions, and never repeats a call whose outcome it does not know.
import { createHash } from "node:crypto";
import { publish } from "../../../libs/events/src/publish.ts";
import { verifyWebhook } from "../../interaction/api/index.ts";
import { decideLanguage, type Decision, type Evidence } from "../domain/language.ts";
import { ProviderFailure, effectOf, parseEvent, type Telephony } from "../domain/providers.ts";
import type { SessionState } from "../domain/session.ts";

export interface Tx { query(text: string, params?: unknown[]): Promise<unknown> }
export interface Deps {
  inTenant<T>(work: (tx: Tx) => Promise<T>): Promise<T>;
  log(event: string, fields: Record<string, string | number>): void;
}
const all = async <T>(tx: Tx, text: string, params?: unknown[]) => ((await tx.query(text, params)) as { rows: T[] }).rows;
const one = async <T>(tx: Tx, text: string, params?: unknown[]) => (await all<T>(tx, text, params))[0];

export interface Session {
  id: string; direction: "inbound" | "outbound"; state: SessionState; version: number; provider: string;
  providerRef: string | null; assurance: string; customerId: string | null; correlationId: string; endReason: string | null;
  createdAt: string; endedAt: string | null;
}
const SESSION = `SELECT id, direction, state, state_version AS version, provider, provider_ref AS "providerRef", assurance,
  customer_id AS "customerId", correlation_id AS "correlationId", end_reason AS "endReason", created_at AS "createdAt",
  ended_at AS "endedAt" FROM app.voice_session`;

export async function session(tx: Tx, id: string): Promise<Session> {
  const found = await one<Session>(tx, `${SESSION} WHERE id = $1`, [id]);
  if (!found) throw new Error("voice: no such session");
  return found;
}
/** The number is not listed. */
export const sessions = (tx: Tx) => all<Session>(tx, `${SESSION} ORDER BY created_at DESC LIMIT 100`);

export async function move(tx: Tx, id: string, version: number, state: SessionState, reason: string | null, providerRef?: string) {
  return (await one<{ v: number }>(tx, "SELECT app.voice_move($1, $2, $3, $4, $5) AS v",
    [id, version, state, reason, providerRef ?? null]))!.v;
}

/**
 * Opens an outbound session and asks the provider to dial, once. A repeated request finds the session past "created" and
 * dials nothing. A lost answer leaves the session unknown for someone, or a provider event, to settle.
 */
export async function placeCall(deps: Deps, telephony: Telephony,
  call: { requestKey: string; customerId: string; endpoint: string }, signal: AbortSignal): Promise<Session> {
  const claimed = await deps.inTenant(async (tx) => {
    const { id } = (await one<{ id: string }>(tx, "SELECT app.voice_open_outbound($1, $2, $3, $4) AS id",
      [call.requestKey, telephony.code, call.customerId, call.endpoint]))!;
    const s = await session(tx, id);
    if (s.state !== "created") return { s, dial: false };
    // the version check makes one caller the dialler, whoever else holds the same key
    await move(tx, id, s.version, "initializing", null);
    return { s: await session(tx, id), dial: true };
  });
  if (!claimed.dial) return claimed.s;
  const { s } = claimed;
  const settle = async (state: SessionState, reason: string | null, ref?: string) => deps.inTenant(async (tx) => {
    const now = await session(tx, s.id);
    // a provider event may have moved it while we were waiting: what the provider reported stands
    if (now.state === "initializing") await move(tx, s.id, now.version, state, reason, ref);
    // placed, but someone gave up on it meanwhile and no event has claimed it: it may be ringing with no record of where
    else if (ref && !now.providerRef) deps.log("voice.dial_orphaned", { provider: telephony.code, code: now.state });
    return session(tx, s.id);
  });
  try {
    const { providerRef } = await telephony.dial({ idempotencyKey: s.id, to: call.endpoint, correlationId: s.correlationId }, signal);
    return await settle("initializing", null, providerRef);
  } catch (error) {
    const category = error instanceof ProviderFailure ? error.category : signal.aborted ? "timeout" : "connection_lost";
    deps.log("voice.dial_failed", { provider: telephony.code, code: category });
    return await settle(effectOf(category) === "unknown" ? "unknown" : "failed", effectOf(category) === "unknown" ? null : category);
  }
}

// ---- provider events, run on the ingress role ------------------------------------------------------------------------------
export type Received = "applied" | "stale" | "duplicate" | "unknown_session" | "bad_signature" | "expired" | "malformed";

/**
 * Nothing is read from the body, let alone written, until its signature and age are checked. The secrets must be those of
 * the connection named: the database looks for the call only in that connection's workspace.
 */
export async function receive(ingress: Tx, connectionId: string, provider: string,
  request: { secrets: string[]; headers: Record<string, string | string[] | undefined>; body: Uint8Array; now: number }): Promise<Received> {
  const verified = verifyWebhook(request);
  if (!verified.ok) return verified.reason === "expired" ? "expired" : "bad_signature";
  let event;
  try { event = parseEvent(JSON.parse(Buffer.from(request.body).toString("utf8"))); } catch { return "malformed"; }
  if (!event || event.eventId !== verified.messageId) return "malformed";
  return (await one<{ r: Received }>(ingress, "SELECT app.voice_apply_event($1, $2, $3, $4, $5, $6, $7, $8, $9) AS r",
    [connectionId, provider, event.eventId, event.providerRef, event.type, event.sequence, event.occurredAt,
      createHash("sha256").update(request.body).digest("hex"), event.clientRef]))!.r;
}

// ---- in a call -------------------------------------------------------------------------------------------------------------
export async function recordTurn(tx: Tx, sessionId: string, turn: { speaker: "customer" | "agent" | "human" | "system";
  language?: string; provider?: string; model?: string; agent?: string; interrupted?: boolean }) {
  return (await one<{ n: number }>(tx, "SELECT app.voice_record_turn($1, $2, $3, $4, $5, $6, $7) AS n", [sessionId, turn.speaker,
    turn.language ?? null, turn.provider ?? null, turn.model ?? null, turn.agent ?? null, turn.interrupted ?? false]))!.n;
}

/** Decides from the evidence and what is qualified now, and records the decision with that evidence. */
export async function chooseLanguage(tx: Tx, sessionId: string, evidence: Evidence[], fallback?: string[], overrides?: number):
  Promise<Decision & { seq: number }> {
  const offerable = new Set((await all<{ language: string }>(tx, "SELECT language FROM app.voice_offerable_languages()"))
    .map((r) => r.language));
  const decision = decideLanguage(evidence, offerable, fallback);
  const { n } = (await one<{ n: number }>(tx, "SELECT app.voice_record_language($1, $2, $3, $4, $5, $6, $7) AS n", [sessionId,
    decision.language, decision.outcome, decision.source, JSON.stringify(evidence.slice(0, 40)), decision.reason, overrides ?? null]))!;
  return { ...decision, seq: n };
}

export async function handover(tx: Tx, sessionId: string, step: "request" | "accept" | "complete" | "fail", reason: string, queue?: string) {
  return (await one<{ id: string }>(tx, "SELECT app.voice_handover_step($1, $2, $3, $4) AS id", [sessionId, step, reason, queue ?? null]))!.id;
}

/**
 * A business action coming out of a call goes through the platform's own operation pipeline, given here by the host; the
 * link is made in the same transaction, so a refused link means no operation either.
 */
export async function submitOperation(tx: Tx, sessionId: string, request: (tx: Tx) => Promise<{ id: string }>) {
  await session(tx, sessionId);
  const made = await request(tx);
  await tx.query("SELECT app.voice_link_operation($1, $2)", [sessionId, made.id]);
  return made;
}

export async function saveCampaign(tx: Tx, c: { name: string; purpose: string; id?: string; status?: "suspended" | "closed" | "draft" }) {
  return (await one<{ id: string }>(tx, "SELECT app.voice_campaign_save($1, $2, $3, $4) AS id",
    [c.name, c.purpose, c.id ?? null, c.status ?? null]))!.id;
}

// ---- background ------------------------------------------------------------------------------------------------------------
/** One workspace's changed sessions, as events. States passed through between two runs are in the ledger, not here. */
export async function announce(tx: Tx): Promise<number> {
  const changed = await all<{ id: string; version: number; direction: string; state: string; correlation_id: string }>(tx,
    "SELECT * FROM app.voice_unannounced()");
  for (const s of changed) {
    await publish(tx, { type: "voice.session_changed", version: 1, aggregateType: "voice_session", aggregateId: s.id,
      aggregateVersion: s.version, correlationId: s.correlation_id, data: { sessionId: s.id, direction: s.direction, state: s.state } });
  }
  return changed.length;
}

export const unannouncedTenants = async (maintenance: Tx) => (await all<{ tenant_id: string }>(maintenance,
  "SELECT DISTINCT tenant_id FROM app.voice_session WHERE announced < state_version LIMIT 200")).map((r) => r.tenant_id);

export const sweep = async (maintenance: Tx, quietMinutes?: number) =>
  (await one<{ n: number }>(maintenance, "SELECT app.voice_sweep(coalesce($1, 240)) AS n", [quietMinutes ?? null]))!.n;

/** Counts across workspaces for metrics: no names, numbers or people. */
export const voiceStats = (maintenance: Tx) => all<{ direction: string; state: string; n: number }>(maintenance,
  "SELECT direction, state, count(*)::int AS n FROM app.voice_session GROUP BY direction, state");
