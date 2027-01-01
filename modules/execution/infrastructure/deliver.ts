// One HTTPS POST, once, through the shared guarded transport (libs/transport). The answer's body is discarded unless a
// status lookup asks for a bounded amount of it.
import { exchange } from "../../../libs/transport/src/https.ts";
import type { Sent } from "../domain/outcome.ts";

export { publicAddress } from "../../../libs/transport/src/https.ts";

export interface Delivery { url: string; body: Uint8Array; headers: Record<string, string>; timeoutMs?: number; readLimit?: number }
export type Delivered = Sent & { body?: Uint8Array };

export async function deliver({ url, body, headers, timeoutMs, readLimit }: Delivery): Promise<Delivered> {
  const answer = await exchange({ method: "POST", url, body, timeoutMs, readLimit,
    headers: { ...headers, "content-type": "application/json" } });
  if ("error" in answer) return answer;
  return answer.body === undefined ? { status: answer.status } : { status: answer.status, body: answer.body };
}
