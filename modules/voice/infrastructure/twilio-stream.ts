// Twilio's media stream messages, and the token that says a stream belongs to a call the platform set up. Written from
// Twilio's documentation, never run against Twilio.
import { createHmac, timingSafeEqual } from "node:crypto";

export type StreamMessage =
  | { event: "start"; streamRef: string; callRef: string; accountSid: string; sessionId: string; token: string }
  | { event: "media"; sequence: number; audio: Buffer }
  | { event: "mark"; name: string }
  | { event: "stop" }
  | { event: "ignored" };

const ID = /^[A-Za-z0-9]{10,64}$/;

/** Null for anything malformed. Nothing here is trusted until the token and the database agree. */
export function parseStream(text: string): StreamMessage | null {
  let v: Record<string, any>;
  try { v = JSON.parse(text) as Record<string, any>; } catch { return null; }
  if (v?.event === "media") {
    const payload = v.media?.payload;
    if (typeof payload !== "string" || payload.length > 8000 || !/^[A-Za-z0-9+/]*={0,2}$/.test(payload)) return null;
    if (v.media.track !== undefined && v.media.track !== "inbound") return { event: "ignored" };
    return { event: "media", sequence: Number(v.sequenceNumber) || 0, audio: Buffer.from(payload, "base64") };
  }
  if (v?.event === "mark") return typeof v.mark?.name === "string" ? { event: "mark", name: v.mark.name.slice(0, 40) } : null;
  if (v?.event === "stop") return { event: "stop" };
  if (v?.event === "connected" || v?.event === "dtmf") return { event: "ignored" };
  if (v?.event !== "start") return null;
  const s = v.start, f = s?.mediaFormat, p = s?.customParameters;
  if (f?.encoding !== "audio/x-mulaw" || Number(f.sampleRate) !== 8000 || Number(f.channels) !== 1) return null;
  if (!ID.test(s.streamSid ?? "") || !ID.test(s.callSid ?? "") || typeof s.accountSid !== "string"
      || typeof p?.sessionId !== "string" || !/^[0-9a-f-]{36}$/.test(p.sessionId) || typeof p.token !== "string") return null;
  return { event: "start", streamRef: s.streamSid, callRef: s.callSid, accountSid: s.accountSid, sessionId: p.sessionId, token: p.token };
}

export const playMessage = (streamRef: string, mulaw: Uint8Array) =>
  JSON.stringify({ event: "media", streamSid: streamRef, media: { payload: Buffer.from(mulaw).toString("base64") } });
export const markMessage = (streamRef: string, name: string) => JSON.stringify({ event: "mark", streamSid: streamRef, mark: { name } });
export const clearMessage = (streamRef: string) => JSON.stringify({ event: "clear", streamSid: streamRef });

const TOKEN_SECONDS = 600;
const sign = (secret: string, configId: string, sessionId: string, until: number) =>
  createHmac("sha256", secret).update(`voice-media|${configId}|${sessionId}|${until}`).digest("base64url");

/** Put in the stream's parameters, over TLS, for the carrier to hand back. Bound to one session and one configuration. */
export function mediaToken(secret: string, configId: string, sessionId: string, now = Date.now()): string {
  const until = Math.floor(now / 1000) + TOKEN_SECONDS;
  return `${until}.${sign(secret, configId, sessionId, until)}`;
}
export function mediaTokenValid(secrets: string[], configId: string, sessionId: string, token: string, now = Date.now()): boolean {
  const [until, mac] = token.split(".");
  if (!mac || !/^\d{9,11}$/.test(until ?? "") || Number(until) < now / 1000) return false;
  const given = Buffer.from(mac);
  return secrets.some((secret) => {
    const expected = Buffer.from(sign(secret, configId, sessionId, Number(until)));
    return expected.length === given.length && timingSafeEqual(expected, given);
  });
}
