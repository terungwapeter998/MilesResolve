// Console routes for pausing agent runs and for conversation summaries. The host connects modules that do not import each
// other: BC-03 says which messages belong together, BC-07 summarises them.
import { randomUUID } from "node:crypto";
import { publish } from "../../libs/events/src/publish.ts";
import { cancelRun, pauseRun, resumeRun } from "../../modules/agent-runtime/api/index.ts";
import { requestSummary, summaryFor, taskTrace } from "../../modules/ai-runtime/api/index.ts";
import { conversations } from "../../modules/interaction/api/index.ts";
import { BadRequest } from "./api.ts"; // used only inside handlers, so the two files may import each other

type Tx = { query(text: string, params?: unknown[]): Promise<unknown> };
type Input = { ids: string[]; query: URLSearchParams; body: Record<string, unknown> };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const uuid = (v: unknown) => {
  if (typeof v !== "string" || !UUID.test(v)) throw new BadRequest("an id is missing or malformed");
  return v;
};

async function conversation(tx: Tx, containing: string) {
  const [found] = (await conversations(tx, { containing })).conversations;
  if (!found) throw new Error("no such conversation");
  return found;
}

/** A paused run is ended by the person's own statement, so it is announced here: no worker will. */
async function stop(tx: Tx, taskId: string) {
  if (await cancelRun(tx, taskId) !== "stopped") return;
  const { task } = await taskTrace(tx, taskId);
  await publish(tx, { type: "agent.run_finished", version: 1, aggregateType: "agent_run", aggregateId: taskId,
    correlationId: (task as { correlationId: string }).correlationId, data: { runId: taskId, state: "cancelled", reason: "cancelled" } });
}

export const aiOptionRoutes: [method: string, path: RegExp, run: (tx: Tx, input: Input) => Promise<unknown>][] = [
  ["POST", /^\/api\/agent\/runs\/([^/]+)\/cancel$/, (tx, i) => stop(tx, uuid(i.ids[0]))],
  ["POST", /^\/api\/agent\/runs\/([^/]+)\/pause$/, (tx, i) => pauseRun(tx, uuid(i.ids[0]))],
  ["POST", /^\/api\/agent\/runs\/([^/]+)\/resume$/, (tx, i) => resumeRun(tx, uuid(i.ids[0]))],
  ["GET", /^\/api\/conversations\/([^/]+)\/summary$/, async (tx, i) => {
    const found = await conversation(tx, uuid(i.ids[0]));
    const summary = await summaryFor(tx, found.id);
    // Messages that arrived since are not in it, and the page says so.
    return { summary, current: summary !== null && found.receiptIds.every((id) => summary.receiptIds.includes(id)) };
  }],
  ["POST", /^\/api\/conversations\/([^/]+)\/summary$/, async (tx, i) => {
    const found = await conversation(tx, uuid(i.ids[0]));
    // The newest come first; a summary reads them oldest first.
    return { id: await requestSummary(tx, found.id, [...found.receiptIds].reverse(), randomUUID()) };
  }],
];
