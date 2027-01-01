// ADR-030: carry the signed tenant token in a transaction-local setting. The runtime guard below is a
// convenience that catches mistakes early. It is NOT the security boundary: the database verifies the
// token on every policy evaluation, so injected SQL cannot select a tenant without a valid signature.
import { currentTrace } from "../../foundation/src/trace.ts";

export interface Client {
  query(text: string, params?: unknown[]): Promise<unknown>;
  release(err?: unknown): void;
}
export interface Pool {
  connect(): Promise<Client>;
}
export interface Tx {
  query(text: string, params?: unknown[]): Promise<unknown>;
}

const TX_CONTROL = /^\s*(begin|start\s+transaction|commit|end|rollback)(\s+(work|transaction))?\s*;?\s*$/i;
const APP_SETTING = [
  /(^|[\s;(])(set|reset)\s+(local\s+|session\s+)?app\./i,
  /set_config\s*\(\s*'app\./i,
  /alter\s+(role|user|database)\b[^;]*\bset\s+app\./i,
];

function guard(text: string): void {
  if (TX_CONTROL.test(text)) throw new Error("transaction control is owned by withTenant");
  if (APP_SETTING.some((re) => re.test(text))) throw new Error("statements may not touch app.* settings");
}

export async function withTenant<T>(pool: Pool, token: string, work: (tx: Tx) => Promise<T>): Promise<T> {
  if (typeof token !== "string" || token.trim() === "") throw new Error("a tenant token is required");
  const client = await pool.connect();
  let finished = false;
  const tx: Tx = {
    async query(text, params) {
      if (finished) throw new Error("transaction has finished");
      guard(text);
      return client.query(text, params);
    },
  };
  let releaseWith: unknown;
  try {
    await client.query("BEGIN");
    try {
      await client.query("SELECT set_config('app.tenant_token', $1, true)", [token]);
      const trace = currentTrace(); // events written here remember what caused them
      if (trace) await client.query("SELECT set_config('app.trace_id', $1, true)", [trace.traceId]);
      const result = await work(tx);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      try {
        await client.query("ROLLBACK");
      } catch (rollbackError) {
        releaseWith = rollbackError; // connection state unknown: destroy it
      }
      throw error;
    }
  } finally {
    finished = true;
    client.release(releaseWith as undefined);
  }
}
