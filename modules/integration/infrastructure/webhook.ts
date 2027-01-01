// POST /ingest/v1/providers/<installation id>. The address only says whose secret to check against: nothing is believed
// until the provider's signature holds. Only a digest and the record's id are kept, never the body.
import { createHash } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { withTenant, type Pool } from "../../../libs/tenant-context/src/with-tenant.ts";
import { providers } from "../domain/providers.ts";
import { rows } from "./store.ts";

export const PROVIDERS = "/ingest/v1/providers/";
const PATH = /^\/ingest\/v1\/providers\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;
const MAX_BYTES = 262144;
const MAX_PER_MINUTE = 600;

export function createProviderWebhookHandler(deps: {
  ingressPool: Pool & { query(text: string, params?: unknown[]): Promise<unknown> }; mintToken(tenantId: string): string; secrets(ref: string): Promise<string[]>;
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
      const id = PATH.exec(req.url ?? "")?.[1];
      if (!id) return reply(404, "not_found");
      if (req.method !== "POST") return reply(405, "method_not_allowed");
      const chunks: Buffer[] = [];
      let size = 0;
      for await (const chunk of req) {
        size += (chunk as Buffer).length;
        if (size > MAX_BYTES) return reply(413, "too_large");
        chunks.push(chunk as Buffer);
      }
      const body = Buffer.concat(chunks);
      // the workspace comes from the installation, never from anything the sender says
      const found = (await rows<{ tenant_id: string; connector: string; webhook_secret_ref: string }>(deps.ingressPool,
        `SELECT i.tenant_id, i.connector, i.webhook_secret_ref FROM app.integration_installation i
         JOIN integration.connector c ON c.connector = i.connector AND c.version = i.version AND c.state = 'approved'
         WHERE i.id = $1 AND i.state IN ('active', 'degraded') AND i.webhook_secret_ref IS NOT NULL`, [id]))[0];
      const provider = found && providers[found.connector];
      const now = Math.floor((deps.now ?? Date.now)() / 1000);
      // unknown installation and bad signature answer the same
      if (!found || !provider || !provider.genuine(await deps.secrets(found.webhook_secret_ref), req.headers, body, now)) {
        deps.log("provider_webhook.rejected", { reason: "unauthenticated" });
        return reply(401, "unauthenticated");
      }
      let externalId: string | null = null;
      try {
        externalId = provider.hook(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(body)), req.headers).externalId;
      } catch {
        deps.log("provider_webhook.unreadable", { connector: found.connector }); // genuine but unreadable: recorded as ignored
      }
      const digest = createHash("sha256").update(body).digest("hex");
      const outcome = await withTenant(deps.ingressPool, deps.mintToken(found.tenant_id), async (tx) => {
        const recent = (await rows<{ n: number }>(tx, `SELECT count(*)::int AS n FROM app.integration_webhook
          WHERE installation_id = $1 AND received_at > now() - interval '1 minute'`, [id]))[0]!.n;
        if (recent >= MAX_PER_MINUTE) return "rate_limited";
        const stored = await rows(tx, `INSERT INTO app.integration_webhook (tenant_id, installation_id, digest, external_id, state)
          VALUES (app.current_tenant(), $1, $2, $3, $4) ON CONFLICT (tenant_id, installation_id, digest) DO NOTHING RETURNING digest`,
          [id, digest, externalId, externalId ? "received" : "ignored"]);
        return stored.length ? "accepted" : "duplicate";
      });
      reply(outcome === "accepted" ? 202 : outcome === "duplicate" ? 200 : 429, outcome);
    } catch (error) {
      deps.log("provider_webhook.failed", { code: String((error as { code?: unknown }).code ?? "error").slice(0, 20) });
      if (!res.headersSent) reply(503, "unavailable");
    } finally {
      inFlight--;
    }
  };
}
