// Simulation results of agent versions. The versions themselves, their approval and publication are the configuration
// platform's; the publication gate is in the database (libs/voice/sql/005_agents.sql).
import type { SuiteResult } from "../domain/suite.ts";
import type { Tx } from "./store.ts";

export async function recordEvaluation(tx: Tx, versionId: string, sha256: string, result: SuiteResult) {
  await tx.query("SELECT app.voice_record_evaluation($1, $2, $3, $4, $5)",
    [versionId, sha256, result.suite, result.passed, JSON.stringify(result)]);
}
export const evaluations = async (tx: Tx, versionId: string) => ((await tx.query(
  `SELECT suite, passed, sha256, results, run_by AS "runBy", at FROM app.voice_agent_evaluation
   WHERE version_id = $1 ORDER BY seq DESC LIMIT 20`, [versionId])) as { rows: unknown[] }).rows;
