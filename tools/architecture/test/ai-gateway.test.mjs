// Models are reached through the gateway and nowhere else (INV-030). The dependency checker already keeps modules from
// importing each other; this covers what it cannot see: a provider called by address, and an adapter built by another host.
// It reads source text, so an address assembled at run time would get past it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative, resolve, dirname, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const sources = ["apps", "modules", "libs"].flatMap((top) => readdirSync(join(root, top), { recursive: true })
  .map((f) => join(top, String(f)))
  .filter((f) => /\.(ts|js|mjs)$/.test(f) && !/(^|[\\/])(test|node_modules)[\\/]/.test(f)));
const using = (pattern) => sources.filter((f) => pattern.test(readFileSync(join(root, f), "utf8"))).map((f) => f.split(sep).join("/")).sort();

test("only the adapters name a provider's address", () => {
  assert.ok(sources.length > 20);
  assert.deepEqual(using(/api\.openai\.com|api\.anthropic\.com|googleapis\.com|bedrock[\w-]*\.amazonaws|openai\.azure\.com/),
    ["modules/ai-runtime/adapters/providers.ts"]);
});

test("only the worker and the operator tools build a provider", () => {
  assert.deepEqual(using(/\bcreateProvider\b/), ["apps/ai-admin/cli.ts", "apps/eval-admin/cli.ts", "apps/worker/ai.ts",
    "modules/ai-runtime/adapters/providers.ts", "modules/ai-runtime/api/index.ts"]);
});
