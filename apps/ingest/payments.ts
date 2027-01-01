// POST /payments/v1/<provider>. Files a payment provider's message against the payment it names, and nothing more: this
// public process holds no payment secret. The worker verifies the signature and asks the provider before anything changes.
import type { IncomingMessage, ServerResponse } from "node:http";
import { readEvent, type ProviderName } from "../../modules/commercial/api/index.ts";

export const PAYMENTS = "/payments/";
const PATH = /^\/payments\/v1\/(paystack|stripe)$/;
const MAX_BYTES = 65_536;

export function createPaymentHandler(deps: {
  ingressPool: { query(text: string, params?: unknown[]): Promise<unknown> };
  log(name: string, fields?: Record<string, string | number>): void;
  allow(sender: string): boolean; maxInFlight: number;
}) {
  let inFlight = 0;
  return async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const reply = (status: number, result: string) =>
      void res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" }).end(JSON.stringify({ result }));
    inFlight++;
    try {
      if (inFlight > deps.maxInFlight || !deps.allow(req.socket.remoteAddress ?? "")) return reply(429, "rate_limited");
      const provider = PATH.exec(req.url ?? "")?.[1] as ProviderName | undefined;
      if (!provider) return reply(404, "not_found");
      if (req.method !== "POST") return reply(405, "method_not_allowed");
      const chunks: Buffer[] = [];
      let size = 0;
      for await (const chunk of req) {
        size += (chunk as Buffer).length;
        if (size > MAX_BYTES) return reply(413, "too_large");
        chunks.push(chunk as Buffer);
      }
      const body = Buffer.concat(chunks);
      const signature = req.headers[provider === "paystack" ? "x-paystack-signature" : "stripe-signature"];
      const event = readEvent(provider, body);
      if (typeof signature !== "string" || signature.length > 1000 || !event) return reply(422, "invalid");
      await deps.ingressPool.query("SELECT commercial.receive_event($1, $2, $3, $4, $5)",
        [provider, event.eventId, event.paymentId, body, signature]);
      reply(202, "received"); // the same answer whether or not the payment is known
    } catch (error) {
      deps.log("payment_notice.failed", { code: String((error as { code?: unknown }).code ?? "error").slice(0, 20) });
      if (!res.headersSent) reply(503, "unavailable");
    } finally {
      inFlight--;
    }
  };
}
