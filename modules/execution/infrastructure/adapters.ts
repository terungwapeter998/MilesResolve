// How an action is put to a receiving system and how its status is asked. One adapter exists: the platform's own signed
// HTTPS contract. A named provider would be another entry here and a row in ai.execution_adapter. Signing and transport are
// passed in by the host, so this module imports no other module.
import type { Delivered, Delivery } from "./deliver.ts";
import { parseStatus, type Status } from "../domain/verification.ts";

export interface AdapterDeps {
  sign(o: { secret: string; messageId: string; timestamp: number; body: Uint8Array }): object;
  send(d: Delivery): Promise<Delivered>;
  now?: (() => number) | undefined;
}
export interface Outgoing { id: string; operation: string; args: Record<string, unknown>; url: string }

export interface Adapter {
  name: string;
  /** The same bytes and key on every attempt, so that an idempotent receiver acts once. */
  dispatch(deps: AdapterDeps, out: Outgoing, secret: string): Promise<Delivered>;
  lookup(deps: AdapterDeps, q: { id: string; operation: string; statusUrl: string }, secret: string): Promise<Status>;
}

const signed = (deps: AdapterDeps, secret: string, messageId: string, body: Uint8Array) =>
  deps.sign({ secret, messageId, timestamp: Math.floor((deps.now ?? Date.now)() / 1000), body }) as Record<string, string>;

export const signedHttps: Adapter = {
  name: "signed_https",
  dispatch(deps, out, secret) {
    const body = Buffer.from(JSON.stringify({ id: out.id, type: out.operation, arguments: out.args }));
    return deps.send({ url: out.url, body, headers: { ...signed(deps, secret, out.id, body), "idempotency-key": out.id } });
  },
  async lookup(deps, q, secret) {
    const body = Buffer.from(JSON.stringify({ id: q.id, type: q.operation, query: "status" }));
    // Its own message id, so that a receiver does not take the question for a repeat of the action.
    const answer = await deps.send({ url: q.statusUrl, body, headers: signed(deps, secret, `status:${q.id}`, body), readLimit: 4096 });
    return "error" in answer ? { result: "unreadable", reference: null }
      : parseStatus(q.id, answer.status, answer.body ?? new Uint8Array());
  },
};

export const adapters: Record<string, Adapter> = { [signedHttps.name]: signedHttps };
