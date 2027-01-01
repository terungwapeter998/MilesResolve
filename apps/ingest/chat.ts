// The customer's side of web chat, on the public intake process: one page and four requests. Nothing here lists, searches or
// reads messages; a session can add its own message, fetch what staff wrote to it, and end.
import { readFileSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import * as continuity from "../../modules/continuity/api/index.ts";
import { recordChatMessage } from "../../modules/interaction/api/index.ts";
import { withTenant, type Pool } from "../../libs/tenant-context/src/with-tenant.ts";

export const CHAT = "/chat";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const SECRET = /^[A-Za-z0-9_-]{24}$/;
const MAX_BODY = 12_000, MAX_TEXT = 2_000, MAX_ATTACH_BODY = 1_500_000;
const HEADERS = { "cache-control": "no-store", "x-content-type-options": "nosniff", "referrer-policy": "no-referrer",
  "content-security-policy": "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'" };
const file = (name: string, type: string) => ({ type, body: readFileSync(new URL(`./public/${name}`, import.meta.url)) });
const FILES: Record<string, { type: string; body: Buffer }> = {
  [CHAT]: file("chat.html", "text/html; charset=utf-8"),
  [`${CHAT}/chat.js`]: file("chat.js", "text/javascript; charset=utf-8"),
  [`${CHAT}/chat.css`]: file("chat.css", "text/css; charset=utf-8"),
};

export function createChatHandler(deps: {
  ingressPool: Pool & { query(text: string, params?: unknown[]): Promise<unknown> };
  mintToken(tenant: string): string;
  log(name: string, fields?: Record<string, string | number>): void;
  allow(sender: string): boolean;
  maxInFlight: number;
}) {
  let inFlight = 0;
  return async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const reply = (status: number, body: unknown) =>
      void res.writeHead(status, { ...HEADERS, "content-type": "application/json" }).end(JSON.stringify(body));
    inFlight++;
    try {
      const path = (req.url ?? "").split("?")[0]!;
      const page = req.method === "GET" ? FILES[path] : undefined;
      if (page) return void res.writeHead(200, { ...HEADERS, "content-type": page.type }).end(page.body);
      const action = /^\/chat\/v1\/(open|send|poll|end|attach)$/.exec(path)?.[1];
      if (!action || req.method !== "POST") return reply(404, { error: "not_found" });
      if (inFlight > deps.maxInFlight || !deps.allow(req.socket.remoteAddress ?? "")) return reply(429, { error: "try_again" });
      // a page on another site cannot send this content type without a preflight, which is never answered
      if (!(req.headers["content-type"] ?? "").startsWith("application/json")) return reply(415, { error: "unsupported_media_type" });
      const chunks: Buffer[] = [];
      let size = 0;
      for await (const chunk of req) {
        size += (chunk as Buffer).length;
        if (size > (action === "attach" ? MAX_ATTACH_BODY : MAX_BODY)) return reply(413, { error: "too_large" });
        chunks.push(chunk as Buffer);
      }
      let body: Record<string, unknown>;
      try { body = JSON.parse(Buffer.concat(chunks).toString("utf8")) ?? {}; } catch { return reply(400, { error: "bad_request" }); }
      const { session, secret } = body;
      if (typeof session !== "string" || !UUID.test(session) || typeof secret !== "string" || !SECRET.test(secret)) {
        return reply(400, { error: "bad_request" });
      }
      const tenant = await continuity.chatWorkspace(deps.ingressPool, session);
      if (!tenant) return reply(410, { error: "ended" });
      const inTenant = <T>(work: Parameters<typeof withTenant<T>>[2]) => withTenant(deps.ingressPool, deps.mintToken(tenant), work);

      if (action === "open") return reply(200, await inTenant((tx) => continuity.openChat(tx, session, secret)));
      if (action === "end") {
        await inTenant((tx) => continuity.endChat(tx, session, secret));
        return reply(200, { ok: true });
      }
      if (action === "poll") {
        const after = Number.isInteger(body.after) && (body.after as number) >= 0 ? body.after as number : 0;
        const seen = Number.isInteger(body.seen) && (body.seen as number) >= 0 ? body.seen as number : 0;
        return reply(200, await inTenant((tx) => continuity.chatPoll(tx, session, secret, after, seen)));
      }
      if (action === "attach") {
        const { filename, data } = body;
        if (typeof filename !== "string" || typeof data !== "string" || !/^[A-Za-z0-9+/]*={0,2}$/.test(data)) {
          return reply(400, { error: "bad_request" });
        }
        await inTenant(async (tx) => {
          await continuity.chatSend(tx, session, secret); // the same checks, limits and lock as a message
          await continuity.storeAttachment(tx, session, filename, Buffer.from(data, "base64"));
        });
        return reply(202, { ok: true });
      }
      const { messageId, text } = body;
      if (typeof messageId !== "string" || !UUID.test(messageId) || typeof text !== "string" || text.trim() === ""
          || text.length > MAX_TEXT || text.includes("\u0000")) return reply(400, { error: "bad_request" });
      await inTenant(async (tx) => {
        const connectionId = await continuity.chatSend(tx, session, secret);
        const receiptId = await recordChatMessage(tx, { connectionId, sessionId: session, messageId, text: text.trim() });
        if (receiptId) await continuity.chatRecorded(tx, session, receiptId); // a resend of the same message is stored once
      });
      reply(202, { ok: true });
    } catch (error) {
      const code = (error as { code?: unknown }).code;
      // one answer for wrong, used, expired and ended: none of them says which
      if (code === "55000" || code === "42501") return reply(410, { error: "ended" });
      if (code === "MR429") return reply(429, { error: "try_again" });
      if (code === "MR415") return reply(415, { error: "unsupported_file" });
      deps.log("chat.failed", { code: String(code ?? "error").slice(0, 20) });
      if (!res.headersSent) reply(503, { error: "unavailable" });
    } finally {
      inFlight--;
    }
  };
}
