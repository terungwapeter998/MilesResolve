// The only entry point (FF-01). Phase 22: connectors. Read and receive only; acting on a provider stays with the action gateway.
export { catalogue, installations, detail, install, configure, transition, requestSync, cancelSync, proposeMapping,
  decideMapping, integrationStats, Refused, type Config, type Tx } from "../infrastructure/store.ts";
export { runIntegration, integrationWorkspaces, type RunnerDeps } from "../infrastructure/runner.ts";
export { createProviderWebhookHandler, PROVIDERS } from "../infrastructure/webhook.ts";
