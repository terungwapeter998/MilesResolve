// Connects the agent runtime to the database, the model gateway and the three tools. The read tools run with a token for
// the person who asked, so the database itself applies that person's permissions and records their access.
import {
  beginStep, blockedTools, cancelRequested, createRun, endStep, execute, moveRun, type Ports,
} from "../../modules/agent-runtime/api/index.ts";
import { frame, redact, storeAgentDraft, withPassages, type AgentRun } from "../../modules/ai-runtime/api/index.ts";
import { assembleContext } from "../../modules/customer/api/index.ts";
import { decideInDatabase } from "../../modules/identity-access/api/index.ts";
import { search } from "../../modules/knowledge/api/index.ts";

type Tx = { query(text: string, params?: unknown[]): Promise<unknown> };
type Run = <T>(work: (tx: Tx) => Promise<T>) => Promise<T>;

export async function runAgent(run: AgentRun, system: Run, asRequester: Run): Promise<{ ok: boolean; outcome: string }> {
  const { taskId, receiptId } = run;
  if (!(await system((tx) => createRun(tx, taskId, receiptId, run.requestedBy)))) return { ok: false, outcome: "interrupted" };

  const message = redact(run.content).text;
  let needsHuman = false, gatewayFailure = "";
  const sources = new Set<string>();

  const ports: Ports = {
    async model(kind, input) {
      try {
        if (kind === "plan") {
          // The plan is made from the message alone: no tool has run, so nothing retrieved can influence it.
          const answer = JSON.parse(await run.ask("agent_plan", frame(message))) as { steps: { tool: string; query: string }[] };
          return JSON.stringify({ steps: answer.steps.map((s) =>
            ({ tool: s.tool, args: s.tool === "knowledge.search" ? { query: s.query } : {} })) });
        }
        const found = input.results.map((r) => ({ text: redact(r.output).text }));
        const answer = JSON.parse(await run.ask("agent_compose", withPassages(message, found), input.results.map((r) => r.output))) as { reply: string; needsHuman: boolean };
        needsHuman = answer.needsHuman;
        return answer.reply;
      } catch (error) {
        gatewayFailure = (error as Error).message;
        throw error;
      }
    },
    permitted: (permission) => asRequester(async (tx) => (await decideInDatabase(tx, permission)).kind === "ALLOW"),
    disabled: () => system((tx) => blockedTools(tx)),
    cancelled: () => system((tx) => cancelRequested(tx, taskId)),
    begin: (step, tool, args) => system((tx) => beginStep(tx, taskId, step, tool, args)),
    end: (step, outcome, reason) => system((tx) => endStep(tx, taskId, step, outcome, reason)),
    move: (from, to, reason) => system((tx) => moveRun(tx, taskId, from, to, reason ?? "")),
    tools: {
      "customer.context.read": () => asRequester(async (tx) => {
        const linked = (await tx.query("SELECT customer_id AS id FROM app.interaction_customer WHERE receipt_id = $1 LIMIT 1",
          [receiptId])) as { rows: { id: string }[] };
        if (!linked.rows[0]) return "No customer is linked to this message.";
        const context = await assembleContext(tx, { customerId: linked.rows[0].id, purpose: "ai_assist", categories: ["profile"] });
        const facts = (context.facts ?? []).slice(0, 30).map((f) =>
          `${f.attribute}: ${f.value} (${f.verification}${f.stale ? ", old" : ""})`);
        return [...facts, ...context.conflicts.map((c) => `Sources disagree about ${c}.`)].join("\n").slice(0, 2_000)
          || "Nothing is recorded about this customer.";
      }),
      "knowledge.search": (args) => asRequester(async (tx) => {
        const found = await search(tx, { query: args.query!, purpose: "customer_reply", limit: 3 });
        for (const hit of found.results) sources.add(`${hit.title}, version ${hit.number}`);
        const clashes = found.conflicts.length ? "Warning: these passages give different figures.\n" : "";
        return clashes + (found.results.map((h) => h.text.slice(0, 1_200)).join("\n\n") || "Nothing published matches.");
      }),
      "reply.propose": (args) => system(async (tx) => {
        await storeAgentDraft(tx, { taskId, receiptId, original: run.content,
          payload: { reply: args.reply!, needsHuman, sources: [...sources].join("; ") } });
        return "drafted";
      }),
    },
  };

  const out = await execute("support_reply", ports);
  if (out.state === "completed") return { ok: true, outcome: "proposed" };
  const reason = gatewayFailure && out.reason === "runtime_error" ? gatewayFailure : out.reason;
  return { ok: false, outcome: /^[a-z_]{1,40}$/.test(reason) ? reason : "agent_failed" };
}
