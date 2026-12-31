// Console routes for interpretations, conversations and knowledge upkeep. The host connects modules that do not import each
// other: BC-03 says which messages belong together, BC-08 what they are about, BC-07 which drafts wait, BC-06 what still holds.
import { pendingProposals } from "../../modules/ai-runtime/api/index.ts";
import { conversations } from "../../modules/interaction/api/index.ts";
import { correct, correctionChoices, findingsFor, reviewQueue } from "../../modules/interpretation/api/index.ts";
import { knowledgeLanguages, library, noLongerCitable, reminders, retrieval, retrievals, setKnowledgeLanguages, setReviewBy } from "../../modules/knowledge/api/index.ts";
import { BadRequest } from "./api.ts"; // used only inside handlers, so the two files may import each other

type Tx = { query(text: string, params?: unknown[]): Promise<unknown> };
type Input = { ids: string[]; query: URLSearchParams; body: Record<string, unknown> };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const uuid = (v: unknown) => {
  if (typeof v !== "string" || !UUID.test(v)) throw new BadRequest("an id is missing or malformed");
  return v;
};
const page = (query: URLSearchParams) => {
  const n = Number(query.get("page") ?? 0);
  if (!Number.isInteger(n) || n < 0 || n > 10_000) throw new BadRequest("a number is out of range");
  return n;
};
const codes = (v: unknown) => {
  if (!Array.isArray(v) || v.length > 40 || v.some((c) => typeof c !== "string")) throw new BadRequest("choose codes");
  return v as string[];
};
const day = (v: unknown) => {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v) || Number.isNaN(Date.parse(v))
      || new Date(v).toISOString().slice(0, 10) !== v) throw new BadRequest("a date is missing or malformed");
  return v;
};

/** Pending drafts that cite something no longer served to customers. They cannot be approved; this says why. */
async function staleDrafts(tx: Tx) {
  const drafts = (await pendingProposals(tx) as unknown as { id: string; kind: string; receiptId: string;
    payload: { citations?: { versionId: string; title: string; number: number }[] } }[])
    .filter((d) => d.kind === "cited_reply");
  const gone = await noLongerCitable(tx, [...new Set(drafts.flatMap((d) => d.payload.citations?.map((c) => c.versionId) ?? []))]);
  return drafts.flatMap((d) => {
    const stale = (d.payload.citations ?? []).filter((c) => gone.has(c.versionId)).map((c) => ({ title: c.title, number: c.number }));
    return stale.length ? [{ proposalId: d.id, receiptId: d.receiptId, stale }] : [];
  });
}

export const knowledgeRoutes: [method: string, path: RegExp, run: (tx: Tx, input: Input) => Promise<unknown>][] = [
  ["GET", /^\/api\/interpretations\/review$/, async (tx) => ({ waiting: await reviewQueue(tx), choices: correctionChoices })],
  ["POST", /^\/api\/interpretations\/([^/]+)\/corrections$/, async (tx, i) => {
    const id = await correct(tx, uuid(i.ids[0]), { intents: codes(i.body.intents), topics: codes(i.body.topics),
      languages: codes(i.body.languages), urgency: codes(i.body.urgency) });
    if (!id) throw new BadRequest("choose at least one intent, and only listed codes");
    return { id };
  }],
  ["GET", /^\/api\/conversations$/, (tx, i) => conversations(tx, { page: page(i.query) })],
  ["GET", /^\/api\/conversations\/([^/]+)$/, async (tx, i) => {
    const [conversation] = (await conversations(tx, { containing: uuid(i.ids[0]) })).conversations;
    if (!conversation) throw new Error("no such conversation");
    return { conversation, findings: await findingsFor(tx, conversation.receiptIds) };
  }],
  ["GET", /^\/api\/knowledge\/languages$/, (tx) => knowledgeLanguages(tx)],
  ["POST", /^\/api\/knowledge\/languages$/, (tx, i) => setKnowledgeLanguages(tx, codes(i.body.languages))],
  ["GET", /^\/api\/knowledge\/library$/, (tx, i) => library(tx, page(i.query))],
  ["GET", /^\/api\/knowledge\/reminders$/, (tx) => reminders(tx)],
  ["GET", /^\/api\/knowledge\/retrievals$/, (tx) => retrievals(tx)],
  ["GET", /^\/api\/knowledge\/retrievals\/([^/]+)$/, (tx, i) => retrieval(tx, uuid(i.ids[0]))],
  ["GET", /^\/api\/knowledge\/stale-drafts$/, (tx) => staleDrafts(tx)],
  ["POST", /^\/api\/knowledge\/documents\/([^/]+)\/review-by$/, (tx, i) => setReviewBy(tx, uuid(i.ids[0]), day(i.body.date))],
];
