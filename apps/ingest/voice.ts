// POST /v1/voice/<provider>/<configuration>/inbound | status. A carrier's webhooks. The signature covers the public address
// exactly as the carrier was given it, so that address is configured, never rebuilt from request headers.
import type { IncomingMessage, ServerResponse } from "node:http";
import { carrierWebhook, type Hooks } from "../../modules/voice/api/index.ts";

export const VOICE = "/v1/voice/";
const PATH = /^\/v1\/voice\/twilio\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/(inbound|status)(?:\?ref=([0-9a-f-]{36}))?$/;
const MAX_BYTES = 16_384;

export function createVoiceHandler(deps: Omit<Hooks, "publicUrl"> & {
  publicUrl: string | undefined;
  log(name: string, fields?: Record<string, string | number>): void;
  /** Carriers send everything from few addresses, so the allowance is per configuration. */
  allow(key: string): boolean; maxInFlight: number;
}) {
  let inFlight = 0;
  return async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const reply = (status: number, body = "") =>
      void res.writeHead(status, { "content-type": body ? "text/xml; charset=utf-8" : "text/plain", "cache-control": "no-store" }).end(body);
    inFlight++;
    try {
      const path = PATH.exec(req.url ?? "");
      if (!path || !deps.publicUrl) return reply(404);
      if (req.method !== "POST") return reply(405);
      if (inFlight > deps.maxInFlight || !deps.allow(path[1]!)) return reply(429);
      if (!(req.headers["content-type"] ?? "").startsWith("application/x-www-form-urlencoded")) return reply(415);
      const chunks: Buffer[] = [];
      let size = 0;
      for await (const chunk of req) {
        size += (chunk as Buffer).length;
        if (size > MAX_BYTES) return reply(413);
        chunks.push(chunk as Buffer);
      }
      const signature = req.headers["x-twilio-signature"];
      const answer = await carrierWebhook({ ...deps, publicUrl: deps.publicUrl }, { configId: path[1]!,
        action: path[2] as "inbound" | "status", url: `${deps.publicUrl}${req.url}`, ref: path[3] ?? null,
        form: new URLSearchParams(Buffer.concat(chunks).toString("utf8")),
        signature: typeof signature === "string" ? signature : undefined });
      deps.log("voice.webhook", { action: path[2]!, result: answer.outcome });
      reply(answer.status, answer.body);
    } catch (error) {
      // not recorded, so not acknowledged: the carrier delivers again or uses its fallback
      deps.log("voice.webhook_failed", { code: String((error as { code?: unknown }).code ?? "error").slice(0, 20) });
      if (!res.headersSent) reply(503);
    } finally {
      inFlight--;
    }
  };
}
