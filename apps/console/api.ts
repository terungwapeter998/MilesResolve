// The console's HTTP surface: fixed routes over BC-04's module functions. The browser sends a tenant token in a header (never a
// cookie, so a foreign page cannot make it act); the database verifies it and checks every permission. No route takes SQL or a path.
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { withTenant, type Pool } from "../../libs/tenant-context/src/with-tenant.ts";
import {
  arrivals, assembleContext, compare, eraseCustomer, findCustomers, merge, mergesOf, openCandidates, reassign, rejectCandidate,
  retentionDays, reverseMerge, setRetention, identitySources, registerSource, unlinkIdentifier, verifyIdentifier, type Selected,
  addIdentifier, addRelationship, createCustomer, endRelationship, exportCustomer, FACT_ATTRIBUTES, linkMessage, linksFor, manualSources,
  mask, reassignmentsOf, recordFact, RELATIONS, revokeSource as revokeIdentitySource, scanDuplicates, uncertainDecisions, undoReassignment,
} from "../../modules/customer/api/index.ts";
import {
  createConnection, listConnections, listMessages, messageMeta, openMessage, revokeConnection, textFor, updateConnection,
} from "../../modules/interaction/api/index.ts";
import { traceEvents } from "../../libs/events/src/trace.ts";
import { cancelTask, decide, overview, pendingProposals, proposalsFor, summariesFor, request, requestAgain, setPolicy, taskTrace } from "../../modules/ai-runtime/api/index.ts";

import { agentPolicy, assignHandoff, claimHandoff, listHandoffs, listRuns, operations, resolveHandoff, runTrace, setAgentPolicy } from "../../modules/agent-runtime/api/index.ts";
import { sendPolicy, setSendPolicy, decisionsFor } from "../../modules/policy/api/index.ts";
import { approve, approvalsFor, reject, revoke } from "../../modules/approval/api/index.ts";
import { suggestionsFor } from "../../modules/execution/api/index.ts";
import { cancelSend, listActions, reconcile, requestSend, sendable } from "../../modules/execution/api/index.ts";
import { interpretationsFor, interpretationsOf } from "../../modules/interpretation/api/index.ts";
import {
  CATEGORIES, createDocument, extractText, pdfText, library, publishVersion, purgeVersion, registerSource as registerKnowledgeSource, rejectVersion, revokeSource,
  search, submitVersion, versionText, withdrawVersion,
} from "../../modules/knowledge/api/index.ts";
import { recordDenial } from "../../modules/identity-access/api/index.ts";

import { knowledgeRoutes } from "./knowledge-routes.ts";
import { operationRoutes } from "./operation-routes.ts";
import { aiOptionRoutes } from "./ai-option-routes.ts";
import { evaluationRoutes } from "./evaluation-routes.ts";
import { decisionRoutes } from "./decision-routes.ts";
import { authorizationRoutes } from "./authorization-routes.ts";
import { evidenceRoutes } from "./evidence-routes.ts";
import { supportRoutes } from "./support-routes.ts";
import { workspaceRoutes } from "./workspace-routes.ts";
import { integrationRoutes } from "./integration-routes.ts";
import { configurationRoutes } from "./configuration-routes.ts";
import { continuityRoutes } from "./continuity-routes.ts";
import { analyticsRoutes } from "./analytics-routes.ts";
import { governanceRoutes } from "./governance-routes.ts";
import { commercialRoutes } from "./commercial-routes.ts";
import { developerRoutes } from "./developer-routes.ts";
import { voiceRoutes } from "./voice-routes.ts";
import { IdempotencyConflict, InvalidParameters } from "../../modules/authorization/api/index.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const MAX_BODY = 16_384;
// A version carries a whole document: 200,000 characters, each at most six bytes in JSON,
const MAX_DOCUMENT_BODY = 8_000_000; // also a PDF, Word or HTML file of under 6 MB, in base64
const DOCUMENT_ROUTE = /^\/api\/knowledge\/documents\/[^/]+\/versions$/;
// A decision policy is up to 32,000 characters, and a decision or simulation may carry up to 100 facts.
const POLICY_ROUTE = /^\/api\/(policies(\/[^/]+\/\d+(\/simulate)?)?|decisions)$/;
const MAX_POLICY_BODY = 256_000;
// A configuration is at most 64 KiB of JSON; the database holds it to that.
const CONFIGURATION_ROUTE = /^\/api\/configurations(\/[^/]+\/versions\/\d+)?$/;
const MAX_CONFIGURATION_BODY = 100_000;
type Tx = Parameters<Parameters<typeof withTenant>[2]>[0];
type Input = { ids: string[]; query: URLSearchParams; body: Record<string, unknown>;
  content: (receiptId: string) => Promise<string | null> }; // message words, through the content login

export class BadRequest extends Error {}
const uuid = (v: unknown) => {
  if (typeof v !== "string" || !UUID.test(v)) throw new BadRequest("an id is missing or malformed");
  return v;
};
const reason = (v: unknown) => {
  if (typeof v !== "string" || v.trim().length < 20 || v.length > 1000) throw new BadRequest("give a reason of at least 20 characters");
  return v.trim();
};
const oneOf = <T extends string>(v: unknown, allowed: readonly T[]) => {
  if (typeof v !== "string" || !allowed.includes(v as T)) throw new BadRequest("a choice is missing or not allowed");
  return v as T;
};
const whole = (v: unknown, max: number) => {
  if (!Number.isInteger(v) || (v as number) < 0 || (v as number) > max) throw new BadRequest("a number is out of range");
  return v as number;
};
const text = (v: unknown, max: number) => {
  if (typeof v !== "string" || !v.trim() || v.trim().length > max) throw new BadRequest(`give up to ${max} characters`);
  return v.trim();
};
const source = (b: Record<string, unknown>) => {
  const system = oneOf(b.system, ["connection", "provider", "manual"] as const);
  if (typeof b.authoritative !== "boolean") throw new BadRequest("say whether the source is authoritative");
  // A connection is matched by its id as the database writes it.
  return { system, account: system === "connection" ? uuid(text(b.account, 36).toLowerCase()) : text(b.account, 200),
    label: text(b.label, 100), authoritative: b.authoritative };
};
const aiPolicy = (b: Record<string, unknown>) => {
  if (!Array.isArray(b.providers) || b.providers.length > 3) throw new BadRequest("choose providers");
  return {
    enabled: b.enabled === true, automaticTriage: b.automaticTriage === true,
    ...(typeof b.automaticInterpretation === "boolean" ? { automaticInterpretation: b.automaticInterpretation } : {}),
    ...(typeof b.automaticCitedReply === "boolean" ? { automaticCitedReply: b.automaticCitedReply } : {}),
    ...(typeof b.mediaInput === "boolean" ? { mediaInput: b.mediaInput } : {}),
    ...(typeof b.responseCache === "boolean" ? { responseCache: b.responseCache } : {}),
    ...(typeof b.conversationSummaries === "boolean" ? { conversationSummaries: b.conversationSummaries } : {}),
    providers: b.providers.map((p) => oneOf(p, ["openai", "anthropic", "gemini"] as const)),
    maxClassification: oneOf(b.maxClassification, ["public", "personal", "sensitive"] as const),
    maxRetentionDays: b.maxRetentionDays === null ? null : whole(b.maxRetentionDays, 3650),
    monthlyBudgetMicros: whole(b.monthlyBudgetMicros, 1e12), maxRequestMicros: whole(b.maxRequestMicros, 1e9),
    ...(b.maxRequestsPerDay === undefined ? {} : { maxRequestsPerDay: b.maxRequestsPerDay === null ? null : whole(b.maxRequestsPerDay, 100_000) }),
  };
};
const instant = (v: unknown) => {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}T/.test(v) || Number.isNaN(Date.parse(v))) throw new BadRequest("a date is missing or malformed");
  return new Date(v);
};
/** The text of a version: as typed, or read out of an uploaded file. The file itself is not kept. */
const fileBytes = (v: unknown) => {
  if (typeof v !== "string" || !/^[A-Za-z0-9+/]+={0,2}$/.test(v)) throw new BadRequest("send the file in base64");
  return Buffer.from(v, "base64");
};
const documentText = (b: Record<string, unknown>) => {
  const format = oneOf(b.format ?? "text", ["text", "html", "docx"] as const);
  if (format === "text") return b.content;
  const bytes = fileBytes(b.content);
  try { return extractText(format, bytes); }
  catch (error) { throw new BadRequest((error as Error).message); }
};
const version = (b: Record<string, unknown>) => {
  // Kept exactly as sent: passage positions count from the first character.
  const content = documentText(b);
  if (typeof content !== "string" || !content.trim() || [...content].length > 200_000) {
    throw new BadRequest("give up to 200000 characters of text");
  }
  return { content, audience: oneOf(b.audience, ["internal", "customer"] as const), effectiveFrom: instant(b.effectiveFrom),
    effectiveUntil: b.effectiveUntil === null || b.effectiveUntil === undefined ? null : instant(b.effectiveUntil) };
};
const connectionSettings = (b: Record<string, unknown>) => {
  const maxPerMinute = whole(b.maxPerMinute, 60_000), retentionDays = whole(b.retentionDays, 3650);
  if (maxPerMinute < 1 || retentionDays < 1) throw new BadRequest("a number is out of range");
  return { label: text(b.label, 80), maxPerMinute, retentionDays };
};
const secretName = (v: unknown) => {
  if (typeof v !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(v)) throw new BadRequest("use letters, digits, - or _ for the secret name");
  return v;
};
const masked = (s: Awaited<ReturnType<typeof openMessage>>["sender"]) => s && {
  name: s.name, externalId: s.externalId, email: s.email && mask("email", s.email), phone: s.phone && mask("phone", s.phone) };

async function messages(tx: Tx, i: Input) {
  const filter = oneOf(i.query.get("filter") ?? "all", ["all", "unlinked", "quarantined"] as const);
  const before = i.query.get("before");
  const page = await listMessages(tx, { quarantined: filter === "quarantined", before: before ? instant(before) : null });
  const links = await linksFor(tx, page.map((m) => m.id));
  return {
    messages: page.map((m) => ({ ...m, customerId: links.get(m.id) ?? null })).filter((m) => filter !== "unlinked" || !m.customerId),
    next: page.length === 100 ? page[page.length - 1]!.receivedAt : null,
  };
}
async function message(tx: Tx, i: Input) {
  const id = uuid(i.ids[0]);
  const found = await openMessage(tx, id); // the permission check and the access record come before the words
  return { message: found.message, sender: masked(found.sender), customerId: (await linksFor(tx, [id])).get(id) ?? null,
    text: found.message.status === "accepted" && found.message.hasBody ? await i.content(id) : null };
}
const EXPORT_PAGE = 200;
/** One customer's data. The messages, with what a model wrote about them, come a page at a time, oldest first, so that
 * ones arriving meanwhile do not move the pages; `nextPage` is null on the last. Each message read is recorded like any other. */
async function exported(tx: Tx, i: Input) {
  const page = whole(Number(i.query.get("page") ?? "0"), 100_000);
  const data = await exportCustomer(tx, uuid(i.ids[0]));
  const ids = [...data.interactions].reverse().slice(page * EXPORT_PAGE, (page + 1) * EXPORT_PAGE).map((x) => x.receiptId);
  const words = [];
  for (const receiptId of ids) {
    const found = await openMessage(tx, receiptId);
    words.push({ receiptId, receivedAt: found.message.receivedAt, sender: found.sender,
      text: found.message.hasBody ? await i.content(receiptId) : null });
  }
  return { ...data, messages: words, proposals: await proposalsFor(tx, ids), interpretations: await interpretationsOf(tx, ids),
    summaries: await summariesFor(tx, ids), suggestions: await suggestionsFor(tx, ids),
    nextPage: (page + 1) * EXPORT_PAGE < data.interactions.length ? page + 1 : null };
}

const chosen = (v: unknown) => {
  if (v === undefined) return [];
  if (!Array.isArray(v) || v.length > 200) throw new BadRequest("too many items");
  return v.map(uuid);
};

const routes: [method: string, path: RegExp, run: (tx: Tx, input: Input) => Promise<unknown>][] = [
  ...knowledgeRoutes,
  ...operationRoutes,
  ...aiOptionRoutes,
  ...evaluationRoutes,
  ...decisionRoutes,
  ...authorizationRoutes,
  ...evidenceRoutes,
  ...supportRoutes,
  ...workspaceRoutes,
  ...integrationRoutes,
  ...configurationRoutes,
  ...continuityRoutes,
  ...analyticsRoutes,
  ...governanceRoutes,
  ...commercialRoutes,
  ...developerRoutes,
  ...voiceRoutes,
  ["GET", /^\/api\/messages$/, messages],
  ["GET", /^\/api\/messages\/([^/]+)$/, message],
  ["POST", /^\/api\/messages\/([^/]+)\/link$/, async (tx, i) => {
    const found = await messageMeta(tx, uuid(i.ids[0]));
    return linkMessage(tx, found.id, uuid(i.body.customerId), found.correlationId);
  }],
  ["POST", /^\/api\/messages\/([^/]+)\/customer$/, async (tx, i) => {
    const found = await messageMeta(tx, uuid(i.ids[0]));
    const id = await createCustomer(tx, oneOf(i.body.kind, ["individual", "organisation"] as const));
    await linkMessage(tx, found.id, id, found.correlationId);
    return { id };
  }],
  ["GET", /^\/api\/identity\/uncertain$/, (tx) => uncertainDecisions(tx)],
  ["GET", /^\/api\/trace\/([^/]+)$/, async (tx, i) => {
    await tx.query("SELECT app.require('customer.read')");
    return traceEvents(tx, uuid(i.ids[0]));
  }],
  ["GET", /^\/api\/connections$/, (tx) => listConnections(tx)],
  ["POST", /^\/api\/connections$/, (tx, i) => createConnection(tx, {
    channel: oneOf(i.body.channel, ["webhook", "email", "webchat", "sms", "voice", "social"] as const), secretName: secretName(i.body.secretName), ...connectionSettings(i.body) })],
  ["POST", /^\/api\/connections\/([^/]+)$/, (tx, i) => updateConnection(tx, uuid(i.ids[0]), connectionSettings(i.body))],
  ["POST", /^\/api\/connections\/([^/]+)\/revoke$/, (tx, i) => revokeConnection(tx, uuid(i.ids[0]))],
  ["POST", /^\/api\/sources\/([^/]+)\/revoke$/, (tx, i) => revokeIdentitySource(tx, uuid(i.ids[0]))],
  ["GET", /^\/api\/manual-sources$/, (tx) => manualSources(tx)],
  ["POST", /^\/api\/customers$/, async (tx, i) => ({ id: await createCustomer(tx, oneOf(i.body.kind, ["individual", "organisation"] as const)) })],
  ["POST", /^\/api\/customers\/([^/]+)\/identifiers$/, (tx, i) => addIdentifier(tx, uuid(i.ids[0]), {
    kind: oneOf(i.body.kind, ["email", "phone", "external"] as const), value: text(i.body.value, 320), sourceId: uuid(i.body.sourceId) })],
  ["POST", /^\/api\/customers\/([^/]+)\/facts$/, (tx, i) => recordFact(tx, uuid(i.ids[0]), {
    attribute: oneOf(i.body.attribute, FACT_ATTRIBUTES), value: text(i.body.value, 500), sourceId: uuid(i.body.sourceId),
    replace: i.body.replace === true })],
  ["POST", /^\/api\/relationships$/, (tx, i) => addRelationship(tx, { personId: uuid(i.body.personId),
    organisationId: uuid(i.body.organisationId), relation: oneOf(i.body.relation, RELATIONS), sourceId: uuid(i.body.sourceId) })],
  ["POST", /^\/api\/relationships\/([^/]+)\/end$/, (tx, i) => endRelationship(tx, uuid(i.ids[0]))],
  ["GET", /^\/api\/customers\/([^/]+)\/export$/, exported],
  ["GET", /^\/api\/customers\/([^/]+)\/reassignments$/, (tx, i) => reassignmentsOf(tx, uuid(i.ids[0]))],
  ["POST", /^\/api\/reassignments\/([^/]+)\/undo$/, (tx, i) => undoReassignment(tx, uuid(i.ids[0]), reason(i.body.reason))],
  ["POST", /^\/api\/duplicates\/scan$/, (tx) => scanDuplicates(tx)],
  ["GET", /^\/api\/knowledge$/, (tx) => library(tx)],
  ["GET", /^\/api\/knowledge\/versions\/([^/]+)$/, (tx, i) => versionText(tx, uuid(i.ids[0]))],
  ["POST", /^\/api\/knowledge\/search$/, (tx, i) => search(tx, { query: text(i.body.query, 500),
    purpose: oneOf(i.body.purpose, ["support", "customer_reply"] as const),
    ...(i.body.category === undefined ? {} : { category: oneOf(i.body.category, CATEGORIES) }) })],
  ["POST", /^\/api\/knowledge\/sources$/, async (tx, i) => ({ id: await registerKnowledgeSource(tx, text(i.body.label, 120)) })],
  ["POST", /^\/api\/knowledge\/sources\/([^/]+)\/revoke$/, (tx, i) => revokeSource(tx, uuid(i.ids[0]), reason(i.body.reason))],
  ["POST", /^\/api\/knowledge\/documents$/, async (tx, i) => ({
    id: await createDocument(tx, uuid(i.body.sourceId), text(i.body.title, 200), oneOf(i.body.category ?? "other", CATEGORIES)) })],
  ["POST", /^\/api\/knowledge\/documents\/([^/]+)\/versions$/,
    async (tx, i) => ({ id: await submitVersion(tx, uuid(i.ids[0]), version(i.body)) })],
  ["POST", /^\/api\/knowledge\/versions\/([^/]+)\/publish$/, (tx, i) => publishVersion(tx, uuid(i.ids[0]))],
  ["POST", /^\/api\/knowledge\/versions\/([^/]+)\/reject$/, (tx, i) => rejectVersion(tx, uuid(i.ids[0]), reason(i.body.reason))],
  ["POST", /^\/api\/knowledge\/versions\/([^/]+)\/withdraw$/, (tx, i) => withdrawVersion(tx, uuid(i.ids[0]), reason(i.body.reason))],
  ["POST", /^\/api\/knowledge\/versions\/([^/]+)\/purge$/, (tx, i) => purgeVersion(tx, uuid(i.ids[0]))],
  ["GET", /^\/api\/customers$/, (tx, i) => findCustomers(tx, i.query.get("q") ?? "")],
  ["GET", /^\/api\/customers\/([^/]+)\/context$/, (tx, i) => assembleContext(tx, {
    customerId: uuid(i.ids[0]), purpose: "support", categories: ["profile", "identifiers", "relationships", "interactions"],
    includeSensitive: i.query.get("sensitive") === "1" })],
  ["GET", /^\/api\/customers\/([^/]+)\/merges$/, (tx, i) => mergesOf(tx, uuid(i.ids[0]))],
  ["GET", /^\/api\/sources$/, (tx) => identitySources(tx)],
  ["POST", /^\/api\/sources$/, async (tx, i) => ({ id: await registerSource(tx, source(i.body)) })],
  ["POST", /^\/api\/identifiers\/([^/]+)\/verify$/, (tx, i) => verifyIdentifier(tx, uuid(i.ids[0]), text(i.body.method, 100))],
  ["POST", /^\/api\/identifiers\/([^/]+)\/unlink$/, (tx, i) => unlinkIdentifier(tx, uuid(i.ids[0]))],
  ["GET", /^\/api\/duplicates$/, (tx) => openCandidates(tx)],
  ["GET", /^\/api\/compare$/, (tx, i) => compare(tx, uuid(i.query.get("a")), uuid(i.query.get("b")))],
  ["GET", /^\/api\/merges\/([^/]+)\/arrivals$/, (tx, i) => arrivals(tx, uuid(i.ids[0]))],
  ["GET", /^\/api\/ai$/, async (tx) => ({ ...(await overview(tx)), proposals: await pendingProposals(tx) })],
  ["POST", /^\/api\/ai\/policy$/, (tx, i) => setPolicy(tx, aiPolicy(i.body))],
  ["POST", /^\/api\/ai\/tasks$/, async (tx, i) => {
    const task = oneOf(i.body.task, ["triage", "reply_draft", "interpret", "cited_reply", "agent_reply"] as const), receiptId = uuid(i.body.receiptId);
    // An interpretation or a cited reply may be asked for again (knowledge changes); each asking is a new generation.
    return { id: await (task === "triage" || task === "reply_draft" ? request : requestAgain)(tx, task, receiptId, randomUUID()) };
  }],
  ["GET", /^\/api\/receipts\/([^/]+)\/interpretations$/, (tx, i) => interpretationsFor(tx, uuid(i.ids[0]))],
  ["POST", /^\/api\/ai\/tasks\/([^/]+)\/cancel$/, (tx, i) => cancelTask(tx, uuid(i.ids[0]))],
  ["POST", /^\/api\/ai\/proposals\/([^/]+)$/, (tx, i) => decide(tx, uuid(i.ids[0]), i.body.approve === true, reason(i.body.reason))],
  ["GET", /^\/api\/agent\/runs$/, (tx) => listRuns(tx)],
  ["GET", /^\/api\/actions$/, async (tx) => ({ actions: await listActions(tx), sendable: await sendable(tx) })],
  ["POST", /^\/api\/actions$/, (tx, i) => requestSend(tx, uuid(i.body.proposalId), reason(i.body.reason))],
  ["GET", /^\/api\/actions\/policy$/, (tx) => sendPolicy(tx)],
  ["POST", /^\/api\/actions\/policy$/, (tx, i) => setSendPolicy(tx, { enabled: i.body.enabled === true,
    allowHighRisk: i.body.allowHighRisk === true, maxPerDay: whole(i.body.maxPerDay, 10_000), reason: reason(i.body.reason) })],
  ["GET", /^\/api\/actions\/([^/]+)$/, async (tx, i) => ({
    decisions: await decisionsFor(tx, uuid(i.ids[0])), approvals: await approvalsFor(tx, uuid(i.ids[0])) })],
  ["POST", /^\/api\/actions\/([^/]+)\/approve$/, (tx, i) => approve(tx, uuid(i.ids[0]), text(i.body.contentSha256, 64), reason(i.body.reason))],
  ["POST", /^\/api\/actions\/([^/]+)\/reject$/, (tx, i) => reject(tx, uuid(i.ids[0]), reason(i.body.reason))],
  ["POST", /^\/api\/actions\/([^/]+)\/revoke$/, (tx, i) => revoke(tx, uuid(i.ids[0]), reason(i.body.reason))],
  ["POST", /^\/api\/actions\/([^/]+)\/cancel$/, (tx, i) => cancelSend(tx, uuid(i.ids[0]))],
  ["POST", /^\/api\/actions\/([^/]+)\/reconcile$/, (tx, i) => {
    if (typeof i.body.wasSent !== "boolean") throw new BadRequest("say whether it was sent");
    return reconcile(tx, uuid(i.ids[0]), i.body.wasSent, reason(i.body.reason));
  }],
  ["GET", /^\/api\/agent\/operations$/, (tx) => operations(tx)],
  ["GET", /^\/api\/agent\/runs\/([^/]+)\/trace$/, async (tx, i) => ({
    ...(await runTrace(tx, uuid(i.ids[0]))), ...(await taskTrace(tx, uuid(i.ids[0]))) })],
  ["GET", /^\/api\/agent\/handoffs$/, (tx) => listHandoffs(tx)],
  ["POST", /^\/api\/agent\/handoffs\/([^/]+)\/claim$/, (tx, i) => claimHandoff(tx, uuid(i.ids[0]))],
  ["POST", /^\/api\/agent\/handoffs\/([^/]+)\/resolve$/, (tx, i) => resolveHandoff(tx, uuid(i.ids[0]), reason(i.body.reason))],
  ["POST", /^\/api\/agent\/handoffs\/([^/]+)\/assign$/, (tx, i) => assignHandoff(tx, uuid(i.ids[0]), {
    ...(i.body.assignedTo === undefined ? {} : { assignedTo: i.body.assignedTo === null ? null : uuid(i.body.assignedTo) }),
    ...(i.body.dueAt === undefined ? {} : { dueAt: i.body.dueAt === null ? null : text(i.body.dueAt, 40) }) })],
  ["GET", /^\/api\/agent\/policy$/, (tx) => agentPolicy(tx)],
  ["POST", /^\/api\/agent\/policy$/, (tx, i) => {
    if (!Array.isArray(i.body.disabledTools) || i.body.disabledTools.length > 20) throw new BadRequest("choose tools");
    return setAgentPolicy(tx, { enabled: i.body.enabled === true,
      disabledTools: i.body.disabledTools.map((t) => oneOf(t, ["customer.context.read", "case.history.read", "knowledge.search", "reply.propose"] as const)),
      maxConcurrent: Math.max(1, whole(i.body.maxConcurrent, 10)), maxRunsPerHour: whole(i.body.maxRunsPerHour, 500),
      // Not given leaves it as it was; null means handoffs get no due time.
      ...(i.body.handoffDueMinutes === undefined ? {}
        : { handoffDueMinutes: i.body.handoffDueMinutes === null ? null : Math.max(1, whole(i.body.handoffDueMinutes, 100_000)) }),
      ...(typeof i.body.pauseAllowed === "boolean" ? { pauseAllowed: i.body.pauseAllowed } : {}) });
  }],
  ["GET", /^\/api\/retention$/, async (tx) => ({ days: await retentionDays(tx) })],
  ["POST", /^\/api\/merge$/, async (tx, i) => ({ id: await merge(tx, uuid(i.body.sourceId), uuid(i.body.survivorId), reason(i.body.reason)) })],
  ["POST", /^\/api\/duplicates\/reject$/, (tx, i) => rejectCandidate(tx, uuid(i.body.a), uuid(i.body.b), reason(i.body.reason))],
  ["POST", /^\/api\/merges\/([^/]+)\/reverse$/, (tx, i) => reverseMerge(tx, uuid(i.ids[0]), reason(i.body.reason))],
  ["POST", /^\/api\/merges\/([^/]+)\/reassign$/, (tx, i) => {
    const items: Selected = { identifiers: chosen(i.body.identifiers), facts: chosen(i.body.facts),
      relationships: chosen(i.body.relationships), interactions: chosen(i.body.interactions) };
    if (Object.values(items).every((v) => v!.length === 0)) throw new BadRequest("choose what to move");
    return reassign(tx, uuid(i.ids[0]), items, reason(i.body.reason));
  }],
  ["POST", /^\/api\/customers\/([^/]+)\/erase$/, (tx, i) => eraseCustomer(tx, uuid(i.ids[0]), reason(i.body.reason))],
  ["POST", /^\/api\/retention$/, (tx, i) => {
    const days = i.body.days;
    if (days !== null && !(Number.isInteger(days) && (days as number) >= 30 && (days as number) <= 3650)) {
      throw new BadRequest("days must be between 30 and 3650, or empty to keep records");
    }
    return setRetention(tx, days as number | null);
  }],
];

/** What a failure may say. Database guard messages are fixed text; anything unrecognised says nothing. */
export function failure(error: unknown): [status: number, message: string] {
  const { code, message } = error as { code?: string; message?: string };
  if (error instanceof BadRequest) return [400, error.message];
  if (error instanceof InvalidParameters) return [400, error.message];
  if (error instanceof IdempotencyConflict) return [409, error.message];
  if (code === "54000") return [429, "too many requests; wait a minute"];
  if (code === "28000") return [401, "your access has expired"];
  if (code === "42501" && /someone else must publish/.test(message ?? "")) return [403, "someone else must publish what you submitted"];
  if (code === "42501") return [403, /step-up/.test(message ?? "") ? "sign in again with a second factor to do this" : "you do not have permission to do this"];
  if (code === "55000") return [409, message ?? "not allowed in the current state"];
  if (code === "23505") return [409, "that already belongs to another record"];
  if (code === "53400") return [409, "the subscription does not allow any more of these: see Subscription"];
  if (code === "23514" || code === "23503") return [409, "the request breaks a data rule"];
  if (code === "40001" && message?.startsWith("voice: ")) return [409, message];
  if (code === "22023" && message?.startsWith("voice: ")) return [/no such/.test(message) ? 404 : 400, message];
  if (/^no such /.test(message ?? "")) return [404, message!];
  return [500, "something went wrong; nothing was changed"];
}

const file = (name: string, type: string) => [type, readFileSync(new URL(`public/${name}`, import.meta.url))] as const;
const STATIC: Record<string, readonly [string, Buffer]> = {
  "/": file("index.html", "text/html; charset=utf-8"),
  "/app.js": file("app.js", "text/javascript; charset=utf-8"),
  "/knowledge-views.js": file("knowledge-views.js", "text/javascript; charset=utf-8"),
  "/operation-views.js": file("operation-views.js", "text/javascript; charset=utf-8"),
  "/evaluation-views.js": file("evaluation-views.js", "text/javascript; charset=utf-8"),
  "/policy-views.js": file("policy-views.js", "text/javascript; charset=utf-8"),
  "/authorization-views.js": file("authorization-views.js", "text/javascript; charset=utf-8"),
  "/evidence-views.js": file("evidence-views.js", "text/javascript; charset=utf-8"),
  "/support-views.js": file("support-views.js", "text/javascript; charset=utf-8"),
  "/workspace-views.js": file("workspace-views.js", "text/javascript; charset=utf-8"),
  "/integration-views.js": file("integration-views.js", "text/javascript; charset=utf-8"),
  "/configuration-views.js": file("configuration-views.js", "text/javascript; charset=utf-8"),
  "/continuity-views.js": file("continuity-views.js", "text/javascript; charset=utf-8"),
  "/analytics-views.js": file("analytics-views.js", "text/javascript; charset=utf-8"),
  "/analytics-charts.js": file("analytics-charts.js", "text/javascript; charset=utf-8"),
  "/analytics-studies.js": file("analytics-studies.js", "text/javascript; charset=utf-8"),
  "/governance-views.js": file("governance-views.js", "text/javascript; charset=utf-8"),
  "/commercial-views.js": file("commercial-views.js", "text/javascript; charset=utf-8"),
  "/developer-views.js": file("developer-views.js", "text/javascript; charset=utf-8"),
  "/marketplace-views.js": file("marketplace-views.js", "text/javascript; charset=utf-8"),
  "/app.css": file("app.css", "text/css; charset=utf-8"),
};
const HEADERS = {
  "content-security-policy": "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
  "x-content-type-options": "nosniff", "referrer-policy": "no-referrer", "cache-control": "no-store",
};

export function createConsoleHandler(deps: {
  appPool: Pool;
  contentPool?: Pool; // role mr_content; without it message words cannot be shown
  auth: (req: IncomingMessage, res: ServerResponse) => Promise<void>;
  log: (name: string, fields?: Record<string, string | number>) => void;
}) {
  return async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const url = new URL(req.url ?? "/", "http://local");
    if (url.pathname.startsWith("/auth/")) return deps.auth(req, res);
    for (const [k, v] of Object.entries(HEADERS)) res.setHeader(k, v);
    const send = (status: number, body: unknown) => {
      res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body ?? {}));
    };
    const page = req.method === "GET" && Object.hasOwn(STATIC, url.pathname) ? STATIC[url.pathname] : undefined;
    if (page) return void res.writeHead(200, { "content-type": page[0] }).end(page[1]);
    if (url.pathname === "/favicon.ico") return void res.writeHead(204).end();

    const route = routes.find(([method, path]) => method === req.method && path.test(url.pathname));
    if (!route) return send(404, { error: "not found" });
    const token = /^Bearer ([A-Za-z0-9_.-]{20,2048})$/.exec(req.headers.authorization ?? "")?.[1];
    if (!token) return send(401, { error: "sign in first" });
    try {
      let body: Record<string, unknown> = {};
      if (req.method === "POST") {
        const limit = DOCUMENT_ROUTE.test(url.pathname) ? MAX_DOCUMENT_BODY : POLICY_ROUTE.test(url.pathname) ? MAX_POLICY_BODY
          : CONFIGURATION_ROUTE.test(url.pathname) ? MAX_CONFIGURATION_BODY : MAX_BODY;
        // Anything larger than an ordinary request is read only once the token has proved genuine, not merely well shaped.
        if (limit > MAX_BODY) await withTenant(deps.appPool, token, (tx) => tx.query("SELECT app.current_tenant()"));
        body = await readJson(req, limit);
      }
      // A PDF is read before the work's transaction opens, because it can take seconds, and only for someone who may add it.
      if (body.format === "pdf" && DOCUMENT_ROUTE.test(url.pathname)) {
        await withTenant(deps.appPool, token, (tx) => tx.query("SELECT app.require('knowledge.write')"));
        const content = await pdfText(fileBytes(body.content)).catch((error: Error) => { throw new BadRequest(error.message); });
        body = { ...body, format: "text", content };
      }
      const words = async (receiptId: string) => {
        if (!deps.contentPool) throw Object.assign(new Error("reading messages is not configured"), { code: "55000" });
        return withTenant(deps.contentPool, token, (tx) => textFor(tx, receiptId));
      };
      const input: Input = { ids: route[1].exec(url.pathname)!.slice(1), query: url.searchParams, body, content: words };
      const began = Date.now();
      const result = await withTenant(deps.appPool, token, async (tx) => {
        // The console acts only for people: a token without one is the system's and is refused here.
        const who = (await tx.query("SELECT app.current_principal() AS who")) as { rows: { who: string | null }[] };
        if (!who.rows[0]?.who) throw Object.assign(new Error("no person"), { code: "42501" });
        return route[2](tx, input);
      });
      // only that it was slow, and roughly where: no identifiers and nothing from the request
      const took = Date.now() - began;
      if (took > 1000) deps.log("console.slow", { ms: took, area: url.pathname.split("/")[2]!.slice(0, 20) });
      send(200, result);
    } catch (error) {
      const [status, message] = failure(error);
      // The refused transaction rolled back, so the refusal is written in one of its own. It never changes the answer.
      const refused = status === 403 ? /^(authorization denied|step-up required): ([a-z_]+\.[a-z_]+)/.exec((error as Error).message) : null;
      if (refused) {
        await withTenant(deps.appPool, token, (tx) => recordDenial(tx, refused[2]!, refused[1] === "step-up required" ? "REQUIRE_STEP_UP" : "DENY"))
          .catch(() => deps.log("console.denial_not_recorded"));
      }
      if (status === 500) deps.log("console.failed", { code: String((error as { code?: unknown }).code ?? "error").slice(0, 20) });
      send(status, { error: message });
    }
  };
}

async function readJson(req: IncomingMessage, max: number): Promise<Record<string, unknown>> {
  if ((req.headers["content-type"] ?? "").split(";")[0]!.trim() !== "application/json") throw new BadRequest("send JSON");
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > max) throw new BadRequest("too large");
    chunks.push(chunk as Buffer);
  }
  let parsed: unknown;
  try { parsed = JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch { throw new BadRequest("not JSON"); }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) throw new BadRequest("send an object");
  return parsed as Record<string, unknown>;
}
