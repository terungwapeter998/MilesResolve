// Phase 29 routes: a workspace's API clients and webhook addresses. Secrets appear once, in the answer that creates them.
import { readFileSync } from "node:fs";
import * as developer from "../../modules/developer/api/index.ts";
import type { commercialRoutes } from "./commercial-routes.ts";
import { BadRequest } from "./api.ts"; // used only inside handlers, so the two files may import each other

const bad = () => new BadRequest("a value is missing or malformed");
const master = () => {
  const file = process.env.MR_WEBHOOK_KEY_FILE;
  if (!file) throw new BadRequest("webhooks are not configured on this installation");
  return readFileSync(file, "utf8").trim();
};
const days = (v: unknown) => {
  if (!Number.isInteger(v) || (v as number) < 1 || (v as number) > 366) throw bad();
  return v as number;
};
const chosen = <T extends string>(v: unknown, allowed: readonly T[]) => {
  if (!Array.isArray(v) || !v.length || v.some((x) => !allowed.includes(x as T))) throw bad();
  return [...new Set(v as T[])];
};
const address = (v: unknown) => {
  if (typeof v !== "string" || v.length > 400 || !URL.canParse(v) || new URL(v).protocol !== "https:") {
    throw new BadRequest("give an https address");
  }
  return v;
};

const words = (v: unknown, most: number) => {
  if (typeof v !== "string" || !v.trim() || v.length > most) throw bad();
  return v.trim();
};
const addresses = (v: unknown) => {
  if (!Array.isArray(v) || v.length < 1 || v.length > 5) throw bad();
  return v.map((x) => words(x, 300));
};

export const developerRoutes: typeof commercialRoutes = [
  ["GET", /^\/api\/developer$/, (tx) => developer.overview(tx)],
  ["GET", /^\/api\/marketplace$/, (tx) => developer.marketplace(tx)],
  ["POST", /^\/api\/marketplace\/apps$/, (tx, i) => developer.registerApp(tx, words(i.body.name, 60), words(i.body.description, 500),
    addresses(i.body.redirectUris), chosen(i.body.scopes, developer.SCOPES))],
  ["POST", /^\/api\/marketplace\/apps\/([0-9a-f-]{36})\/submit$/, async (tx, i) => {
    await developer.submitApp(tx, i.ids[0]!);
    return { ok: true };
  }],
  ["POST", /^\/api\/marketplace\/apps\/([0-9a-f-]{36})\/secret$/, (tx, i) => developer.newAppSecret(tx, i.ids[0]!)],
  ["POST", /^\/api\/marketplace\/apps\/([0-9a-f-]{36})\/authorize$/, (tx, i) => developer.authorize(tx, i.ids[0]!,
    words(i.body.redirectUri, 300), chosen(i.body.scopes, developer.SCOPES), words(i.body.challenge, 43), words(i.body.state, 200))],
  ["POST", /^\/api\/sandboxes$/, (tx, i) => developer.createSandbox(tx, words(i.body.name, 60))],
  ["POST", /^\/api\/sandboxes\/([0-9a-f-]{36})\/close$/, async (tx, i) => {
    await developer.closeSandbox(tx, i.ids[0]!);
    return { ok: true };
  }],
  ["POST", /^\/api\/developer\/clients$/, (tx, i) => {
    const name = typeof i.body.name === "string" ? i.body.name.trim() : "";
    if (!name || name.length > 80) throw bad();
    return developer.createClient(tx, name, chosen(i.body.scopes, developer.SCOPES), days(i.body.days));
  }],
  ["POST", /^\/api\/developer\/clients\/([0-9a-f-]{36})\/rotate$/, (tx, i) =>
    developer.rotateKey(tx, i.ids[0]!, days(i.body.days), i.body.retireOld === true)],
  ["POST", /^\/api\/developer\/clients\/([0-9a-f-]{36})\/revoke$/, async (tx, i) => {
    await developer.revokeClient(tx, i.ids[0]!);
    return { ok: true };
  }],
  ["POST", /^\/api\/developer\/webhooks$/, (tx, i) =>
    developer.addEndpoint(tx, master(), address(i.body.url), chosen(i.body.events, developer.EVENT_TYPES))],
  ["POST", /^\/api\/developer\/webhooks\/([0-9a-f-]{36})\/secret$/, (tx, i) => developer.rotateSecret(tx, master(), i.ids[0]!)],
  ["POST", /^\/api\/developer\/webhooks\/([0-9a-f-]{36})\/state$/, async (tx, i) => {
    const state = (["active", "paused", "removed"] as const).find((s) => s === i.body.state);
    if (!state) throw bad();
    await developer.setEndpointState(tx, i.ids[0]!, state);
    return { ok: true };
  }],
  ["POST", /^\/api\/developer\/deliveries\/([0-9a-f-]{36})\/replay$/, async (tx, i) => {
    await developer.replay(tx, i.ids[0]!);
    return { ok: true };
  }],
];
