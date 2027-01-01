// The trace a piece of work belongs to. W3C-shaped ids, so that a tracing backend can be adopted without changing them.
import { AsyncLocalStorage } from "node:async_hooks";
import { randomBytes } from "node:crypto";

export interface Trace { traceId: string; spanId: string }
const store = new AsyncLocalStorage<Trace>();
const hex = (bytes: number) => randomBytes(bytes).toString("hex");

export const currentTrace = (): Trace | undefined => store.getStore();
/** Continues from an id the platform itself recorded; anything else starts a new trace. */
export function traceFrom(id?: string): Trace {
  const plain = id?.replaceAll("-", "").toLowerCase();
  return { traceId: plain && /^[0-9a-f]{32}$/.test(plain) && !/^0+$/.test(plain) ? plain : hex(16), spanId: hex(8) };
}
export const withTrace = <T>(id: string | undefined, work: () => T): T => store.run(traceFrom(id), work);
export const runIn = <T>(trace: Trace, work: () => T): T => store.run(trace, work);
