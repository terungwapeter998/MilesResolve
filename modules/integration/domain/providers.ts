// The provider adapters: pure translations. None sends anything; each only says what to ask for, how to read the answer and
// how to check that a webhook is genuine. All are read only. Writing to a provider is a consequential action and belongs to
// the action gateway (Phase 18), for which no named provider exists yet.
import { createHmac, timingSafeEqual } from "node:crypto";
import type { Manifest } from "./connector.ts";

export interface Page { records: unknown[]; next: string | null }
export interface Hook { externalId: string | null }
type Headers = Record<string, string | string[] | undefined>;

export interface Provider {
  manifest: Manifest;
  headers(token: string): Record<string, string>;
  /** Path and query. `cursor` is what `page` returned last time. */
  listPath(cursor: string | null): string;
  getPath(externalId: string): string;
  page(body: unknown, headers: Record<string, string>): Page | null;
  one(body: unknown): unknown;
  /** True only when the signature holds for one of the secrets (current, then previous). */
  genuine(secrets: string[], headers: Headers, body: Uint8Array, now: number): boolean;
  /** Which customer a genuine webhook is about. Null: nothing this connector follows. */
  hook(body: unknown, headers: Headers): Hook;
}

const PAGE = 100;
const TOLERANCE_SECONDS = 300;
const object = (v: unknown): Record<string, unknown> | null =>
  typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
const id = (v: unknown) => ((typeof v === "string" || typeof v === "number") && /^[A-Za-z0-9_-]{1,100}$/.test(String(v)) ? String(v) : null);
const one = (h: Headers, name: string) => (typeof h[name] === "string" ? (h[name] as string) : "");
const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
const signs = (secrets: string[], algorithm: "sha256" | "sha512", encoding: "hex" | "base64", given: string[], ...parts: (string | Uint8Array)[]) =>
  secrets.slice(0, 2).some((secret) => {
    if (Buffer.byteLength(secret) < 16) return false;
    const h = createHmac(algorithm, secret);
    for (const p of parts) h.update(p);
    const expected = h.digest(encoding);
    return given.some((g) => same(expected, g));
  });
const bearer = (token: string) => ({ authorization: `Bearer ${token}`, accept: "application/json" });
const list = (v: unknown) => (Array.isArray(v) ? v : null);

const stripe: Provider = {
  manifest: {
    id: "stripe", version: 1, provider: "Stripe", apiVersion: "2026-12-16.endive",
    capabilities: ["customers.list", "customers.get", "webhook"], auth: "bearer", host: "api.stripe.com",
    requiredScopes: ["restricted key with read access to customers"],
    mapping: { externalId: ["id"], name: ["name"], email: ["email"], phone: ["phone"], updatedAt: ["created"] },
    docsChecked: "2026-12-31",
    limitations: "Read only. Stripe gives a creation time, not a change time. The single-customer path was not on the pages read.",
  },
  headers: (token) => ({ ...bearer(token), "stripe-version": stripe.manifest.apiVersion }),
  listPath: (cursor) => `/v1/customers?limit=${PAGE}${cursor ? `&starting_after=${encodeURIComponent(cursor)}` : ""}`,
  getPath: (x) => `/v1/customers/${encodeURIComponent(x)}`,
  page(body) {
    const b = object(body), data = list(b?.data);
    if (!b || !data) return null;
    return { records: data, next: b.has_more === true ? id(object(data.at(-1))?.id) : null };
  },
  one: (body) => body,
  genuine(secrets, headers, body, now) {
    const parts = one(headers, "stripe-signature").split(",").map((p) => p.split("=", 2) as [string, string]);
    const t = parts.find(([k]) => k === "t")?.[1] ?? "";
    if (!/^\d{1,12}$/.test(t) || Math.abs(now - Number(t)) > TOLERANCE_SECONDS) return false;
    return signs(secrets, "sha256", "hex", parts.filter(([k]) => k === "v1").map(([, v]) => v ?? ""), `${t}.`, body);
  },
  hook(body) {
    const b = object(body), data = object(object(b?.data)?.object);
    return { externalId: String(b?.type).startsWith("customer.") && data?.object === "customer" ? id(data.id) : null };
  },
};

const shopify: Provider = {
  manifest: {
    id: "shopify", version: 1, provider: "Shopify", apiVersion: "2026-10",
    capabilities: ["customers.list", "customers.get", "webhook"], auth: "shopify_token", host: ".myshopify.com",
    requiredScopes: ["read_customers"],
    mapping: { externalId: ["id"], name: ["first_name", "last_name"], email: ["email"], phone: ["phone"], updatedAt: ["updated_at"] },
    docsChecked: "2026-12-31",
    limitations: "Read only. Uses the REST Admin API, which Shopify calls legacy: new public apps must use GraphQL. Webhooks carry no signed time.",
  },
  headers: (token) => ({ "x-shopify-access-token": token, accept: "application/json" }),
  listPath: (cursor) => `/admin/api/${shopify.manifest.apiVersion}/customers.json?limit=${PAGE}${cursor ? `&page_info=${encodeURIComponent(cursor)}` : ""}`,
  getPath: (x) => `/admin/api/${shopify.manifest.apiVersion}/customers/${encodeURIComponent(x)}.json`,
  page(body, headers) {
    const records = list(object(body)?.customers);
    if (!records) return null;
    // only the cursor is taken from the link: the address is never followed as given
    const next = /<([^>]*)>;\s*rel="next"/.exec(headers.link ?? "")?.[1];
    return { records, next: next ? /[?&]page_info=([^&>]+)/.exec(next)?.[1] ?? null : null };
  },
  one: (body) => object(body)?.customer,
  genuine: (secrets, headers, body) => signs(secrets, "sha256", "base64", [one(headers, "x-shopify-hmac-sha256")], body),
  // The topic header is not signed. It only decides whether to ask Shopify again; the answer comes from Shopify.
  hook: (body, headers) => ({ externalId: one(headers, "x-shopify-topic").startsWith("customers/") ? id(object(body)?.id) : null }),
};

const zendesk: Provider = {
  manifest: {
    id: "zendesk", version: 1, provider: "Zendesk", apiVersion: "v2",
    capabilities: ["customers.list", "customers.get", "webhook"], auth: "bearer", host: ".zendesk.com",
    requiredScopes: ["users:read"],
    mapping: { externalId: ["id"], name: ["name"], email: ["email"], phone: ["phone"], updatedAt: ["updated_at"] },
    docsChecked: "2026-12-31",
    limitations: "Read only. Takes an OAuth access token obtained outside the platform (API tokens are deprecated). The list's paging fields were not confirmed. Zendesk states no signature time limit; five minutes is this platform's.",
  },
  headers: bearer,
  listPath: (cursor) => `/api/v2/users?page%5Bsize%5D=${PAGE}${cursor ? `&page%5Bafter%5D=${encodeURIComponent(cursor)}` : ""}`,
  getPath: (x) => `/api/v2/users/${encodeURIComponent(x)}`,
  page(body) {
    const b = object(body), records = list(b?.users), meta = object(b?.meta);
    if (!records) return null;
    if (!meta) return records.length < PAGE ? { records, next: null } : null; // a full page with no paging fields is not "all"
    return { records, next: meta.has_more === true && typeof meta.after_cursor === "string" ? meta.after_cursor : null };
  },
  one: (body) => object(body)?.user,
  genuine(secrets, headers, body, now) {
    const stamp = one(headers, "x-zendesk-webhook-signature-timestamp"), at = Date.parse(stamp) / 1000;
    if (!Number.isFinite(at) || Math.abs(now - at) > TOLERANCE_SECONDS) return false;
    return signs(secrets, "sha256", "base64", [one(headers, "x-zendesk-webhook-signature")], stamp, body);
  },
  hook(body) {
    const b = object(body);
    return { externalId: String(b?.type).startsWith("zen:event-type:user.") ? id(object(b?.detail)?.id) : null };
  },
};

// Written from memory: Paystack's documentation refused to be read. It is registered as not approved for installation.
const paystack: Provider = {
  manifest: {
    id: "paystack", version: 1, provider: "Paystack", apiVersion: "unversioned",
    capabilities: ["customers.list", "customers.get", "webhook"], auth: "bearer", host: "api.paystack.co",
    requiredScopes: ["secret key"],
    mapping: { externalId: ["customer_code"], name: ["first_name", "last_name"], email: ["email"], phone: ["phone"], updatedAt: ["updatedAt"] },
    docsChecked: null,
    limitations: "NOT CHECKED against provider documentation; not installable until it is. Webhooks carry no time.",
  },
  headers: bearer,
  listPath: (cursor) => `/customer?perPage=${PAGE}&page=${cursor ? Number(cursor) : 1}`,
  getPath: (x) => `/customer/${encodeURIComponent(x)}`,
  page(body) {
    const b = object(body), records = list(b?.data), meta = object(b?.meta);
    if (!records || !meta) return null;
    const page = Number(meta.page), pages = Number(meta.pageCount);
    return { records, next: page < pages ? String(page + 1) : null };
  },
  one: (body) => object(body)?.data,
  genuine: (secrets, headers, body) => signs(secrets, "sha512", "hex", [one(headers, "x-paystack-signature")], body),
  hook(body) {
    const b = object(body), data = object(b?.data);
    return { externalId: id(object(data?.customer)?.customer_code ?? data?.customer_code) };
  },
};

export const providers: Readonly<Record<string, Provider>> = { stripe, shopify, zendesk, paystack };
