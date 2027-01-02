// Calls in both directions. The worker dials, hangs up and asks; the intake hears from the carrier. Every rule is in the
// database, and nothing outside is contacted inside a transaction.
import { createHash } from "node:crypto";
import { effectOf } from "../domain/providers.ts";
import { handlingFor, type Carrier } from "../domain/telephony.ts";
import { categoryOf } from "../domain/provisioning.ts";
import type { Deps, Tx } from "./store.ts";
import { EMPTY_TWIML, twilioCredential, twilioEvents, twilioGenuine, twiml } from "./twilio.ts";
import { mediaToken } from "./twilio-stream.ts";

const all = async <T>(tx: Tx, text: string, params?: unknown[]) => ((await tx.query(text, params)) as { rows: T[] }).rows;
const one = async <T>(tx: Tx, text: string, params?: unknown[]) => (await all<T>(tx, text, params))[0];

export const requestCall = async (tx: Tx, c: { requestKey: string; customerId: string; endpoint: string; purpose: string }) =>
  (await one<{ id: string }>(tx, "SELECT app.voice_request_call($1, $2, $3, $4) AS id",
    [c.requestKey, c.customerId, c.endpoint, c.purpose]))!.id;
export const endCall = async (tx: Tx, id: string, reason: string) =>
  (await one<{ state: string }>(tx, "SELECT app.voice_end_call($1, $2) AS state", [id, reason]))!;

export interface Dialler extends Deps {
  /** An adapter for a provider, made with this workspace's credential; null when there is none. */
  carrier(provider: string, secrets: string[]): Carrier | null;
  secrets(ref: string): Promise<string[]>;
  /** Where the carrier reaches the intake, without a trailing slash. Unset: nothing is dialled. */
  publicUrl: string | undefined;
  mediaUrl?: string;
  timeoutMs?: number;
}
export const statusUrl = (publicUrl: string, provider: string, configId: string, sessionId?: string) =>
  `${publicUrl}/v1/voice/${provider}/${configId}/status${sessionId ? `?ref=${sessionId}` : ""}`;

/** Where this session's audio would go, with its token; nothing when live audio cannot work. */
async function mediaFor(db: Tx, mediaUrl: string | undefined, configId: string, sessionId: string, secrets: string[]) {
  const credential = secrets.map(twilioCredential).find((c) => c !== null);
  if (!mediaUrl || !credential) return undefined;
  if (!(await one<{ ready: boolean }>(db, "SELECT app.voice_media_ready($1) AS ready", [configId]))?.ready) return undefined;
  return { url: `${mediaUrl.replace(/\/+$/, "")}/${configId}`, token: mediaToken(credential.authToken, configId, sessionId) };
}

interface Dial {
  id: string; endpoint: string; source_number: string; provider: string; config_id: string; credential_ref: string;
  correlation_id: string; forward_to: string | null;
}

/** Dials at most one waiting call of one workspace, once. The transaction must carry no person. */
export async function dispatchCall(deps: Dialler): Promise<boolean> {
  const call = await deps.inTenant((tx) => one<Dial>(tx, "SELECT * FROM app.voice_claim_dial()"));
  if (!call) return false;
  const result = (state: "placed" | "failed" | "unknown", ref: string | null, reason: string | null) =>
    deps.inTenant((tx) => tx.query("SELECT app.voice_dial_result($1, $2, $3, $4)", [call.id, state, ref, reason]));
  const found = await deps.secrets(call.credential_ref);
  const carrier = deps.carrier(call.provider, found);
  // live audio only when speech is set up and a language is qualified; otherwise the call goes where it did before
  const media = await deps.inTenant((tx) => mediaFor(tx, deps.mediaUrl, call.config_id, call.id, found));
  const handling = handlingFor({ sessionId: call.id, number: call.source_number, forwardTo: call.forward_to }, media);
  if (!carrier || !deps.publicUrl || handling.kind === "none") {
    await result("failed", null, !carrier ? "no_adapter" : !deps.publicUrl ? "no_public_address" : "no_call_handling");
    return true;
  }
  const signal = AbortSignal.timeout(deps.timeoutMs ?? 20_000);
  let ref: string;
  try {
    ({ providerRef: ref } = await carrier.place({ to: call.endpoint, from: call.source_number, handling,
      statusUrl: statusUrl(deps.publicUrl, call.provider, call.config_id, call.id) }, signal));
  } catch (error) {
    const category = categoryOf(error, signal);
    deps.log("voice.dial_failed", { provider: call.provider, code: category });
    // a lost answer may be a ringing telephone: never dialled again, left for an event or a person
    await (effectOf(category) === "unknown" ? result("unknown", null, null) : result("failed", null, category));
    return true;
  }
  await result("placed", ref, null);
  deps.log("voice.dialled", { provider: call.provider });
  return true;
}

interface Live { id: string; provider: string; provider_ref: string; credential_ref: string }

/** Hangs up what should no longer be going on, and asks about what has gone quiet. */
export async function tendCalls(deps: Dialler): Promise<number> {
  let done = 0;
  const each = async (query: string, act: (carrier: Carrier, call: Live, signal: AbortSignal) => Promise<void>) => {
    for (const call of await deps.inTenant((tx) => all<Live>(tx, query))) {
      const signal = AbortSignal.timeout(deps.timeoutMs ?? 20_000);
      try {
        const carrier = deps.carrier(call.provider, await deps.secrets(call.credential_ref));
        if (!carrier) continue;
        await act(carrier, call, signal);
        done++;
      } catch (error) { // asked again on the next round
        deps.log("voice.tend_failed", { provider: call.provider, code: categoryOf(error, signal) });
      }
    }
  };
  await each("SELECT * FROM app.voice_calls_to_end()", async (carrier, call, signal) => {
    await carrier.hangup(call.provider_ref, signal);
    await deps.inTenant((tx) => tx.query("SELECT app.voice_hung_up($1)", [call.id]));
  });
  await each("SELECT * FROM app.voice_calls_to_check()", async (carrier, call, signal) => {
    const seen = await carrier.status(call.provider_ref, signal);
    if (seen) await deps.inTenant((tx) => tx.query("SELECT app.voice_observed($1, $2, $3)", [call.id, seen.type, seen.detail]));
  });
  return done;
}

export const callingTenants = async (maintenance: Tx) => (await all<{ tenant_id: string }>(maintenance,
  `SELECT DISTINCT tenant_id FROM app.voice_session WHERE config_id IS NOT NULL
     AND (state NOT IN ('completed', 'failed', 'cancelled') OR (end_requested AND hung_up_at IS NULL)) LIMIT 200`)).map((r) => r.tenant_id);

// ---- the carrier's webhooks, on the ingress role ----------------------------------------------------------------------------
export interface Webhook {
  configId: string;
  action: "inbound" | "status";
  /** The address exactly as the carrier was given it, which is what it signs. */
  url: string;
  ref: string | null;
  form: URLSearchParams;
  signature: string | undefined;
}
export interface Answer { status: number; body: string; outcome: string }
export interface Hooks {
  ingress: Tx;
  secrets(ref: string): Promise<string[]>;
  publicUrl: string;
  mediaUrl?: string;
}

/** Nothing is read into the platform, let alone written, until the signature and the account are checked. */
export async function carrierWebhook(deps: Hooks, hook: Webhook): Promise<Answer> {
  const context = await one<{ provider: string; credential_ref: string; forward_to: string | null }>(deps.ingress,
    "SELECT * FROM app.voice_webhook_context($1)", [hook.configId]);
  // an unknown address and a wrong signature look the same from outside
  const found = context ? await deps.secrets(context.credential_ref) : [];
  if (!context || context.provider !== "twilio" || !twilioGenuine(found, hook.url, hook.form, hook.signature)) {
    return { status: 403, body: "", outcome: "bad_signature" };
  }
  const ref = hook.form.get("CallSid") ?? "";
  const address = statusUrl(deps.publicUrl, context.provider, hook.configId);
  if (!/^[A-Za-z0-9]{10,64}$/.test(ref)) return { status: 400, body: "", outcome: "malformed" };

  if (hook.action === "inbound") {
    const to = hook.form.get("To") ?? "", from = hook.form.get("From") ?? "";
    // answering is decided before the session is opened: an unhandled call must not look accepted
    const handling = handlingFor({ sessionId: "pending", number: to, forwardTo: context.forward_to },
      await mediaFor(deps.ingress, deps.mediaUrl, hook.configId, "pending", found));
    if (handling.kind === "none") {
      return { status: 200, body: twiml(handling, { statusUrl: address }), outcome: "no_call_handling" };
    }
    const opened = (await one<{ session_id: string | null; refused: string | null }>(deps.ingress,
      "SELECT * FROM app.voice_inbound($1, $2, $3, $4)", [hook.configId, ref, from, to]))!;
    if (!opened.session_id) {
      return { status: 200, outcome: opened.refused ?? "refused",
        body: twiml({ kind: "none" }, { statusUrl: address, busy: opened.refused === "capacity_allocated" }) };
    }
    const accepted = handlingFor({ sessionId: opened.session_id, number: to, forwardTo: context.forward_to },
      await mediaFor(deps.ingress, deps.mediaUrl, hook.configId, opened.session_id, found));
    return { status: 200, body: twiml(accepted, { statusUrl: address }), outcome: "accepted" };
  }

  const stream = hook.form.get("StreamSid"), streamEvent = hook.form.get("StreamEvent");
  if (stream && streamEvent) {
    await deps.ingress.query("SELECT app.voice_media_event($1, $2, $3, $4)", [hook.configId, ref, stream, streamEvent === "stream-started"]);
  }
  // stored with its effect before the carrier is told it arrived
  let outcome = "ignored";
  const sha = createHash("sha256").update(hook.form.toString()).digest("hex");
  for (const event of twilioEvents(hook.form, hook.ref)) {
    outcome = (await one<{ r: string }>(deps.ingress, "SELECT app.voice_apply_event($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) AS r",
      [hook.configId, context.provider, event.eventId, event.providerRef, event.type, event.sequence, event.occurredAt, sha,
        event.clientRef, event.detail]))!.r;
  }
  return { status: 200, body: EMPTY_TWIML, outcome };
}
