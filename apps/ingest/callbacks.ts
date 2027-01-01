// POST /callbacks/v1/actions/<tenant id>/<action type>. A receiving system says what became of an action. The address only
// says whose secret to check against: nothing is believed until the signature holds, and nothing here changes an action.
// It is stored once and the worker decides what it may mean.
import type { IncomingMessage, ServerResponse } from "node:http";
import { parseCallback } from "../../modules/execution/api/index.ts";
import { verifyWebhook } from "../../modules/interaction/api/index.ts";
import { withTenant, type Pool } from "../../libs/tenant-context/src/with-tenant.ts";

export const CALLBACKS = "/callbacks/";
const PATH = /^\/callbacks\/v1\/actions\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/([a-z_]{1,40}\.[a-z_]{1,40})$/;
const MAX_BYTES = 4096;

export function createCallbackHandler(deps: {
  ingressPool: Pool; mintToken(tenantId: string): string; secrets(ref: string): Promise<string[]>;
  log(name: string, fields: Record<string, string | number>): void;
  allow(sender: string): boolean; maxInFlight: number; now?: () => number;
}) {
  let inFlight = 0;
  return async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const reply = (status: number, result: string) => {
      res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store",
        ...(status === 429 || status === 503 ? { "retry-after": "30" } : {}),
        ...(status === 413 ? { connection: "close" } : {}) }).end(JSON.stringify({ result }));
    };
    inFlight++;
    try {
      if (inFlight > deps.maxInFlight) return reply(503, "unavailable");
      if (!deps.allow(req.socket.remoteAddress ?? "")) return reply(429, "rate_limited");
      const [, tenant, operation] = PATH.exec(req.url ?? "") ?? [];
      if (!tenant || !operation) return reply(404, "not_found");
      if (req.method !== "POST") return reply(405, "method_not_allowed");
      const chunks: Buffer[] = [];
      let size = 0;
      for await (const chunk of req) {
        size += (chunk as Buffer).length;
        if (size > MAX_BYTES) return reply(413, "too_large");
        chunks.push(chunk as Buffer);
      }
      const body = Buffer.concat(chunks);
      const inTenant = <T>(work: Parameters<typeof withTenant<T>>[2]) => withTenant(deps.ingressPool, deps.mintToken(tenant), work);
      // An unknown workspace, an unknown destination and a bad signature all answer the same.
      const ref = await inTenant(async (tx) => ((await tx.query(
        `SELECT callback_secret_ref AS ref FROM app.operation_endpoint
         WHERE operation = $1 AND verify IN ('callback', 'lookup_or_callback')`, [operation])) as { rows: { ref: string }[] }).rows[0]?.ref)
        .catch(() => undefined);
      const secrets = ref ? await deps.secrets(ref) : [];
      const headers = { "x-mr-message-id": req.headers["x-mr-message-id"], "x-mr-timestamp": req.headers["x-mr-timestamp"],
        "x-mr-signature": req.headers["x-mr-signature"] };
      const checked = verifyWebhook({ secrets, headers, body, now: Math.floor((deps.now ?? Date.now)() / 1000) });
      if (!checked.ok) {
        deps.log("callback.rejected", { reason: checked.reason });
        return reply(401, "unauthenticated");
      }
      const said = parseCallback(body);
      if (!said) {
        deps.log("callback.rejected", { reason: "payload" });
        return reply(422, "invalid");
      }
      const stored = await inTenant(async (tx) => (await tx.query(
        `INSERT INTO app.operation_callback (tenant_id, operation, message_id, operation_id, result, reference)
         VALUES (app.current_tenant(), $1, $2, $3, $4, $5) ON CONFLICT (tenant_id, operation, message_id) DO NOTHING
         RETURNING message_id`, [operation, checked.messageId, said.id, said.result, said.reference])) as { rows: unknown[] });
      reply(stored.rows.length > 0 ? 202 : 200, stored.rows.length > 0 ? "accepted" : "duplicate");
    } catch (error) {
      deps.log("callback.failed", { code: String((error as { code?: unknown }).code ?? "error").slice(0, 20) });
      if (!res.headersSent) reply(503, "unavailable");
    } finally {
      inFlight--;
    }
  };
}
