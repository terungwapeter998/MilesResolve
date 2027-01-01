// Phase 28 routes: what a workspace sees of its subscription and usage, and what it may ask for.
import * as commercial from "../../modules/commercial/api/index.ts";
import { FORMATS, render } from "../../modules/analytics/api/index.ts";
import type { configurationRoutes } from "./configuration-routes.ts";
import { BadRequest } from "./api.ts"; // used only inside handlers, so the two files may import each other

const bad = () => new BadRequest("a value is missing or malformed");
const UUID = /^[0-9a-f-]{36}$/;
const KINDS = ["subscribe", "change_plan", "cancel", "resume", "pay"] as const;

export const commercialRoutes: typeof configurationRoutes = [
  ["GET", /^\/api\/commercial$/, (tx) => commercial.overview(tx)],
  ["GET", /^\/api\/commercial\/invoices\/([0-9a-f-]{36})$/, async (tx, i) => ({ lines: await commercial.invoiceLines(tx, i.ids[0]!) })],
  ["POST", /^\/api\/commercial\/invoices\/([0-9a-f-]{36})\/file$/, async (tx, i) => {
    const format = FORMATS.find((f) => f === i.body.format);
    if (!format) throw bad();
    const invoice = await commercial.invoiceTable(tx, i.ids[0]!);
    if (!invoice) throw new BadRequest("no such invoice");
    return { filename: `${invoice.number}.${format}`, base64: render(format, invoice.table).toString("base64") };
  }],
  ["POST", /^\/api\/commercial\/requests$/, async (tx, i) => {
    const { kind, planKey, planVersion, invoiceId, provider } = i.body;
    if (!(KINDS as readonly unknown[]).includes(kind)) throw bad();
    const needsPlan = kind === "subscribe" || kind === "change_plan";
    if (needsPlan && (typeof planKey !== "string" || !/^[a-z][a-z0-9_]{1,40}$/.test(planKey) || !Number.isInteger(Number(planVersion)))) throw bad();
    if (kind === "pay" && (typeof invoiceId !== "string" || !UUID.test(invoiceId) || (provider !== "paystack" && provider !== "stripe"))) throw bad();
    await commercial.ask(tx, { kind: kind as commercial.Ask["kind"],
      ...(needsPlan ? { planKey: planKey as string, planVersion: Number(planVersion) } : {}),
      ...(kind === "pay" ? { invoiceId: invoiceId as string, provider: provider as "paystack" | "stripe" } : {}) });
    return { ok: true };
  }],
];
