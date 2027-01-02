// What happens to an answered call, and what a carrier adapter must offer beyond dialling. Vendor shapes stay in adapters.
import type { EventType, Telephony } from "./providers.ts";

/** What later real-time media processing is given to attach to a call. Nothing implements the far end yet (Phase 4). */
export interface MediaContract {
  url: string;                 // wss, no query string
  sessionId: string;
  /** Proves to the media process that this connection was asked for by the platform, for this session. */
  token: string;
  encoding: "audio/x-mulaw";
  sampleRate: 8000;
  channels: 1;
  bidirectional: true;
}

export type CallHandling =
  // `then`: who the caller is passed to if the platform closes the audio, by choice or by failure
  | { kind: "stream"; media: MediaContract; then: { to: string; callerId: string } | null }
  | { kind: "forward"; to: string; callerId: string }
  | { kind: "none" };

/** A call nobody can handle is not answered, and not placed. */
export function handlingFor(call: { sessionId: string; number: string; forwardTo: string | null },
  media: { url: string; token: string } | undefined): CallHandling {
  if (media?.url.startsWith("wss://") && !media.url.includes("?")) {
    return { kind: "stream", then: call.forwardTo ? { to: call.forwardTo, callerId: call.number } : null,
      media: { url: media.url, sessionId: call.sessionId, token: media.token, encoding: "audio/x-mulaw", sampleRate: 8000,
        channels: 1, bidirectional: true } };
  }
  return call.forwardTo ? { kind: "forward", to: call.forwardTo, callerId: call.number } : { kind: "none" };
}

export interface Observed { type: EventType; detail: string | null }

export interface Carrier extends Telephony {
  /** Dials once. The carrier has no idempotency key, so a caller never repeats a dial whose answer was lost. */
  place(request: { to: string; from: string; statusUrl: string; handling: CallHandling }, signal: AbortSignal): Promise<{ providerRef: string }>;
  /** What the carrier holds now, or null when it says nothing usable. */
  status(providerRef: string, signal: AbortSignal): Promise<Observed | null>;
}

export const E164 = /^\+[1-9][0-9]{6,14}$/;
