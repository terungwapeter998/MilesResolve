// Console routes for voice provisioning. The database holds every rule and permission; this only checks the shape of what
// arrives. No route returns a credential or its name, and none accepts a workspace: that comes from the session.
import * as voice from "../../modules/voice/api/index.ts";
import { versionOf } from "../../modules/configuration/api/index.ts";
import { BadRequest } from "./api.ts"; // used only inside handlers, so the two files may import each other

type Tx = { query(text: string, params?: unknown[]): Promise<unknown> };
type Input = { ids: string[]; query: URLSearchParams; body: Record<string, unknown> };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const matching = (v: unknown, pattern: RegExp, what: string) => {
  if (typeof v !== "string" || !pattern.test(v)) throw new BadRequest(what);
  return v;
};
const uuid = (v: unknown) => matching(v, UUID, "an id is missing or malformed");
const key = (v: unknown) => matching(v, /^[A-Za-z0-9._-]{8,100}$/, "send a request key of 8 to 100 characters");
const code = (v: unknown) => matching(v, /^[a-z][a-z0-9_-]{1,40}$/, "a code is missing or malformed");
const version = (v: unknown) => {
  if (!Number.isInteger(v) || (v as number) < 1 || (v as number) > 1_000_000_000) throw new BadRequest("a version is missing or malformed");
  return v as number;
};
const oneOf = <T extends string>(v: unknown, allowed: readonly T[]): T => {
  if (!allowed.includes(v as T)) throw new BadRequest(`say one of: ${allowed.join(", ")}`);
  return v as T;
};
const optional = <T>(v: unknown, read: (v: unknown) => T) => (v === undefined || v === null || v === "" ? null : read(v));
// a caller's key cannot be one the platform uses for its own operations, which contain a colon
const TYPES = ["telephone_number", "provider_account", "telephony_connection", "sip_trunk", "voice_application",
  "speech_configuration", "routing_configuration", "regional_resource", "enterprise_integration"] as const;
const OWNERSHIP = ["tenant_owned", "provider_managed", "customer_connected"] as const;

export const voiceRoutes: [method: string, path: RegExp, run: (tx: Tx, input: Input) => Promise<unknown>][] = [
  ["GET", /^\/api\/voice\/environment$/, (tx) => voice.environment(tx)],
  ["POST", /^\/api\/voice\/environment\/provision$/, async (tx, i) => ({ operationId: await voice.provision(tx, key(i.body.requestKey)) })],
  ["POST", /^\/api\/voice\/environment\/state$/, (tx, i) => voice.setEnvironment(tx, version(i.body.version),
    oneOf(i.body.state, ["active", "suspended"] as const),
    optional(i.body.reason, (v) => matching(v, /^[\s\S]{3,300}$/, "the reason: 3 to 300 characters")))],
  ["POST", /^\/api\/voice\/environment\/deprovision$/, async (tx, i) =>
    ({ operationId: await voice.requestOperation(tx, key(i.body.requestKey), "deprovision", null) })],
  ["GET", /^\/api\/voice\/admission$/, (tx, i) => voice.admission(tx,
    oneOf(i.query.get("direction"), ["inbound", "outbound"] as const), code(i.query.get("provider")))],

  ["GET", /^\/api\/voice\/conversations$/, (tx) => voice.conversations(tx)],
  ["GET", /^\/api\/voice\/conversations\/([^/]+)\/replies$/, (tx, i) => voice.conversationReplies(tx, uuid(i.ids[0]))],

  // offline simulation of one submitted agent version; the result is what lets it be promoted
  ["POST", /^\/api\/voice\/agents\/([^/]+)\/versions\/(\d{1,6})\/evaluate$/, async (tx, i) => {
    const v = await versionOf(tx, uuid(i.ids[0]), Number(i.ids[1]));
    if (v.kind !== "voice_agent" || v.state !== "submitted") throw new BadRequest("submit the agent version first");
    const result = await voice.runSuite(v.compiled as unknown as voice.AgentRelease);
    await voice.recordEvaluation(tx, v.id, v.sha256, result);
    return result;
  }],
  ["GET", /^\/api\/voice\/agents\/([^/]+)\/versions\/(\d{1,6})\/evaluations$/, async (tx, i) =>
    voice.evaluations(tx, (await versionOf(tx, uuid(i.ids[0]), Number(i.ids[1]))).id)],

  // the number dialled must already be one the customer is known by, and the source number is the platform's choice
  ["POST", /^\/api\/voice\/calls$/, async (tx, i) => ({ id: await voice.requestCall(tx, { requestKey: key(i.body.requestKey),
    customerId: uuid(i.body.customerId), endpoint: matching(i.body.number, /^\+[1-9][0-9]{6,14}$/, "write the number in full, with +"),
    purpose: matching(i.body.purpose, /^[a-z0-9_.-]{2,60}$/, "the consent purpose is missing or malformed") }) })],
  ["POST", /^\/api\/voice\/calls\/([^/]+)\/end$/, (tx, i) => voice.endCall(tx, uuid(i.ids[0]), "ended_by_agent")],

  ["GET", /^\/api\/voice\/providers$/, (tx) => voice.providerConfigs(tx)],
  ["POST", /^\/api\/voice\/providers$/, async (tx, i) => ({ id: await voice.saveProviderConfig(tx, {
    provider: code(i.body.provider), region: matching(i.body.region, /^[a-z0-9-]{2,40}$/, "a region is missing or malformed"),
    // the database requires the name to be this workspace's own
    credentialRef: matching(i.body.credentialRef, /^[a-z0-9-]{36}\/voice\.[A-Za-z0-9_.-]{1,160}$/, "the credential name is malformed"),
    expiresAt: optional(i.body.expiresAt, (v) => matching(v, /^\d{4}-\d{2}-\d{2}T[0-9:.]+(Z|[+-]\d{2}:\d{2})$/, "the expiry is malformed")) }) })],
  ["POST", /^\/api\/voice\/providers\/([^/]+)\/check$/, async (tx, i) =>
    ({ operationId: await voice.requestOperation(tx, key(i.body.requestKey), "check_provider", uuid(i.ids[0])) })],
  ["POST", /^\/api\/voice\/providers\/([^/]+)\/state$/, (tx, i) => voice.setProviderConfig(tx, uuid(i.ids[0]), version(i.body.version),
    oneOf(i.body.state, ["active", "suspended", "revoked"] as const))],

  ["GET", /^\/api\/voice\/resources$/, (tx) => voice.resources(tx)],
  ["POST", /^\/api\/voice\/resources$/, async (tx, i) => ({ id: await voice.requestResource(tx, key(i.body.requestKey), {
    type: oneOf(i.body.type, TYPES), ownership: oneOf(i.body.ownership, OWNERSHIP), configId: uuid(i.body.configId),
    externalRef: optional(i.body.externalRef, (v) => matching(v, /^[A-Za-z0-9._:+-]{4,128}$/, "the reference is malformed")) }) })],
  ["POST", /^\/api\/voice\/resources\/([^/]+)\/(validate|revoke)$/, async (tx, i) => ({ operationId: await voice.requestOperation(tx,
    key(i.body.requestKey), i.ids[1] === "validate" ? "validate_resource" : "revoke_resource", uuid(i.ids[0])) })],
  ["POST", /^\/api\/voice\/resources\/([^/]+)\/state$/, (tx, i) => voice.setResource(tx, uuid(i.ids[0]), version(i.body.version),
    oneOf(i.body.state, ["active", "suspended"] as const))],

  ["GET", /^\/api\/voice\/operations$/, (tx) => voice.operations(tx)],
  ["GET", /^\/api\/voice\/operations\/([^/]+)$/, (tx, i) => voice.operationSteps(tx, uuid(i.ids[0]))],
  ["POST", /^\/api\/voice\/operations\/([^/]+)\/(reconcile|abandon|cancel)$/, (tx, i) =>
    voice.setOperation(tx, uuid(i.ids[0]), oneOf(i.ids[1], ["reconcile", "abandon", "cancel"] as const))],
];
