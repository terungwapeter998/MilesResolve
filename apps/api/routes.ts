// The public API, version 1. This table is the contract: the request handling and /v1/openapi.json are both read from it.
// Responses are built field by field, so a column added inside the platform does not appear here by itself.
import { addNote, createCase, getCase, listCases } from "../../modules/support/api/index.ts";
import type { Tx } from "../../modules/developer/infrastructure/store.ts";

export class ApiError extends Error {
  status: number; code: string;
  constructor(status: number, code: string, message: string) { super(message); this.status = status; this.code = code; }
}
export const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const invalid = (message: string) => new ApiError(400, "invalid_request", message);
const field = (v: unknown, name: string, max: number) => {
  if (typeof v !== "string" || !v.trim() || v.trim().length > max) throw invalid(`${name}: give up to ${max} characters`);
  return v.trim();
};
const only = (body: Record<string, unknown>, allowed: readonly string[]) => {
  const extra = Object.keys(body).filter((k) => !allowed.includes(k));
  if (extra.length) throw invalid("the body holds a field this request does not take");
};

const CASE_FIELDS = ["id", "reference", "subject", "state", "priority", "createdAt", "lastActivityAt", "resolvedAt", "closedAt"] as const;
const shown = (row: unknown) => Object.fromEntries(CASE_FIELDS.filter((f) => f in (row as object))
  .map((f) => [f, (row as Record<string, unknown>)[f]]));

export interface Request { ids: string[]; query: URLSearchParams; body: Record<string, unknown> }
export interface Route {
  method: "GET" | "POST"; path: string; scope: "cases.read" | "cases.write"; summary: string;
  query?: readonly string[]; body?: Record<string, number>; // field: longest
  /** A write: needs an Idempotency-Key, and returns the id of what it made. */
  run?: (tx: Tx, r: Request) => Promise<unknown>;
  write?: (tx: Tx, r: Request) => Promise<{ id: string }>;
}

export const ROUTES: readonly Route[] = [
  { method: "GET", path: "/v1/cases", scope: "cases.read", summary: "Open cases, most urgent first, 50 to a page.", query: ["page"],
    run: async (tx, r) => {
      const page = Number(r.query.get("page") ?? "0");
      if (!Number.isInteger(page) || page < 0 || page > 200) throw invalid("page: 0 to 200");
      const found = await listCases(tx as never, { view: "open", page } as never);
      return { data: (found.cases as unknown[]).map(shown), nextPage: found.more && page < 200 ? page + 1 : null };
    } },
  { method: "GET", path: "/v1/cases/{id}", scope: "cases.read", summary: "One case.",
    run: async (tx, r) => {
      const found = await getCase(tx as never, r.ids[0]!).catch((e) => {
        if ((e as Error).message === "no such case") throw new ApiError(404, "not_found", "no such case");
        throw e;
      });
      return shown((found as { case?: unknown }).case ?? found);
    } },
  { method: "POST", path: "/v1/cases", scope: "cases.write", summary: "Opens a case.", body: { subject: 200 },
    write: async (tx, r) => {
      only(r.body, ["subject"]);
      return (await createCase(tx as never, field(r.body.subject, "subject", 200), null))!;
    } },
  { method: "POST", path: "/v1/cases/{id}/notes", scope: "cases.write", summary: "Adds an internal note to a case.", body: { body: 4000 },
    write: async (tx, r) => {
      only(r.body, ["body"]);
      return (await addNote(tx as never, r.ids[0]!, field(r.body.body, "body", 4000), false)) as { id: string };
    } },
];

export function openapi() {
  const paths: Record<string, Record<string, unknown>> = {};
  for (const route of ROUTES) {
    const parameters = [
      ...(route.path.includes("{id}") ? [{ name: "id", in: "path", required: true, schema: { type: "string", format: "uuid" } }] : []),
      ...(route.query ?? []).map((name) => ({ name, in: "query", required: false, schema: { type: "integer", minimum: 0 } })),
      ...(route.write ? [{ name: "Idempotency-Key", in: "header", required: true, schema: { type: "string", minLength: 8, maxLength: 128 } }] : []),
    ];
    (paths[route.path] ??= {})[route.method.toLowerCase()] = {
      summary: route.summary, "x-scope": route.scope, parameters,
      ...(route.body ? { requestBody: { required: true, content: { "application/json": { schema: {
        type: "object", additionalProperties: false, required: Object.keys(route.body),
        properties: Object.fromEntries(Object.entries(route.body).map(([k, max]) => [k, { type: "string", maxLength: max }])) } } } } } : {}),
      responses: {
        [route.write ? "201" : "200"]: { description: "OK" },
        "400": { description: "invalid_request" }, "401": { description: "unauthorized" }, "403": { description: "forbidden" },
        "404": { description: "not_found" }, "409": { description: "conflict or idempotency_conflict" }, "429": { description: "rate_limited" },
      },
    };
  }
  return {
    openapi: "3.1.0", info: { title: "MilesResolve API", version: "1" }, paths,
    components: { securitySchemes: { key: { type: "http", scheme: "bearer" } } }, security: [{ key: [] }],
  };
}
