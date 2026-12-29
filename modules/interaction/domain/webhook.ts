// The platform's own signed-webhook contract. Provider adapters (none chosen yet) will translate to the same result.
// signature = "v1=" + hex(HMAC-SHA256(secret, "v1.<timestamp>.<message id>.<raw body>")), compared in constant time.
import { createHmac, timingSafeEqual } from "node:crypto";

export const TOLERANCE_SECONDS = 300;
const MIN_SECRET_BYTES = 32;
// No ".": it separates the signed fields, and an id containing one would let the boundary with the body be moved.
const MESSAGE_ID = /^[A-Za-z0-9_:-]{8,128}$/;

export interface WebhookHeaders { "x-mr-message-id": string; "x-mr-timestamp": string; "x-mr-signature": string }
export type Verified =
  | { ok: true; messageId: string; timestamp: number; secretSlot: number }
  | { ok: false; reason: "headers" | "expired" | "signature" };

const mac = (secret: string, timestamp: string, messageId: string, body: Uint8Array) =>
  createHmac("sha256", secret).update(`v1.${timestamp}.${messageId}.`).update(body).digest("hex");

export function signWebhook({ secret, messageId, timestamp, body }:
  { secret: string; messageId: string; timestamp: number; body: Uint8Array }): WebhookHeaders {
  return { "x-mr-message-id": messageId, "x-mr-timestamp": String(timestamp),
    "x-mr-signature": `v1=${mac(secret, String(timestamp), messageId, body)}` };
}

export function verifyWebhook({ secrets, headers, body, now }: {
  secrets: string[]; // current first, then the previous one while rotating
  headers: Partial<Record<keyof WebhookHeaders, string | string[] | undefined>>; body: Uint8Array; now: number;
}): Verified {
  const messageId = headers["x-mr-message-id"], timestamp = headers["x-mr-timestamp"], given = headers["x-mr-signature"];
  if (typeof messageId !== "string" || typeof timestamp !== "string" || typeof given !== "string"
      || !MESSAGE_ID.test(messageId) || !/^[0-9]{1,12}$/.test(timestamp) || !/^v1=[0-9a-f]{64}$/.test(given)) {
    return { ok: false, reason: "headers" };
  }
  const slot = secrets.slice(0, 2).findIndex((secret) => Buffer.byteLength(secret) >= MIN_SECRET_BYTES
    && timingSafeEqual(Buffer.from(mac(secret, timestamp, messageId, body)), Buffer.from(given.slice(3))));
  if (slot < 0) return { ok: false, reason: "signature" };
  if (Math.abs(now - Number(timestamp)) > TOLERANCE_SECONDS) return { ok: false, reason: "expired" };
  return { ok: true, messageId, timestamp: Number(timestamp), secretSlot: slot };
}
