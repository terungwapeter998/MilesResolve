// Console routes for connectors. The database checks every permission and every transition. No route takes or returns a
// secret: only the names of secret files an operator has put in place.
import * as integration from "../../modules/integration/api/index.ts";
import { BadRequest } from "./api.ts"; // used only inside handlers, so the two files may import each other

type Tx = integration.Tx;
type Input = { ids: string[]; query: URLSearchParams; body: Record<string, unknown> };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const uuid = (v: unknown) => {
  if (typeof v !== "string" || !UUID.test(v)) throw new BadRequest("an id is missing or malformed");
  return v;
};
const optional = (v: unknown, pattern: RegExp, what: string) => {
  if (v === undefined || v === null || v === "") return null;
  if (typeof v !== "string" || !pattern.test(v.trim())) throw new BadRequest(`${what} is malformed`);
  return v.trim();
};
const whole = (v: unknown, min: number, max: number, what: string) => {
  if (!Number.isInteger(v) || (v as number) < min || (v as number) > max) throw new BadRequest(`${what}: ${min} to ${max}`);
  return v as number;
};
const REF = /^[a-z0-9-]{36}\/[A-Za-z0-9_.-]{1,160}$/;

function config(b: Record<string, unknown>): integration.Config {
  if (typeof b.label !== "string" || !b.label.trim() || b.label.trim().length > 80) throw new BadRequest("label: 1 to 80 characters");
  return { label: b.label.trim(), account: optional(b.account, /^[a-z0-9][a-z0-9-]{1,62}$/, "account"),
    credentialRef: optional(b.credentialRef, REF, "credential file name"),
    webhookSecretRef: optional(b.webhookSecretRef, REF, "webhook secret file name"),
    syncEveryHours: b.syncEveryHours === null || b.syncEveryHours === undefined || b.syncEveryHours === ""
      ? null : whole(Number(b.syncEveryHours), 1, 168, "hours between full reads") };
}

export const integrationRoutes: [method: string, path: RegExp, run: (tx: Tx, input: Input) => Promise<unknown>][] = [
  ["GET", /^\/api\/integrations$/, async (tx) => ({
    // the workspace id is needed to name its secret files
    tenant: ((await tx.query("SELECT app.current_tenant() AS t")) as { rows: { t: string }[] }).rows[0]!.t,
    connectors: await integration.catalogue(tx), installations: await integration.installations(tx) })],
  ["POST", /^\/api\/integrations$/, (tx, i) =>
    integration.install(tx, String(optional(i.body.connector, /^[a-z][a-z0-9_]{2,39}$/, "connector")), config(i.body))],
  ["GET", /^\/api\/integrations\/([^/]+)$/, (tx, i) => integration.detail(tx, uuid(i.ids[0]))],
  ["POST", /^\/api\/integrations\/([^/]+)$/, (tx, i) =>
    integration.configure(tx, uuid(i.ids[0]), whole(i.body.revision, 1, 1_000_000, "revision"), config(i.body))],
  ["POST", /^\/api\/integrations\/([^/]+)\/(validate|suspend|decommission)$/, (tx, i) =>
    integration.transition(tx, uuid(i.ids[0]), i.ids[1] as "validate" | "suspend" | "decommission")],
  ["POST", /^\/api\/integrations\/([^/]+)\/sync$/, (tx, i) => integration.requestSync(tx, uuid(i.ids[0]))],
  ["POST", /^\/api\/integrations\/syncs\/([^/]+)\/cancel$/, (tx, i) => integration.cancelSync(tx, uuid(i.ids[0]))],
  ["POST", /^\/api\/integrations\/([^/]+)\/mappings$/, (tx, i) => integration.proposeMapping(tx, uuid(i.ids[0]), i.body.rules)],
  ["POST", /^\/api\/integrations\/([^/]+)\/mappings\/(\d{1,6})$/, (tx, i) =>
    integration.decideMapping(tx, uuid(i.ids[0]), Number(i.ids[1]), i.body.approve === true)],
];
