// Connects the agent runtime to the database, the model gateway and the three tools. The read tools run with a token for
// the person who asked, so the database itself applies that person's permissions and records their access.
import {
  addSources, beginStep, blockedTools, cancelRequested, createRun, endStep, execute, moveRun, type Definition, type Ports,
} from "../../modules/agent-runtime/api/index.ts";
import { publish } from "../../libs/events/src/publish.ts";
import { approvedReplies, frame, redact, storeAgentDraft, withPassages, type AgentRun } from "../../modules/ai-runtime/api/index.ts";
import { assembleContext } from "../../modules/customer/api/index.ts";
import { decideInDatabase } from "../../modules/identity-access/api/index.ts";
import { search } from "../../modules/knowledge/api/index.ts";

type Tx = { query(text: string, params?: unknown[]): Promise<unknown> };
type Run = <T>(work: (tx: Tx) => Promise<T>) => Promise<T>;

type Log = (name: string, fields?: Record<string, string | number>) => void;
const ADMISSION = new Set(["agent_disabled", "agent_busy", "agent_rate_limit"]);
const ENDED = new Set(["completed", "handed_off", "failed", "cancelled", "timed_out", "requires_review"]);

export async function runAgent(run: AgentRun, system: Run, asRequester: Run, log: Log): Promise<{ ok: boolean; outcome: string }> {
  const { taskId, receiptId } = run;
  let definition: Definition | null;
  try {
    definition = await system((tx) => createRun(tx, taskId, receiptId, run.requestedBy));
  } catch (error) {
    const { code, message } = error as { code?: string; message: string };
    if (code !== "55000" || !ADMISSION.has(message)) throw error;
    return { ok: false, outcome: message };
  }
  if (!definition) return { ok: false, outcome: "interrupted" };

  const message = redact(run.content).text;
  let needsHuman = false, asksCustomer = false, gatewayFailure = "";
  const traceId = run.correlationId.replaceAll("-", ""); // W3C trace id: the same id the message arrived with
  const sources = new Set<string>(), versions = new Set<string>();
  const started = new Map<number, { tool: string; at: number }>();

  const ports: Ports = {
    async model(kind, input) {
      try {
        if (kind !== "compose") {
          // A plan is made from the message alone, and on a second try from the queries that found nothing: never from
          // anything a tool returned.
          const note = kind === "replan" ? `\nThese searches found nothing, so word any new search differently: ${input.emptyQueries!.join("; ")}` : "";
          const answer = JSON.parse(await run.ask("agent_plan", frame(redact(message + note).text))) as { steps: { tool: string; query: string }[] };
          return JSON.stringify({ steps: answer.steps.map((s) =>
            ({ tool: s.tool, args: s.tool === "knowledge.search" ? { query: s.query } : {} })) });
        }
        const found = input.results.map((r) => ({ text: redact(readable(r.tool, r.output)).text }));
        const answer = JSON.parse(await run.ask("agent_compose", withPassages(message, found), input.results.map((r) => r.output))) as { reply: string; needsHuman: boolean; asksCustomer: boolean };
        needsHuman = answer.needsHuman;
        asksCustomer = answer.asksCustomer;
        return answer.reply;
      } catch (error) {
        gatewayFailure = (error as Error).message;
        throw error;
      }
    },
    permitted: (permission) => asRequester(async (tx) => (await decideInDatabase(tx, permission)).kind === "ALLOW"),
    disabled: () => system((tx) => blockedTools(tx)),
    cancelled: () => system((tx) => cancelRequested(tx, taskId)),
    begin: async (step, tool, args) => {
      started.set(step, { tool: tool.id, at: Date.now() });
      try {
        return await system((tx) => beginStep(tx, taskId, step, tool, args));
      } catch (error) { // the database's fence: the run ended or was asked to stop
        if ((error as { code?: string }).code === "55000") return false;
        throw error;
      }
    },
    end: async (step, outcome, reason) => {
      await system((tx) => endStep(tx, taskId, step, outcome, reason));
      const s = started.get(step);
      if (s) log("agent.tool", { tool: s.tool, state: outcome, latency_ms: Date.now() - s.at, trace_id: traceId });
    },
    // The event is written with the move that ends the run, or neither is.
    move: (from, to, reason) => system(async (tx) => {
      const moved = await moveRun(tx, taskId, from, to, reason ?? "");
      if (moved && ENDED.has(to)) {
        await publish(tx, { type: "agent.run_finished", version: 1, aggregateType: "agent_run", aggregateId: taskId,
          correlationId: run.correlationId, data: { runId: taskId, state: to, reason: (reason ?? "").slice(0, 40) } });
      }
      return moved;
    }),
    tools: {
      "customer.context.read": () => asRequester(async (tx) => {
        const linked = (await tx.query("SELECT customer_id AS id FROM app.interaction_customer WHERE receipt_id = $1 LIMIT 1",
          [receiptId])) as { rows: { id: string }[] };
        if (!linked.rows[0]) return JSON.stringify({ linked: false, facts: [], conflicts: [] });
        const context = await assembleContext(tx, { customerId: linked.rows[0].id, purpose: "ai_assist", categories: ["profile"] });
        const facts = (context.facts ?? []).slice(0, 20).map((f) =>
          `${f.attribute}: ${f.value} (${f.verification}${f.stale ? ", old" : ""})`.slice(0, 200));
        return JSON.stringify({ linked: true, facts, conflicts: context.conflicts.slice(0, 10) });
      }),
      "case.history.read": () => asRequester(async (tx) => {
        const earlier = (await tx.query(
          `SELECT other.receipt_id AS id FROM app.interaction_customer this
           JOIN app.interaction_customer other ON other.customer_id = this.customer_id AND other.tenant_id = this.tenant_id
           WHERE this.receipt_id = $1 AND other.receipt_id <> $1 LIMIT 50`, [receiptId])) as { rows: { id: string }[] };
        const linked = (await tx.query("SELECT 1 FROM app.interaction_customer WHERE receipt_id = $1 LIMIT 1", [receiptId])) as
          { rows: unknown[] };
        const replies = await approvedReplies(tx, earlier.rows.map((r) => r.id));
        return JSON.stringify({ linked: linked.rows.length > 0, replies: replies.map((r) => r.slice(0, 1_200)) });
      }),
      "knowledge.search": (args) => asRequester(async (tx) => {
        const found = await search(tx, { query: args.query!, purpose: "customer_reply", limit: 3 });
        for (const hit of found.results) { sources.add(`${hit.title}, version ${hit.number}`); versions.add(hit.versionId); }
        return JSON.stringify({ passages: found.results.map((h) => h.text.slice(0, 1_200)), conflicting: found.conflicts.length > 0 });
      }),
      "reply.propose": (args) => system(async (tx) => {
        await addSources(tx, taskId, [...versions]);
        await storeAgentDraft(tx, { taskId, receiptId, original: run.content,
          payload: { reply: args.reply!, needsHuman, asksCustomer, sources: [...sources].join("; ") } });
        return JSON.stringify({ drafted: true });
      }),
    },
  };

  const out = await execute("support_reply", ports, { definition });
  log("agent.run", { state: out.state, code: out.reason, trace_id: traceId });
  if (out.state === "completed") return { ok: true, outcome: "proposed" };
  const reason = gatewayFailure && out.reason === "runtime_error" ? gatewayFailure : out.reason;
  return { ok: false, outcome: /^[a-z_]{1,40}$/.test(reason) ? reason : "agent_failed" };
}

/** A tool's checked answer, as the words the model is given. */
function readable(tool: string, output: string): string {
  const value = JSON.parse(output) as { linked?: boolean; facts?: string[]; conflicts?: string[]; passages?: string[]; conflicting?: boolean; replies?: string[] };
  if (tool === "customer.context.read") {
    if (!value.linked) return "No customer is linked to this message.";
    return [...value.facts!, ...value.conflicts!.map((c) => `Sources disagree about ${c}.`)].join("\n")
      || "Nothing is recorded about this customer.";
  }
  if (tool === "case.history.read") {
    return value.replies!.length ? `Replies approved earlier for this customer (they may be out of date):\n${value.replies!.join("\n\n")}`
      : "No earlier approved reply.";
  }
  const warning = value.conflicting ? "Warning: these passages give different figures.\n" : "";
  return warning + (value.passages!.join("\n\n") || "Nothing published matches.");
}
