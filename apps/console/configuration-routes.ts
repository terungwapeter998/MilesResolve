// Console routes of Phase 23. This file is where the configuration module meets the subsystems it publishes into: each is
// reached through its own public interface, in the caller's transaction, so their permissions and guards all still apply.
import * as config from "../../modules/configuration/api/index.ts";
import { consumeGrant, fingerprint } from "../../modules/authorization/api/index.ts";
import { createDraft, dependencyCatalog, documentProblems } from "../../modules/policy/api/index.ts";
import { saveSla } from "../../modules/support/api/index.ts";
import { defineWorkflow, next, retireWorkflow } from "../../modules/workflow/api/index.ts";
import { BadRequest } from "./api.ts"; // used only inside handlers, so the two files may import each other

type Tx = { query(text: string, params?: unknown[]): Promise<unknown> };
type Input = { ids: string[]; query: URLSearchParams; body: Record<string, unknown> };

export const configurationHost: config.Host = {
  async catalog(tx) {
    const types = (await tx.query("SELECT DISTINCT type FROM events.event_type ORDER BY type")) as { rows: { type: string }[] };
    return { ...(await dependencyCatalog(tx)), eventTypes: types.rows.map((r) => r.type) };
  },
  machine: next,
  policyProblems: (document) => documentProblems(document, "tenant"),
  defineWorkflow: (tx, name, steps, reason) => defineWorkflow(tx, name, steps, reason),
  retireWorkflow,
  saveSla,
  createPolicyDraft: createDraft,
  consumeGrant: (tx, grantId, { audience, ...op }) => consumeGrant(tx, grantId, { ...op, fingerprint: fingerprint(op), audience }),
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const uuid = (v: unknown) => {
  if (typeof v !== "string" || !UUID.test(v)) throw new BadRequest("an id is missing or malformed");
  return v;
};
const text = (v: unknown, min: number, max: number, what: string) => {
  if (typeof v !== "string" || v.trim().length < min || v.trim().length > max) throw new BadRequest(`${what}: ${min} to ${max} characters`);
  return v.trim();
};
const oneOf = <T extends string>(v: unknown, allowed: readonly T[]): T => {
  if (!allowed.includes(v as T)) throw new BadRequest(`say one of: ${allowed.join(", ")}`);
  return v as T;
};
const number = (v: unknown) => {
  const n = typeof v === "string" && /^\d{1,6}$/.test(v) ? Number(v) : v;
  if (!Number.isInteger(n) || (n as number) < 1 || (n as number) > 1_000_000) throw new BadRequest("a version is missing or malformed");
  return n as number;
};
const object = (v: unknown) => {
  if (typeof v !== "object" || v === null || Array.isArray(v)) throw new BadRequest("send an object");
  return v as Record<string, unknown>;
};
const KINDS = ["workflow", "sla_targets", "policy_parameters", "voice_policy", "voice_agent"] as const;
const note = (v: unknown) => text(v, 3, 500, "a note about the change");
const name = (v: unknown) => {
  if (typeof v !== "string" || !/^[a-z][a-z0-9_-]{2,59}$/.test(v)) throw new BadRequest("the name: 3 to 60 lower-case letters, digits, - or _");
  return v;
};
const answers = (v: unknown) => {
  const a = object(v ?? {});
  if (Object.keys(a).length > 40 || !Object.values(a).every((x) => typeof x === "string" && x.length <= 20)) throw new BadRequest("answers are malformed");
  return a as Record<string, string>;
};

const VERSION = "^\\/api\\/configurations\\/([^/]+)\\/versions\\/(\\d{1,6})";
const at = (suffix: string) => new RegExp(`${VERSION}${suffix}$`);
const target = (i: Input) => [uuid(i.ids[0]), number(i.ids[1])] as const;

export const configurationRoutes: [method: string, path: RegExp, run: (tx: Tx, input: Input) => Promise<unknown>][] = [
  ["GET", /^\/api\/configurations$/, (tx) => config.list(tx)],
  // What the forms are drawn from: the same description the server validates against, and what exists to refer to.
  ["GET", /^\/api\/configurations\/schema$/, async (tx) => {
    await tx.query("SELECT app.require('config.read')");
    return { schemaVersion: config.SCHEMA_VERSION, nodes: config.NODES, answers: config.ANSWERS, limits: config.LIMITS,
      sla: config.SLA_FIELDS, policyTemplates: config.POLICY_TEMPLATES, catalog: await configurationHost.catalog(tx) };
  }],
  ["POST", /^\/api\/configurations$/, (tx, i) => config.create(tx, {
    kind: oneOf(i.body.kind, KINDS), name: name(i.body.name), title: text(i.body.title, 3, 120, "the title"), note: note(i.body.note),
    ...(i.body.template ? { template: text(i.body.template, 3, 60, "the template") } : {}),
    ...(i.body.content === undefined ? {} : { content: object(i.body.content) }) })],
  ["GET", /^\/api\/configurations\/([^/]+)$/, (tx, i) => config.detail(tx, uuid(i.ids[0]))],
  ["POST", /^\/api\/configurations\/([^/]+)\/drafts$/, (tx, i) => config.newDraft(tx, uuid(i.ids[0]), number(i.body.from), note(i.body.note))],
  ["GET", at(""), async (tx, i) => {
    const { compiled: _compiled, ...v } = await config.versionOf(tx, ...target(i));
    return v;
  }],
  ["POST", at(""), (tx, i) => config.saveDraft(tx, ...target(i), number(i.body.revision), object(i.body.content), note(i.body.note))],
  ["POST", at("\\/validate"), (tx, i) => config.validate(tx, configurationHost, ...target(i))],
  ["POST", at("\\/simulate"), (tx, i) => config.simulateVersion(tx, configurationHost, ...target(i), answers(i.body.answers))],
  ["POST", at("\\/submit"), (tx, i) => config.submit(tx, configurationHost, ...target(i), number(i.body.revision))],
  ["POST", at("\\/withdraw"), (tx, i) => config.withdraw(tx, ...target(i))],
  ["GET", at("\\/export"), (tx, i) => config.exportVersion(tx, ...target(i))],
  ["GET", at("\\/diff"), (tx, i) => config.diff(tx, uuid(i.ids[0]), number(i.query.get("from")), number(i.ids[1]))],
  ["POST", at("\\/publish"), (tx, i) => {
    const [configId, version] = target(i);
    return config.publish(tx, configurationHost, {
      configId, version, environment: oneOf(i.body.environment, ["testing", "staging", "production"] as const),
      action: oneOf(i.body.action ?? "publish", ["publish", "rollback"] as const),
      replaces: i.body.replaces === null || i.body.replaces === undefined ? null : number(i.body.replaces),
      reason: text(i.body.reason, 20, 1000, "the reason"), grantId: i.body.grantId ? uuid(i.body.grantId) : null });
  }],
  ["POST", at("\\/suspend"), (tx, i) => config.suspend(tx, configurationHost, ...target(i), text(i.body.reason, 20, 1000, "the reason"))],
];
