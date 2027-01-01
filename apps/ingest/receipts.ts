// POST /receipts/v1/<connection id>. A gateway says a reply was delivered, read or failed, signed as its messages are.
// Body: {"operationId": "<the idempotency key it received>", "status": "delivered" | "read" | "failed"}.
import type { IncomingMessage, ServerResponse } from "node:http";
import { recordDeliveryReport, REPORTS } from "../../modules/continuity/api/index.ts";
import { verifyWebhook } from "../../modules/interaction/api/index.ts";
import { withTenant, type Pool } from "../../libs/tenant-context/src/with-tenant.ts";

export const RECEIPTS = "/receipts/";
const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const PATH = new RegExp(`^/receipts/v1/(${UUID})$`);
const MAX_BYTES = 1024;

export function createReceiptHandler(deps: {
  ingressPool: Pool & { query(text: string, params?: unknown[]): Promise<unknown> };
  mintToken(tenant: string): string; secrets(ref: string): Promise<string[]>;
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
      const connectionId = PATH.exec(req.url ?? "")?.[1];
      if (!connectionId) return reply(404, "not_found");
      if (req.method !== "POST") return reply(405, "method_not_allowed");
      const chunks: Buffer[] = [];
      let size = 0;
      for await (const chunk of req) {
        size += (chunk as Buffer).length;
        if (size > MAX_BYTES) return reply(413, "too_large");
        chunks.push(chunk as Buffer);
      }
      const body = Buffer.concat(chunks);
      const connection = ((await deps.ingressPool.query(
        "SELECT tenant_id, secret_ref, max_per_minute FROM app.inbound_connection WHERE id = $1 AND state = 'active' AND channel <> 'webchat'",
        [connectionId])) as { rows: { tenant_id: string; secret_ref: string; max_per_minute: number }[] }).rows[0];
      const headers = { "x-mr-message-id": req.headers["x-mr-message-id"], "x-mr-timestamp": req.headers["x-mr-timestamp"],
        "x-mr-signature": req.headers["x-mr-signature"] };
      const checked = verifyWebhook({ secrets: connection ? await deps.secrets(connection.secret_ref) : [], headers, body,
        now: Math.floor(Date.now() / 1000) });
      if (!connection || !checked.ok) return reply(401, "unauthenticated");
      let said: { operationId?: unknown; status?: unknown };
      try { said = JSON.parse(body.toString("utf8")) ?? {}; } catch { return reply(422, "invalid"); }
      if (typeof said.operationId !== "string" || !new RegExp(`^${UUID}$`).test(said.operationId)
          || !(REPORTS as readonly unknown[]).includes(said.status)) return reply(422, "invalid");
      const outcome = await withTenant(deps.ingressPool, deps.mintToken(connection.tenant_id), (tx) => recordDeliveryReport(tx,
        { connectionId, operationId: said.operationId as string, status: said.status as string, maxPerMinute: connection.max_per_minute }));
      reply(outcome === "accepted" ? 202 : outcome === "duplicate" ? 200 : 429, outcome);
    } catch (error) {
      deps.log("receipt.failed", { code: String((error as { code?: unknown }).code ?? "error").slice(0, 20) });
      if (!res.headersSent) reply(503, "unavailable");
    } finally {
      inFlight--;
    }
  };
}
