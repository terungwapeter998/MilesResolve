// The console's people pages: members, roles and the security event view. It wraps the console handler, so it needs no change
// there. Every route names the permission it needs; the permission is asked of the database before the route runs, and the
// database triggers check each change again.
import { readFileSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { withTenant, type Pool, type Tx } from "../../libs/tenant-context/src/with-tenant.ts";
import {
  assignRole, changeMemberStatus, inviteMember, listMembers, listRoles, recordDenial, requirePermission, revokeRole, ROLES,
  securityEvents, type Directory, type Permission,
} from "../../modules/identity-access/api/index.ts";
import { BadRequest, failure } from "./api.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const MAX_BODY = 4096;
const uuid = (v: unknown) => {
  if (typeof v !== "string" || !UUID.test(v)) throw new BadRequest("an id is missing or malformed");
  return v;
};

interface Deps {
  appPool: Pool;
  directory: Directory;
  /** The console's own sign-in provider: a client never names one. */
  provider: string;
  log: (name: string, fields?: Record<string, string | number>) => void;
}
type Input = { ids: string[]; body: Record<string, unknown> };
export interface IdentityRoute {
  method: "GET" | "POST";
  path: RegExp;
  permission: Permission;
  run: (tx: Tx, input: Input, deps: Deps) => Promise<unknown>;
}

export const IDENTITY_ROUTES: readonly IdentityRoute[] = [
  { method: "GET", path: /^\/api\/people\/members$/, permission: "membership.read", run: async (tx, _i, deps) => {
    const members = await listMembers(tx);
    const subjects = await deps.directory.subjects(deps.provider, members.map((m) => m.principalId));
    return members.map((m) => ({ ...m, subject: subjects.get(m.principalId) ?? null }));
  } },
  { method: "GET", path: /^\/api\/people\/roles$/, permission: "membership.read", run: (tx) => listRoles(tx) },
  { method: "POST", path: /^\/api\/people\/members$/, permission: "membership.invite", run: async (tx, i, deps) => {
    const { subject, servicePrincipalId } = i.body;
    if (servicePrincipalId !== undefined) {
      const id = uuid(servicePrincipalId);
      if (!(await deps.directory.isActiveService(id))) throw new BadRequest("there is no such service");
      return inviteMember(tx, id);
    }
    // The provider's stable id for the person, never an email address.
    if (typeof subject !== "string" || !subject.trim() || subject.length > 255 || subject.includes("@") || subject.includes("\0")) {
      throw new BadRequest("give the person's id at the sign-in provider, not an email address");
    }
    return inviteMember(tx, await deps.directory.provisionHuman(deps.provider, subject.trim()));
  } },
  { method: "POST", path: /^\/api\/people\/members\/([^/]+)\/status$/, permission: "membership.change_status", run: (tx, i) => {
    const status = i.body.status;
    if (status !== "active" && status !== "suspended" && status !== "revoked") throw new BadRequest("choose a status");
    return changeMemberStatus(tx, uuid(i.ids[0]), status);
  } },
  { method: "POST", path: /^\/api\/people\/members\/([^/]+)\/roles$/, permission: "role.assign", run: (tx, i) => {
    const role = i.body.role;
    if (typeof role !== "string" || !Object.hasOwn(ROLES, role)) throw new BadRequest("choose a role");
    return assignRole(tx, uuid(i.ids[0]), role);
  } },
  { method: "POST", path: /^\/api\/people\/roles\/([^/]+)\/revoke$/, permission: "role.revoke",
    run: (tx, i) => revokeRole(tx, uuid(i.ids[0])) },
  { method: "GET", path: /^\/api\/people\/security-events$/, permission: "security_event.read", run: (tx) => securityEvents(tx) },
];

const file = (name: string, type: string) => [type, readFileSync(new URL(`public/${name}`, import.meta.url))] as const;
const HEADERS = {
  "content-security-policy": "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
  "x-content-type-options": "nosniff", "referrer-policy": "no-referrer", "cache-control": "no-store",
};

export function withIdentityRoutes(next: (req: IncomingMessage, res: ServerResponse) => Promise<void>, deps: Deps) {
  const pages: Record<string, readonly [string, Buffer]> = {
    "/people.html": file("people.html", "text/html; charset=utf-8"),
    "/people.js": file("people.js", "text/javascript; charset=utf-8"),
  };
  return async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const path = new URL(req.url ?? "/", "http://local").pathname;
    const page = req.method === "GET" && Object.hasOwn(pages, path) ? pages[path] : undefined;
    if (!page && !path.startsWith("/api/people/")) return next(req, res);
    for (const [k, v] of Object.entries(HEADERS)) res.setHeader(k, v);
    if (page) return void res.writeHead(200, { "content-type": page[0] }).end(page[1]);
    const send = (status: number, body: unknown) => {
      res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body ?? {}));
    };
    const route = IDENTITY_ROUTES.find((r) => r.method === req.method && r.path.test(path));
    if (!route) return send(404, { error: "not found" });
    const token = /^Bearer ([A-Za-z0-9_.-]{20,2048})$/.exec(req.headers.authorization ?? "")?.[1];
    if (!token) return send(401, { error: "sign in first" });
    try {
      const body = req.method === "POST" ? await readJson(req) : {};
      const input: Input = { ids: route.path.exec(path)!.slice(1), body };
      const result = await withTenant(deps.appPool, token, async (tx) => {
        const who = (await tx.query("SELECT app.current_principal() AS who")) as { rows: { who: string | null }[] };
        if (!who.rows[0]?.who) throw Object.assign(new Error("no person"), { code: "42501" });
        await requirePermission(tx, route.permission);
        return route.run(tx, input, deps);
      });
      send(200, result);
    } catch (error) {
      const [status, message] = failure(error);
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

async function readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  if ((req.headers["content-type"] ?? "").split(";")[0]!.trim() !== "application/json") throw new BadRequest("send JSON");
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > MAX_BODY) throw new BadRequest("too large");
    chunks.push(chunk as Buffer);
  }
  let parsed: unknown;
  try { parsed = JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch { throw new BadRequest("not JSON"); }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) throw new BadRequest("send an object");
  return parsed as Record<string, unknown>;
}
