// Phase 26 routes: governance registers, holds, consent, privacy requests, incidents, evidence and access reviews.
import * as gov from "../../modules/governance/api/index.ts";
import { eraseCustomer } from "../../modules/customer/api/index.ts";
import { requestOperation } from "../../modules/execution/api/index.ts";
import type { configurationRoutes } from "./configuration-routes.ts";
import { BadRequest } from "./api.ts"; // used only inside handlers, so the two files may import each other

const ID = "([0-9a-f-]{36})";
const bad = () => new BadRequest("a value is missing or malformed");
const text = (v: unknown, max = 1000) => {
  if (typeof v !== "string" || v.length === 0 || v.length > max) throw bad();
  return v;
};
const optional = (v: unknown, max = 1000) => v === undefined || v === null || v === "" ? null : text(v, max);
const uuid = (v: unknown) => {
  const s = text(v, 36);
  if (!/^[0-9a-f-]{36}$/.test(s)) throw bad();
  return s;
};
const day = (v: unknown) => {
  const s = text(v, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(Date.parse(s))) throw bad();
  return s;
};
const instant = (v: unknown) => {
  const d = new Date(text(v, 40));
  if (Number.isNaN(d.getTime())) throw bad();
  return d;
};
const list = (v: unknown) => (typeof v === "string" ? v.split(",") : Array.isArray(v) ? v : [])
  .map((x) => String(x).trim()).filter((x) => x.length > 0 && x.length <= 40).slice(0, 50);
const ok = { ok: true };
const id = (ids: (string | undefined)[], at = 0) => uuid(ids[at]);

export const governanceRoutes: typeof configurationRoutes = [
  ["GET", /^\/api\/governance$/, (tx) => gov.overview(tx)],
  ["POST", /^\/api\/governance\/setting$/, async (tx, i) => {
    await gov.setSetting(tx, i.body.requireApprovedSupplier === true, list(i.body.allowedRegions));
    return ok;
  }],
  ["POST", /^\/api\/governance\/simulate$/, (tx, i) => gov.simulate(tx, list(i.body.allowedRegions))],
  ["GET", /^\/api\/governance\/registers\/([a-z_]{1,30})$/, async (tx, i) => ({ records: await gov.records(tx, text(i.ids[0], 30)) })],
  ["POST", /^\/api\/governance\/registers\/([a-z_]{1,30})$/, async (tx, i) => {
    const body = i.body.body;
    if (typeof body !== "object" || body === null || Array.isArray(body)) throw bad();
    await gov.saveRecord(tx, text(i.ids[0], 30), { key: text(i.body.key, 60), body: body as Record<string, unknown>,
      reviewDue: i.body.reviewDue ? day(i.body.reviewDue) : null, reason: text(i.body.reason) });
    return ok;
  }],
  ["POST", new RegExp(`^/api/governance/records/${ID}/state$`), async (tx, i) => {
    await gov.moveRecord(tx, id(i.ids), text(i.body.state, 12));
    return ok;
  }],
  ["GET", /^\/api\/governance\/holds$/, async (tx) => ({ holds: await gov.holds(tx) })],
  ["POST", /^\/api\/governance\/holds$/, async (tx, i) => {
    const b = i.body;
    await gov.placeHold(tx, { scope: text(b.scope, 10), subjectId: b.subjectId ? uuid(b.subjectId) : null, matter: text(b.matter, 200),
      authority: text(b.authority, 200), reason: text(b.reason), reviewDue: day(b.reviewDue) });
    return ok;
  }],
  ["POST", new RegExp(`^/api/governance/holds/${ID}/ask-release$`), async (tx, i) => {
    await gov.askRelease(tx, id(i.ids), text(i.body.reason));
    return ok;
  }],
  ["POST", new RegExp(`^/api/governance/holds/${ID}/release$`), async (tx, i) => {
    await gov.release(tx, id(i.ids));
    return ok;
  }],
  ["GET", new RegExp(`^/api/governance/customers/${ID}$`), (tx, i) => gov.permissionsOf(tx, id(i.ids))],
  ["GET", new RegExp(`^/api/governance/customers/${ID}/discovery$`), async (tx, i) => ({ found: await gov.discover(tx, id(i.ids)) })],
  ["POST", /^\/api\/governance\/consents$/, async (tx, i) => {
    const b = i.body;
    await gov.recordConsent(tx, { customerId: uuid(b.customerId), purpose: text(b.purpose, 60), status: text(b.status, 10),
      wordingVersion: text(b.wordingVersion, 40), collectedVia: text(b.collectedVia, 60), jurisdiction: text(b.jurisdiction, 10),
      evidence: text(b.evidence, 500), expiresOn: b.expiresOn ? day(b.expiresOn) : null });
    return ok;
  }],
  ["POST", /^\/api\/governance\/restrictions$/, async (tx, i) => {
    const b = i.body;
    await gov.restrict(tx, { customerId: uuid(b.customerId), processing: text(b.processing, 20), restricted: b.restricted === true,
      basis: text(b.basis, 500) });
    return ok;
  }],
  ["GET", /^\/api\/governance\/requests$/, async (tx) => ({ requests: await gov.requests(tx) })],
  ["POST", /^\/api\/governance\/requests$/, async (tx, i) => {
    const b = i.body;
    await gov.openRequest(tx, { kind: text(b.kind, 20), customerId: b.customerId ? uuid(b.customerId) : null,
      receivedVia: text(b.receivedVia, 60), requester: text(b.requester, 16), jurisdiction: text(b.jurisdiction, 10),
      dueOn: day(b.dueOn), dueBasis: text(b.dueBasis, 300) });
    return ok;
  }],
  ["POST", new RegExp(`^/api/governance/requests/${ID}/state$`), async (tx, i) => {
    await gov.moveRequest(tx, id(i.ids), text(i.body.state, 20), { customerId: i.body.customerId ? uuid(i.body.customerId) : null,
      verification: optional(i.body.verification, 500), note: optional(i.body.note) });
    return ok;
  }],
  ["POST", new RegExp(`^/api/governance/requests/${ID}/steps/([a-z_]{2,40})$`), async (tx, i) => {
    await gov.setStep(tx, id(i.ids), text(i.ids[1], 40), text(i.body.status, 20), optional(i.body.evidence, 500));
    return ok;
  }],
  ["POST", new RegExp(`^/api/governance/requests/${ID}/erase-record$`), async (tx, i) => {
    const customer = await gov.customerToErase(tx, id(i.ids));
    await eraseCustomer(tx, customer, `privacy request ${id(i.ids)}`);
    return ok;
  }],
  // asks another system to erase, as an action of the Phase 18 gateway: approved, signed, retried and checked there
  ["POST", new RegExp(`^/api/governance/requests/${ID}/deletions$`), async (tx, i) => {
    const request = id(i.ids), targetSystem = text(i.body.targetSystem, 60);
    await gov.mayAskToErase(tx, request, targetSystem);
    const note = optional(i.body.note, 500);
    const action = await requestOperation(tx, { operation: "privacy.erasure_request",
      args: { requestReference: request, targetSystem, subjectReference: text(i.body.subjectReference, 200), ...(note ? { note } : {}) },
      reason: `erasure asked for under privacy request ${request}` });
    await gov.linkDeletion(tx, request, action.id, targetSystem);
    return action;
  }],
  ["POST", new RegExp(`^/api/governance/requests/${ID}/package$`), (tx, i) => gov.accessPackage(tx, id(i.ids))],
  ["GET", /^\/api\/governance\/incidents$/, async (tx) => ({ incidents: await gov.incidents(tx) })],
  ["POST", /^\/api\/governance\/incidents$/, async (tx, i) => {
    await gov.openIncident(tx, { class: text(i.body.class, 30), severity: text(i.body.severity, 10), title: text(i.body.title, 200),
      discoveredAt: instant(i.body.discoveredAt) });
    return ok;
  }],
  ["POST", new RegExp(`^/api/governance/incidents/${ID}$`), async (tx, i) => {
    await gov.updateIncident(tx, id(i.ids), { state: optional(i.body.state, 20), class: optional(i.body.class, 30),
      notifyBy: i.body.notifyBy ? instant(i.body.notifyBy) : null });
    return ok;
  }],
  ["POST", new RegExp(`^/api/governance/incidents/${ID}/entries$`), async (tx, i) => {
    await gov.addEntry(tx, id(i.ids), { kind: text(i.body.kind, 30), confirmed: i.body.confirmed === true, note: text(i.body.note, 4000),
      corrects: Number.isInteger(i.body.corrects) ? Number(i.body.corrects) : null });
    return ok;
  }],
  ["GET", /^\/api\/governance\/evidence$/, async (tx) => ({ evidence: await gov.evidence(tx) })],
  ["POST", /^\/api\/governance\/evidence$/, async (tx, i) => {
    const b = i.body;
    await gov.addEvidence(tx, { controlKey: text(b.controlKey, 60), periodStart: day(b.periodStart), periodEnd: day(b.periodEnd),
      result: text(b.result, 10), source: text(b.source, 300), sha256: optional(b.sha256, 64), note: text(b.note, 2000) });
    return ok;
  }],
  ["POST", new RegExp(`^/api/governance/evidence/${ID}/review$`), async (tx, i) => {
    await gov.reviewEvidence(tx, id(i.ids));
    return ok;
  }],
  ["POST", /^\/api\/governance\/evidence-package$/, (tx) => gov.evidencePackage(tx)],
  ["GET", /^\/api\/governance\/access-reviews$/, async (tx) => ({ items: await gov.accessReviews(tx) })],
  ["POST", /^\/api\/governance\/access-reviews$/, async (tx) => {
    await gov.openAccessReview(tx);
    return ok;
  }],
  ["POST", new RegExp(`^/api/governance/access-reviews/${ID}/${ID}$`), async (tx, i) => {
    await gov.decideAccess(tx, id(i.ids), id(i.ids, 1), text(i.body.decision, 6));
    return ok;
  }],
];
