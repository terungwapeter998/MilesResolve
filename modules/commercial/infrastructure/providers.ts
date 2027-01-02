// Payment providers behind one shape. Written from the providers' published interfaces and NOT run against either, including
// their sandboxes. Nothing a provider sends is believed by itself: the worker verifies the signature and then asks.
import { createHmac, timingSafeEqual } from "node:crypto";
import { exchange } from "../../../libs/transport/src/https.ts";

export type ProviderName = "paystack" | "stripe";
export interface Checkout { reference: string; amountMinor: bigint; currency: string; email: string; description: string; returnUrl: string }
export type Started = { outcome: "started"; providerRef: string; url: string } | { outcome: "refused" | "unknown" };
export type Status = { outcome: "paid"; amountMinor: bigint; currency: string } | { outcome: "waiting" | "failed" | "unknown" };
export interface Provider {
  start(c: Checkout): Promise<Started>;
  status(providerRef: string): Promise<Status>;
}
type Send = typeof exchange;

const json = (body: Uint8Array | undefined): any => {
  try { return body ? JSON.parse(Buffer.from(body).toString("utf8")) : undefined; } catch { return undefined; }
};
const equal = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
const hmac = (algorithm: "sha256" | "sha512", secret: string, data: Buffer | string) => createHmac(algorithm, secret).update(data).digest("hex");
const https = (v: unknown): v is string => typeof v === "string" && v.startsWith("https://") && v.length <= 2000;

/** Paystack signs the body with the account's secret key; Stripe signs `time.body` with the webhook secret. */
export function verifySignature(provider: ProviderName, secrets: readonly string[], body: Buffer, signature: string,
  receivedAt: number): boolean {
  if (provider === "paystack") return secrets.some((s) => equal(hmac("sha512", s, body), signature));
  const parts = signature.split(",").map((p) => p.split("=", 2));
  const time = parts.find(([k]) => k === "t")?.[1];
  if (!time || !/^\d{1,12}$/.test(time) || Math.abs(receivedAt - Number(time)) > 300) return false;
  return secrets.some((s) => {
    const want = hmac("sha256", s, `${time}.${body.toString("utf8")}`);
    return parts.some(([k, v]) => k === "v1" && v !== undefined && equal(want, v));
  });
}

/** Which of our payments a message speaks about, and the provider's id for the message. Read before verification, so it
 * chooses only where the message is filed. */
export function readEvent(provider: ProviderName, body: Buffer): { eventId: string; paymentId: string } | undefined {
  const b = json(body);
  const paymentId = provider === "paystack" ? b?.data?.reference : b?.data?.object?.client_reference_id;
  const eventId = provider === "paystack" ? `${b?.event}:${b?.data?.id}` : b?.id;
  return typeof paymentId === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(paymentId)
    && typeof eventId === "string" ? { eventId, paymentId } : undefined;
}

const LIMIT = 262_144;

export function paystack(key: string, send: Send = exchange): Provider {
  const headers = { authorization: `Bearer ${key}`, "content-type": "application/json" };
  return {
    async start(c) {
      const answer = await send({ method: "POST", url: "https://api.paystack.co/transaction/initialize", headers, readLimit: LIMIT,
        body: Buffer.from(JSON.stringify({ email: c.email, amount: c.amountMinor.toString(), currency: c.currency,
          reference: c.reference, callback_url: c.returnUrl })) });
      if ("error" in answer) return { outcome: answer.error === "not_sent" ? "refused" : "unknown" };
      const data = json(answer.body)?.data;
      if (answer.status === 200 && https(data?.authorization_url)) return { outcome: "started", providerRef: c.reference, url: data.authorization_url };
      return { outcome: answer.status >= 400 && answer.status < 500 ? "refused" : "unknown" };
    },
    async status(ref) {
      const answer = await send({ method: "GET", url: `https://api.paystack.co/transaction/verify/${encodeURIComponent(ref)}`, headers, readLimit: LIMIT });
      if ("error" in answer || answer.status !== 200) return { outcome: "unknown" };
      const data = json(answer.body)?.data;
      if (data?.status === "success" && Number.isSafeInteger(data.amount) && typeof data.currency === "string") {
        return { outcome: "paid", amountMinor: BigInt(data.amount), currency: data.currency };
      }
      // "abandoned" is a checkout nobody has finished yet: its page still takes money, so a second one must not be opened
      return { outcome: data?.status === "failed" ? "failed" : data?.status ? "waiting" : "unknown" };
    },
  };
}

export function stripe(key: string, send: Send = exchange): Provider {
  const headers = { authorization: `Bearer ${key}` };
  return {
    async start(c) {
      const form = new URLSearchParams({ mode: "payment", client_reference_id: c.reference, customer_email: c.email,
        success_url: c.returnUrl, cancel_url: c.returnUrl, "line_items[0][quantity]": "1",
        "line_items[0][price_data][currency]": c.currency.toLowerCase(), "line_items[0][price_data][unit_amount]": c.amountMinor.toString(),
        "line_items[0][price_data][product_data][name]": c.description });
      // the same key returns the same session, so asking again after a lost answer cannot make a second one
      const answer = await send({ method: "POST", url: "https://api.stripe.com/v1/checkout/sessions", readLimit: LIMIT,
        headers: { ...headers, "content-type": "application/x-www-form-urlencoded", "idempotency-key": c.reference },
        body: Buffer.from(form.toString()) });
      if ("error" in answer) return { outcome: answer.error === "not_sent" ? "refused" : "unknown" };
      const session = json(answer.body);
      if (answer.status === 200 && typeof session?.id === "string" && https(session.url)) {
        return { outcome: "started", providerRef: session.id, url: session.url };
      }
      return { outcome: answer.status >= 400 && answer.status < 500 ? "refused" : "unknown" };
    },
    async status(ref) {
      const answer = await send({ method: "GET", url: `https://api.stripe.com/v1/checkout/sessions/${encodeURIComponent(ref)}`, headers, readLimit: LIMIT });
      if ("error" in answer || answer.status !== 200) return { outcome: "unknown" };
      const s = json(answer.body);
      if (s?.payment_status === "paid" && Number.isSafeInteger(s.amount_total) && typeof s.currency === "string") {
        return { outcome: "paid", amountMinor: BigInt(s.amount_total), currency: s.currency.toUpperCase() };
      }
      return { outcome: s?.status === "expired" ? "failed" : s?.status ? "waiting" : "unknown" };
    },
  };
}

export const PROVIDER_FACTORIES = { paystack, stripe } as const;
