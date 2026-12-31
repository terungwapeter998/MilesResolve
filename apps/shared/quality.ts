// Joins the records of BC-07, BC-08 and the agent runtime into the observations Phase 14 monitors. Modules never import each
// other, so the host does it. Ids and codes only: no message, draft or answer is read.
import { agentQuality } from "../../modules/agent-runtime/api/index.ts";
import { aiQuality, modelsOfTasks } from "../../modules/ai-runtime/api/index.ts";
import { type Observation } from "../../modules/evaluation/api/index.ts";
import { interpretationQuality, languagesOfReceipts } from "../../modules/interpretation/api/index.ts";

type Tx = { query(text: string, params?: unknown[]): Promise<unknown> };

export const windowOf = (days: number, now = new Date()): [from: Date, to: Date] => [new Date(now.getTime() - days * 86_400_000), now];

export async function observations(tx: Tx, from: Date, to: Date): Promise<Observation[]> {
  const ai = await aiQuality(tx, from, to);
  const interpreted = await interpretationQuality(tx, from, to);
  const agent = await agentQuality(tx, from, to);
  const languages = await languagesOfReceipts(tx, [...new Set([...ai, ...agent].map((f) => f.receiptId))]);
  const models = await modelsOfTasks(tx, agent.map((r) => r.taskId));
  const language = (receiptId: string) => languages.get(receiptId) ?? "unknown";

  const found: Observation[] = ai.map((f) => ({ signal: f.signal, capability: f.capability, language: language(f.receiptId),
    model: f.model, hit: f.hit,
    ...(f.proposalId === null ? {} : { source: { kind: "proposal" as const, id: f.proposalId, receiptId: f.receiptId } }) }));
  for (const i of interpreted) {
    const base = { capability: "interpret", language: i.language, model: i.model };
    const source = { kind: "interpretation" as const, id: i.id, receiptId: i.receiptId };
    found.push({ ...base, signal: "interpretation_corrected", hit: i.corrected, source },
      { ...base, signal: "review_required", hit: i.needsReview },
      { ...base, signal: "language_share", hit: true, category: i.language },
      { ...base, signal: "intent_share", hit: true, category: i.primaryIntent });
  }
  for (const r of agent) {
    const base = { capability: "agent_reply", language: language(r.receiptId), model: models.get(r.taskId) ?? "none" };
    found.push({ ...base, signal: "handed_off", hit: r.handedOff, source: { kind: "agent_run", id: r.taskId, receiptId: r.receiptId } },
      { ...base, signal: "run_failed", hit: r.failed });
  }
  return found;
}
