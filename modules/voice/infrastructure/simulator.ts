// A telephony provider that places no calls. For tests and for building against the contract: it keeps its calls in memory,
// signs its events with the platform's webhook scheme, and can be told to fail in each way a real one can.
import { signWebhook } from "../../interaction/api/index.ts";
import { ProviderFailure, type EventType, type FailureCategory, type Telephony } from "../domain/providers.ts";

export interface Simulator extends Telephony {
  /** The next dial fails this way. A failure with an unknown effect still places the call, as a lost answer would. */
  failNext(category: FailureCategory): void;
  calls(): { providerRef: string; to: string }[];
  event(secret: string, providerRef: string, type: EventType, sequence: number, now?: number, clientRef?: string):
    { headers: Record<string, string>; body: Buffer };
}

export function createSimulator(code = "simulator"): Simulator {
  const placed = new Map<string, { providerRef: string; to: string }>();
  let next: FailureCategory | null = null;
  let events = 0;
  return {
    code,
    async dial({ idempotencyKey, to }) {
      const failure = next;
      next = null;
      if (failure && !["timeout", "connection_lost", "server_error", "malformed_response"].includes(failure)) {
        throw new ProviderFailure(failure);
      }
      let call = placed.get(idempotencyKey);
      if (!call) {
        call = { providerRef: `sim-${placed.size + 1}-${idempotencyKey.slice(-12)}`, to };
        placed.set(idempotencyKey, call);
      }
      if (failure) throw new ProviderFailure(failure);
      return { providerRef: call.providerRef };
    },
    async hangup() {},
    failNext(category) { next = category; },
    calls: () => [...placed.values()],
    event(secret, providerRef, type, sequence, now = Math.floor(Date.now() / 1000), clientRef) {
      const eventId = `${code}-event-${++events}`;
      // a real provider echoes the key it was dialled with
      const echoed = clientRef ?? [...placed].find(([, c]) => c.providerRef === providerRef)?.[0];
      const body = Buffer.from(JSON.stringify({ eventId, providerRef, type, sequence,
        occurredAt: new Date(now * 1000).toISOString(), clientRef: echoed }));
      return { body, headers: { ...signWebhook({ secret, messageId: eventId, timestamp: now, body }) } };
    },
  };
}
