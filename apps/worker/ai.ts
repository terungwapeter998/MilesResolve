// The worker's side of AI work: which tenants have something queued, and running it. Off unless a provider key is configured.
import { readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import type pg from "pg";
import { withTenant, type Pool } from "../../libs/tenant-context/src/with-tenant.ts";
import { createBreaker, createProvider, ProviderError, runNext, type Provider, type ProviderName } from "../../modules/ai-runtime/api/index.ts";
import { record } from "../../modules/interpretation/api/index.ts";
import { citable } from "../../modules/knowledge/api/index.ts";
import { textFor } from "../../modules/interaction/api/index.ts";
import { announceEnd, runAgent } from "./agent.ts";

/**
 * The key is read for each request, so replacing the file rotates or revokes it without a restart. A missing or malformed key
 * fails that request as an authentication error, which is never retried. The first read is at start, so a bad file stops the
 * process then.
 */
export function rotatingProvider(name: ProviderName, file: string, fetchFn?: typeof fetch): Provider {
  const first = createProvider(name, readFileSync(file, "utf8").trim(), fetchFn);
  return {
    name, capabilities: first.capabilities,
    async generate(request, signal) {
      let provider: Provider;
      try {
        provider = createProvider(name, (await readFile(file, "utf8")).trim(), fetchFn);
      } catch {
        throw new ProviderError("authentication");
      }
      return provider.generate(request, signal);
    },
  };
}

export function configuredProviders(): Map<ProviderName, Provider> {
  const providers = new Map<ProviderName, Provider>();
  for (const name of ["openai", "anthropic", "gemini"] as const) {
    const file = process.env[`MR_AI_${name.toUpperCase()}_KEY_FILE`];
    if (file) providers.set(name, rotatingProvider(name, file));
  }
  return providers;
}

export function createAiRunner(deps: { appPool: Pool; contentPool: Pool; maintenance: pg.Pool; mintToken: (tenant: string, principal?: string) => string;
  providers: Map<ProviderName, Provider>; log: (name: string, fields?: Record<string, string | number>) => void }) {
  const breaker = createBreaker();
  /** At most one task per tenant in a pass, so one tenant's backlog cannot hold back the others. */
  // A pass of twenty model calls can outlast the watchdog, so it says it is alive before each, and stops between them when asked.
  return async function pass(beat: () => void = () => {}, signal?: AbortSignal): Promise<number> {
    const { rows } = await deps.maintenance.query<{ tenant_id: string }>(
      `SELECT tenant_id FROM app.ai_task WHERE status = 'queued' OR (status = 'running' AND started_at < now() - interval '10 minutes')
       GROUP BY tenant_id ORDER BY min(created_at) LIMIT 20`);
    let done = 0;
    for (const { tenant_id: tenant } of rows) {
      if (signal?.aborted) break;
      beat();
      try {
        if (await runNext({
          inTenant: (work) => withTenant(deps.appPool, deps.mintToken(tenant), work),
          content: (receiptId) => withTenant(deps.contentPool, deps.mintToken(tenant), (tx) => textFor(tx, receiptId)),
          providers: deps.providers, breaker, log: deps.log, sinks: { interpret: record }, references: { cited_reply: citable },
          streaming: process.env.MR_AI_STREAMING === "on", // off unless set; see deploy/README.md
          agent: (run) => runAgent(run, (work) => withTenant(deps.appPool, deps.mintToken(tenant), work),
            (work) => withTenant(deps.appPool, deps.mintToken(tenant, run.requestedBy), work), deps.log),
          agentEnded: (tx, end) => announceEnd(tx, end, deps.log),
        })) done++;
      } catch (error) {
        deps.log("ai.run_failed", { code: String((error as { code?: unknown }).code ?? "error").slice(0, 20) });
      }
    }
    return done;
  };
}
