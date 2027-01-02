// A conversation wired to the platform: the database admits and records every model request, search and reply (006), and
// the AI module's adapters are the only thing that speaks to a model.
import { ProviderError, redact, type Provider, type ProviderName } from "../../ai-runtime/api/index.ts";
import type { AgentRelease } from "../domain/agent.ts";
import { createConversation, type Passage, type ReasonRequest } from "../domain/conversation.ts";
import type { Tx } from "./store.ts";

export interface ConversationDeps {
  ingress: Tx;
  providers: ReadonlyMap<ProviderName, Provider>;
  log(name: string, fields?: Record<string, string | number>): void;
}

const rows = async <T>(tx: Tx, text: string, params: unknown[]) => ((await tx.query(text, params)) as { rows: T[] }).rows;

export async function platformConversation(deps: ConversationDeps, configId: string, sessionId: string, agent: AgentRelease) {
  const [opened] = await rows<{ handover: boolean }>(deps.ingress,
    "SELECT app.voice_conversation_open($1, $2) AS handover", [configId, sessionId]);
  // state and provenance are written in the order they happened
  let last: Promise<unknown> = Promise.resolve();
  const write = (text: string, params: unknown[]) => {
    last = last.then(() => deps.ingress.query(text, params)).catch((error: { code?: unknown }) =>
      deps.log("voice.conversation_record_failed", { code: String(error.code ?? "error").slice(0, 20) }));
  };

  return createConversation({
    agent,
    canHandOver: opened?.handover === true,
    redact: (text) => redact(text).text,
    async retrieve(query) {
      return (await rows<{ passage_id: string; version_id: string; title: string; body: string }>(deps.ingress,
        "SELECT * FROM app.voice_knowledge($1, $2, $3)", [configId, sessionId, query]))
        .map((r): Passage => ({ passageId: r.passage_id, versionId: r.version_id, title: r.title, text: r.body }));
    },
    async reason(request: ReasonRequest, signal) {
      const started = Date.now();
      // four characters a token is the usual estimate for the reservation; what is charged is what the provider reports
      const [admitted] = await rows<{ request_id: string; provider: ProviderName; model_id: string; max_output_tokens: number; timeout_ms: number }>(
        deps.ingress, "SELECT * FROM app.voice_model_admit($1, $2, $3)",
        [configId, sessionId, Math.ceil((request.system.length + request.input.length) / 3)]);
      const settle = (outcome: string, input: number | null, output: number | null) =>
        write("SELECT app.voice_model_settle($1, $2, $3, $4, $5, $6)", [configId, sessionId, admitted!.request_id, outcome, input, output]);
      const provider = deps.providers.get(admitted!.provider);
      if (!provider) { settle("no_provider_key", 0, 0); throw new Error("no provider key"); }
      try {
        const response = await provider.generate({ model: admitted!.model_id, system: request.system, input: request.input,
          maxOutputTokens: admitted!.max_output_tokens, schema: { name: "voice_reply", schema: request.schema } },
        AbortSignal.any([signal, AbortSignal.timeout(admitted!.timeout_ms)]));
        settle(response.finish === "complete" ? "succeeded" : response.finish, response.usage?.inputTokens ?? null,
          response.usage?.outputTokens ?? null);
        deps.log("voice.latency", { code: "reasoning", latency_ms: Date.now() - started });
        if (response.finish !== "complete") throw new Error(response.finish);
        return { value: JSON.parse(response.text) as unknown, requestId: admitted!.request_id };
      } catch (error) {
        const category = signal.aborted ? "superseded" : error instanceof ProviderError ? error.category : "failed";
        settle(category, null, null); // ignored if it was already settled
        if (!signal.aborted) deps.log("voice.reasoning_failed", { code: category });
        throw error;
      }
    },
    state: (state, turns, problems) => write("SELECT app.voice_conversation_move($1, $2, $3, $4, $5)",
      [configId, sessionId, state, turns, JSON.stringify(problems)]),
    replied: (r) => {
      deps.log("voice.reply", { reason: r.outcome });
      write("SELECT app.voice_conversation_reply($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)", [configId, sessionId, r.turn, r.requestId,
        r.language, JSON.stringify(r.passages), r.outcome, r.reason, r.uncertainty, r.capability]);
    },
  });
}

/** What a person with voice.read may look at: states and provenance, no words. */
export const conversations = async (tx: Tx) => rows(tx,
  `SELECT c.id, c.session_id AS "sessionId", c.agent_version AS "agentVersion", c.state, c.turns, c.problems,
     c.started_at AS "startedAt", c.updated_at AS "updatedAt" FROM app.voice_conversation c ORDER BY c.started_at DESC LIMIT 100`, []);
export const conversationReplies = async (tx: Tx, id: string) => rows(tx,
  `SELECT turn, ai_request_id AS "aiRequestId", language, passages, outcome, reason, uncertainty, capability, at
   FROM app.voice_response WHERE conversation_id = $1 ORDER BY seq LIMIT 500`, [id]);
