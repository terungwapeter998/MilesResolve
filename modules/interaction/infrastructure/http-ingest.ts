// POST /ingest/v1/webhooks/<connection id>. Responses say only what the sender needs; they never echo content or errors.
import type { IncomingMessage, ServerResponse } from "node:http";
import type { IngestOutcome, IngestRequest } from "../application/ingest.ts";

const PATH = /^\/ingest\/v1\/webhooks\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;
const STATUS: Record<IngestOutcome["kind"], number> = {
  accepted: 202, quarantined: 202, duplicate: 200, conflict: 409, unauthenticated: 401, rate_limited: 429, unsupported: 415, unavailable: 503,
};

export function createIngestHandler({ ingest, maxBytes = 262144, log = () => {}, allow = () => true, maxInFlight = Infinity }: {
  ingest(request: IngestRequest): Promise<IngestOutcome>;
  maxBytes?: number;
  log?(name: string, fields: Record<string, string | number>): void;
  allow?(sender: string): boolean; // called with the peer address, never a forwarded header
  maxInFlight?: number;
}) {
  let inFlight = 0;
  return async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const reply = (status: number, body: Record<string, string>) => {
      res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store",
        ...(status === 429 || status === 503 ? { "retry-after": "30" } : {}),
        ...(status === 413 ? { connection: "close" } : {}) }).end(JSON.stringify(body));
    };
    inFlight++;
    try {
      if (inFlight > maxInFlight) return reply(503, { error: "unavailable" });
      if (!allow(req.socket.remoteAddress ?? "")) {
        log("ingest.rejected", { reason: "sender_rate" });
        return reply(429, { result: "rate_limited" });
      }
      const connectionId = PATH.exec(req.url ?? "")?.[1];
      if (!connectionId) return reply(404, { error: "not_found" });
      if (req.method !== "POST") return reply(405, { error: "method_not_allowed" });
      const contentType = (req.headers["content-type"] ?? "").split(";")[0]!.trim().toLowerCase();
      if (contentType !== "application/json" && contentType !== "message/rfc822") return reply(415, { error: "unsupported_media_type" });
      const chunks: Buffer[] = [];
      let size = 0;
      for await (const chunk of req) {
        size += (chunk as Buffer).length;
        if (size > maxBytes) return reply(413, { error: "too_large" });
        chunks.push(chunk as Buffer);
      }
      const outcome = await ingest({ connectionId, headers: req.headers, body: Buffer.concat(chunks), contentType });
      reply(STATUS[outcome.kind], { result: outcome.kind, ...("receiptId" in outcome ? { receiptId: outcome.receiptId } : {}) });
    } catch (error) {
      log("ingest.failed", { code: String((error as { code?: unknown }).code ?? "error").slice(0, 20) });
      if (!res.headersSent) reply(503, { error: "unavailable" });
    } finally {
      inFlight--;
    }
  };
}
