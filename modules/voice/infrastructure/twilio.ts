// The Twilio adapter: the only file that knows Twilio's shapes. Written from Twilio's documentation and its validator
// source, and never run against Twilio. Buying and releasing numbers are deliberately unsupported: both cost money or lose
// a number, and neither has been authorised. Webhook addresses on a number are set in Twilio's console.
import { createHmac, timingSafeEqual } from "node:crypto";
import { ProviderFailure, type ProviderEvent } from "../domain/providers.ts";
import type { ResourceProvider } from "../domain/provisioning.ts";
import { E164, type CallHandling, type Carrier, type Observed } from "../domain/telephony.ts";

export interface TwilioCredential { accountSid: string; authToken: string; apiKeySid?: string; apiKeySecret?: string }
type Fetch = typeof fetch;

/** The secret file holds JSON. Returns null for anything else; the text is never echoed. */
export function twilioCredential(secret: string | undefined): TwilioCredential | null {
  try {
    const v = JSON.parse(secret ?? "") as TwilioCredential;
    return /^AC[0-9a-fA-F]{32}$/.test(v.accountSid) && typeof v.authToken === "string" && v.authToken.length >= 16 ? v : null;
  } catch { return null; }
}

async function call(credential: TwilioCredential, path: string, signal: AbortSignal, send: Fetch,
  form?: URLSearchParams): Promise<Record<string, unknown>> {
  const user = credential.apiKeySid ?? credential.accountSid, password = credential.apiKeySecret ?? credential.authToken;
  let response: Response;
  try {
    response = await send(`https://api.twilio.com/2010-04-01/Accounts/${credential.accountSid}${path}`, {
      method: form ? "POST" : "GET", signal, redirect: "error",
      headers: { authorization: `Basic ${Buffer.from(`${user}:${password}`).toString("base64")}` }, ...(form ? { body: form } : {}) });
  } catch (error) {
    const code = (error as { cause?: { code?: string } }).cause?.code;
    // only a connection that was never made is certainly not a call
    throw new ProviderFailure(code === "ENOTFOUND" || code === "ECONNREFUSED" ? "not_sent" : signal.aborted ? "timeout" : "connection_lost");
  }
  if (response.status === 401 || response.status === 403) throw new ProviderFailure("authentication");
  if (response.status === 429) throw new ProviderFailure("rate_limited");
  if (response.status >= 500) throw new ProviderFailure("server_error");
  if (!response.ok) throw new ProviderFailure("rejected");
  try { return await response.json() as Record<string, unknown>; } catch { throw new ProviderFailure("malformed_response"); }
}

const xml = (v: string) => v.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** What Twilio is told to do with an answered call. An incoming call nobody can handle is rejected without being answered. */
export function twiml(handling: CallHandling, options: { statusUrl: string; busy?: boolean }): string {
  const body = handling.kind === "stream"
    ? `<Connect><Stream url="${xml(handling.media.url)}" statusCallback="${xml(options.statusUrl)}">`
      + `<Parameter name="sessionId" value="${xml(handling.media.sessionId)}"/>`
      + `<Parameter name="token" value="${xml(handling.media.token)}"/></Stream></Connect>`
      // Twilio goes on to the next instruction only once the audio connection is closed from this side
      + (handling.then ? `<Dial callerId="${xml(handling.then.callerId)}" timeout="30">${xml(handling.then.to)}</Dial>` : "")
    : handling.kind === "forward"
      ? `<Dial callerId="${xml(handling.callerId)}" answerOnBridge="true" timeout="30" action="${xml(options.statusUrl)}">${xml(handling.to)}</Dial>`
      : `<Reject reason="${options.busy ? "busy" : "rejected"}"/>`;
  return `<?xml version="1.0" encoding="UTF-8"?><Response>${body}</Response>`;
}
export const EMPTY_TWIML = '<?xml version="1.0" encoding="UTF-8"?><Response/>';

// "queued" and "initiated" say nothing the platform does not already know
const STATUSES: Record<string, Observed | undefined> = {
  ringing: { type: "ringing", detail: null }, "in-progress": { type: "answered", detail: null },
  completed: { type: "ended", detail: null }, busy: { type: "failed", detail: "busy" },
  "no-answer": { type: "failed", detail: "no_answer" }, failed: { type: "failed", detail: null },
  canceled: { type: "failed", detail: "cancelled" },
};
const SID = /^[A-Za-z0-9]{10,64}$/;

export function twilioCarrier(credential: TwilioCredential, send: Fetch = fetch): Carrier {
  const path = (ref: string) => {
    if (!SID.test(ref)) throw new ProviderFailure("rejected");
    return `/Calls/${ref}.json`;
  };
  const place: Carrier["place"] = async ({ to, from, statusUrl, handling }, signal) => {
    if (handling.kind === "none") throw new ProviderFailure("rejected");
    const form = new URLSearchParams({ To: to, From: from, Twiml: twiml(handling, { statusUrl }), StatusCallback: statusUrl,
      StatusCallbackMethod: "POST", Timeout: "30" });
    for (const event of ["initiated", "ringing", "answered", "completed"]) form.append("StatusCallbackEvent", event);
    const made = await call(credential, "/Calls.json", signal, send, form);
    if (typeof made.sid !== "string" || !SID.test(made.sid)) throw new ProviderFailure("malformed_response");
    return { providerRef: made.sid };
  };
  return {
    code: "twilio",
    place,
    dial: async () => { throw new ProviderFailure("rejected"); }, // a call needs a source number and a handling: use place
    async hangup(ref, signal) {
      const now = await call(credential, path(ref), signal, send);
      if (["completed", "busy", "failed", "no-answer", "canceled"].includes(String(now.status))) return;
      const status = now.status === "queued" || now.status === "ringing" ? "canceled" : "completed";
      await call(credential, path(ref), signal, send, new URLSearchParams({ Status: status }));
    },
    status: async (ref, signal) => STATUSES[String((await call(credential, path(ref), signal, send)).status)] ?? null,
  };
}

export function twilioResources(send: Fetch = fetch): ResourceProvider {
  const credentialOf = (secrets: string[]) => {
    const found = twilioCredential(secrets[0]);
    if (!found) throw new ProviderFailure("authentication");
    return found;
  };
  const unsupported = async (): Promise<never> => { throw new ProviderFailure("rejected"); };
  return {
    code: "twilio",
    async checkCredential(secrets, signal) {
      try {
        await call(credentialOf(secrets), "/IncomingPhoneNumbers.json?PageSize=1", signal, send);
        return "valid";
      } catch (error) {
        return error instanceof ProviderFailure && error.category === "authentication" ? "authentication_failed" : "unreachable";
      }
    },
    async inspect(externalRef, secrets, signal) {
      if (!E164.test(externalRef)) throw new ProviderFailure("rejected"); // only numbers can be verified
      const found = await call(credentialOf(secrets), `/IncomingPhoneNumbers.json?PhoneNumber=${encodeURIComponent(externalRef)}`, signal, send);
      const list = found.incoming_phone_numbers;
      if (!Array.isArray(list)) throw new ProviderFailure("malformed_response");
      return list.some((n) => (n as { phone_number?: unknown }).phone_number === externalRef) ? "present" : "absent";
    },
    create: unsupported, release: unsupported,
    find: async () => null,
  };
}

// ---- webhooks ---------------------------------------------------------------------------------------------------------------
/** HMAC-SHA1 over the address exactly as configured, then every form field in name order, keyed with the auth token. */
export function twilioSignature(authToken: string, url: string, form: URLSearchParams): string {
  const signed = [...new Set(form.keys())].sort()
    .reduce((all, name) => all + [...new Set(form.getAll(name))].sort().map((value) => name + value).join(""), url);
  return createHmac("sha1", authToken).update(Buffer.from(signed, "utf8")).digest("base64");
}
/** True only for a correct signature by a current or previous token, from the account the credential names. */
export function twilioGenuine(secrets: string[], url: string, form: URLSearchParams, signature: string | undefined): boolean {
  const given = Buffer.from(signature ?? "");
  return secrets.some((secret) => {
    const credential = twilioCredential(secret);
    if (!credential || form.get("AccountSid") !== credential.accountSid) return false;
    const expected = Buffer.from(twilioSignature(credential.authToken, url, form));
    return expected.length === given.length && timingSafeEqual(expected, given);
  });
}

/**
 * A call's status as the platform's event, or null when there is nothing to apply. Twilio signs no timestamp and gives no
 * event id, so a replay is recognised by the same call reporting the same thing twice.
 */
export function twilioEvents(form: URLSearchParams, clientRef: string | null, now = new Date()): (ProviderEvent & { detail: string | null })[] {
  const sid = form.get("CallSid") ?? "";
  if (!SID.test(sid)) return [];
  const dialled = form.get("DialCallStatus"), stream = form.get("StreamEvent");
  const answered: Observed = { type: "answered", detail: null }, ended: Observed = { type: "ended", detail: null };
  // Nothing follows a finished stream or forwarded leg in the instructions given, so the call ends with it. The number's own
  // status address may also say so; the second report changes nothing.
  let observed: (Observed | undefined)[];
  if (stream) observed = [stream === "stream-started" ? answered : stream === "stream-stopped" ? ended : { type: "failed", detail: "media" }];
  else if (dialled) {
    observed = dialled === "completed" || dialled === "answered" ? [answered, ended]
      : [{ type: "failed", detail: STATUSES[dialled]?.detail ?? null }];
  } else observed = [STATUSES[form.get("CallStatus") ?? ""]];
  const sequence = /^\d{1,9}$/.test(form.get("SequenceNumber") ?? "") ? Number(form.get("SequenceNumber")) : null;
  const at = Date.parse(form.get("Timestamp") ?? "");
  return observed.filter((o): o is Observed => o !== undefined).map((o) => ({
    eventId: `${sid}:${o.type}:${o.detail ?? "-"}`, providerRef: sid, type: o.type, detail: o.detail,
    sequence: dialled || stream ? null : sequence, occurredAt: (Number.isNaN(at) ? now : new Date(at)).toISOString(), clientRef }));
}
