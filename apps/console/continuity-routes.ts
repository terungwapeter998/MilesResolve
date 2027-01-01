// Phase 24 routes: stored conversations, handoff codes, takeover and contact withdrawal. Loaded by api.ts.
import { randomUUID } from "node:crypto";
import * as continuity from "../../modules/continuity/api/index.ts";
import { requestTranslation, translationsFor } from "../../modules/ai-runtime/api/index.ts";
import { openMessage } from "../../modules/interaction/api/index.ts";
import type { configurationRoutes } from "./configuration-routes.ts";
import { BadRequest } from "./api.ts"; // used only inside handlers, so the two files may import each other

const ID = "([0-9a-f-]{36})";
const badRequest = () => new BadRequest("a value is missing or malformed");
const text = (v: unknown, max = 500) => {
  if (typeof v !== "string" || v.length === 0 || v.length > max) throw badRequest();
  return v;
};
const uuid = (v: unknown) => {
  const s = text(v, 36);
  if (!new RegExp(`^${ID}$`).test(s)) throw badRequest();
  return s;
};

export const continuityRoutes: typeof configurationRoutes = [
  ["GET", /^\/api\/continuity\/conversations$/, async (tx) => {
    const found = await continuity.list(tx); // checks support.read
    const channels = (await tx.query("SELECT id, label, channel FROM app.inbound_connection WHERE state = 'active' ORDER BY label")) as
      { rows: { id: string; label: string; channel: string }[] };
    return { conversations: found, channels: channels.rows, capabilities: continuity.CHANNELS };
  }],
  ["POST", /^\/api\/continuity\/associate$/, async (tx) => {
    await tx.query("SELECT app.require('support.work')");
    return { placed: await continuity.associatePending(tx) };
  }],
  ["GET", new RegExp(`^/api/continuity/conversations/${ID}$`), async (tx, i) => {
    const found = await continuity.context(tx, uuid(i.ids[0]));
    if (!found) throw new Error("no such conversation");
    return found;
  }],
  ["POST", new RegExp(`^/api/continuity/conversations/${ID}/handling$`), async (tx, i) => {
    if (typeof i.body.human !== "boolean" || !Number.isInteger(i.body.epoch)) throw badRequest();
    return continuity.setHandling(tx, uuid(i.ids[0]), i.body.human, i.body.epoch as number);
  }],
  ["POST", new RegExp(`^/api/continuity/conversations/${ID}/messages$`), async (tx, i) => {
    await continuity.confirm(tx, uuid(i.body.receiptId), uuid(i.ids[0]));
    return { ok: true };
  }],
  ["POST", new RegExp(`^/api/continuity/conversations/${ID}/separate$`), (tx, i) =>
    continuity.separate(tx, uuid(i.body.receiptId), uuid(i.ids[0]))],
  ["POST", new RegExp(`^/api/continuity/conversations/${ID}/handoffs$`), (tx, i) =>
    continuity.offerHandoff(tx, uuid(i.ids[0]), uuid(i.body.connectionId), text(i.body.reason), i.body.hours as number)],
  ["POST", new RegExp(`^/api/continuity/handoffs/${ID}/cancel$`), async (tx, i) => {
    await continuity.cancelHandoff(tx, uuid(i.ids[0]));
    return { ok: true };
  }],
  ["POST", /^\/api\/continuity\/handoffs\/redeem$/, (tx, i) =>
    continuity.redeemHandoff(tx, uuid(i.body.receiptId), text(i.body.code, 100))],
  ["POST", new RegExp(`^/api/continuity/conversations/${ID}/chats$`), (tx, i) =>
    continuity.inviteChat(tx, uuid(i.ids[0]), uuid(i.body.connectionId), text(i.body.reason), i.body.hours as number)],
  ["POST", new RegExp(`^/api/continuity/chats/${ID}/replies$`), async (tx, i) => {
    await continuity.replyInChat(tx, uuid(i.ids[0]), text(i.body.text, 4000));
    return { ok: true };
  }],
  ["POST", new RegExp(`^/api/continuity/chats/${ID}/end$`), async (tx, i) => {
    await continuity.endChatByStaff(tx, uuid(i.ids[0]));
    return { ok: true };
  }],
  ["POST", new RegExp(`^/api/continuity/replies/${ID}/fallback$`), async (tx, i) => {
    await continuity.arrangeFallback(tx, uuid(i.ids[0]), uuid(i.body.primaryId));
    return { ok: true };
  }],
  ["GET", new RegExp(`^/api/continuity/attachments/${ID}$`), (tx, i) => continuity.attachmentFile(tx, uuid(i.ids[0]))],
  ["POST", new RegExp(`^/api/continuity/messages/${ID}/translations$`), async (tx, i) => {
    await tx.query("SELECT app.require('support.work')");
    const language = text(i.body.language, 3);
    if (!/^[a-z]{2,3}$/.test(language)) throw badRequest();
    const draft = i.body.text === undefined || i.body.text === "" ? null : text(i.body.text, 4000);
    const receiptId = uuid(i.ids[0]);
    await openMessage(tx, receiptId); // a translation is the message's words: the same permission, and the same access record
    return { taskId: await requestTranslation(tx, receiptId, language, draft, randomUUID()) };
  }],
  ["GET", new RegExp(`^/api/continuity/messages/${ID}/translations$`), async (tx, i) => {
    await tx.query("SELECT app.require('support.read')");
    const receiptId = uuid(i.ids[0]);
    await openMessage(tx, receiptId);
    return { translations: await translationsFor(tx, [receiptId]) };
  }],
  ["POST", /^\/api\/continuity\/preferences$/, async (tx, i) => {
    await continuity.recordPreference(tx, uuid(i.body.customerId), text(i.body.channel, 10), text(i.body.status, 10), text(i.body.source));
    return { ok: true };
  }],
];
