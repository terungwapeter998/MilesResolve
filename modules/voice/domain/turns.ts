// One live call's audio: listening and speaking at the same time, interruption, and language. No vendor shapes, no database.
// The conversation itself is someone else's (Phase 6): this hands it what was heard and plays what it answers.
import { FRAME_SAMPLES, audioStats, downsampler3, mulawDecode, mulawEncode, voiceActivity } from "./audio.ts";
import { decideLanguage, type Decision, type Evidence } from "./language.ts";
import { ProviderFailure, retrySafe, type SpeechToText, type TextToSpeech, type Transcript } from "./providers.ts";

/** What the telephone side can be told to do. */
export interface Line {
  play(mulaw: Uint8Array): void;
  /** Asks to be told when everything sent so far has been played. */
  mark(name: string): void;
  /** Throw away what has not been played. */
  clear(): void;
  /** Bytes waiting to be sent. */
  backlog(): number;
  close(): void;
}

export interface Conversation {
  /** Partial text is not a statement by the customer; only final is. Text heard is untrusted input and authorises nothing. */
  heard?(t: Transcript, call: Talk): void;
  started?(call: Talk): void;
  interrupted?(responseId: number, call: Talk): void;
  language?(d: Decision, call: Talk): void;
  failed?(reason: string, call: Talk): void;
  /** The call is over. Nothing further will be asked of the conversation. */
  closed?(): void;
}
export interface Talk {
  /** Speaks, replacing anything still being spoken. Returns the response's number. */
  say(text: string): number;
  /** The customer asked for a language: obeyed at once when it can be served. */
  askedFor(language: string): Decision;
  language(): string;
  end(reason: string): void;
  /** Ends once what is being said has been heard, or the caller speaks over it. */
  endAfter(reason: string): void;
}

export interface Journal {
  turn(speaker: "customer" | "agent", language: string, model: string, interrupted: boolean): void;
  language(d: Decision, evidence: Evidence[], overrides: number | null): void;
  measure(stage: string, ms: number): void;
}

export interface CallAudio {
  line: Line; stt: SpeechToText; tts: TextToSpeech; conversation: Conversation; journal: Journal;
  offerable: ReadonlySet<string>; evidence: Evidence[];
  /** Said first, in the chosen language. A language with no approved disclosure is not spoken to. */
  disclosures: Readonly<Record<string, string>>;
  now?(): number;
}

/** What is said first, by language. DRAFT, not reviewed by a lawyer or a translator: docs/voice/legal/01-call-scripts.md. */
export const VOICE_DISCLOSURES: Readonly<Record<string, string>> = {
  en: "You are speaking with an automated assistant. This call is not recorded. You may hang up at any time.",
  fr: "Vous parlez avec un assistant automatisé. Cet appel n'est pas enregistré. Vous pouvez raccrocher à tout moment.",
  pt: "Está a falar com um assistente automático. Esta chamada não é gravada. Pode desligar a qualquer momento.",
  ar: "أنت تتحدث مع مساعد آلي. لا يتم تسجيل هذه المكالمة. يمكنك إنهاء المكالمة في أي وقت.",
};

const MAX_BACKLOG = 1_000_000;       // bytes waiting toward the telephone
const MAX_RESPONSE_SAMPLES = 60 * 8000;
const MARK_EVERY = 4000;             // half a second

export function startCall(deps: CallAudio) {
  const now = deps.now ?? (() => performance.now());
  const vad = voiceActivity(), stats = audioStats();
  const evidence = [...deps.evidence];
  let decision = decideLanguage(evidence, deps.offerable);
  let ended: string | null = null, response = 0, decisions = 0, lastHeard: string | null = null, reconnected = false;
  let speaking: { id: number; abort: AbortController; unplayed: Set<string>; finished: boolean; since: number } | null = null;
  let clearedAt: number | null = null, utteranceEndedAt: number | null = null;
  let pending: Int16Array = new Int16Array(0);
  let ending: string | null = null, endTimer: ReturnType<typeof setTimeout> | undefined;

  const record = (d: Decision, overrides: number | null = null) => {
    deps.journal.language(d, evidence.slice(-8), overrides);
    decisions++;
  };
  const usable = () => (decision.outcome === "selected" || decision.outcome === "confirm" || decision.outcome === "fallback")
    && deps.disclosures[decision.language] !== undefined;

  const end = (reason: string) => {
    if (ended) return;
    ended = reason;
    clearTimeout(endTimer);
    speaking?.abort.abort();
    speaking = null;
    stt.close();
    deps.conversation.closed?.();
    deps.line.close();
  };

  const openStt = (): ReturnType<SpeechToText["open"]> => deps.stt.open({ language: usable() ? decision.language : null }, {
    transcript: (t) => {
      if (ended) return;
      if (t.final) {
        if (utteranceEndedAt !== null) { deps.journal.measure("stt_final", now() - utteranceEndedAt); utteranceEndedAt = null; }
        deps.journal.turn("customer", t.language ?? decision.language, deps.stt.model, false);
        if (t.language) consider(t.language);
      }
      deps.conversation.heard?.(t, talk);
    },
    failed: (category) => {
      if (ended) return;
      // one new connection; audio said meanwhile is lost and the conversation is told, so it can ask again
      if (!reconnected) {
        reconnected = true;
        stt.close();
        stt = openStt();
        deps.conversation.failed?.(`stt_reconnected_${category}`, talk);
        return;
      }
      deps.conversation.failed?.("stt_failed", talk);
      end("stt_failed");
    },
  });
  let stt = openStt();

  // two turns running in another language before anything changes: one short utterance proves nothing
  function consider(heard: string) {
    const repeated = heard === lastHeard;
    lastHeard = heard;
    if (!repeated || heard === decision.language) return;
    evidence.push({ source: "speech_identification", language: heard, at: new Date().toISOString(), provider: deps.stt.code, model: deps.stt.model });
    const next = decideLanguage(evidence, deps.offerable);
    const changed = next.language !== decision.language || next.outcome !== decision.outcome;
    if (!changed) return;
    decision = next;
    record(next);
    if (next.outcome === "selected") stt.language(next.language);
    deps.conversation.language?.(next, talk); // "confirm": the conversation asks the customer before switching
  }

  function stopSpeaking(): number | null {
    if (!speaking) return null;
    const was = speaking.id;
    speaking.abort.abort();
    speaking = null;
    deps.line.clear();
    clearedAt = now();
    return was;
  }

  async function speak(text: string, turn: NonNullable<typeof speaking>) {
    const down = downsampler3();
    let queued = new Int16Array(0), samples = 0, sinceMark = 0, marks = 0;
    const mark = () => {
      const name = `r${turn.id}.${++marks}`;
      turn.unplayed.add(name);
      deps.line.mark(name);
      sinceMark = 0;
    };
    const send = (pcm: Int16Array) => {
      // whatever is still being made for a response that was interrupted never reaches the line
      if (turn.abort.signal.aborted || speaking !== turn) return;
      deps.line.play(mulawEncode(pcm));
      samples += pcm.length;
      sinceMark += pcm.length;
      if (sinceMark >= MARK_EVERY) mark();
      if (deps.line.backlog() > MAX_BACKLOG || samples > MAX_RESPONSE_SAMPLES) turn.abort.abort();
    };
    for (let attempt = 1; ; attempt++) {
      try {
        for await (const chunk of deps.tts.synthesise(text, { language: decision.language }, turn.abort.signal)) {
          if (samples === 0 && queued.length === 0) deps.journal.measure("tts_first_audio", now() - turn.since);
          const more = down(chunk);
          const joined = new Int16Array(queued.length + more.length);
          joined.set(queued);
          joined.set(more, queued.length);
          let at = 0;
          for (; at + FRAME_SAMPLES <= joined.length; at += FRAME_SAMPLES) send(joined.subarray(at, at + FRAME_SAMPLES));
          queued = joined.slice(at);
        }
        break;
      } catch (error) {
        if (turn.abort.signal.aborted) return;
        // only an attempt that certainly made no sound is repeated, or the customer could hear a thing twice
        if (attempt === 1 && samples === 0 && error instanceof ProviderFailure && retrySafe(error.category)) continue;
        deps.conversation.failed?.("tts_failed", talk);
        break;
      }
    }
    if (queued.length) send(queued);
    if (speaking !== turn) return;
    turn.finished = true;
    mark();
    deps.journal.turn("agent", decision.language, deps.tts.model, false);
  }

  const talk: Talk = {
    say(text) {
      if (ended || !text.trim()) return response;
      stopSpeaking();
      speaking = { id: ++response, abort: new AbortController(), unplayed: new Set(), finished: false, since: now() };
      void speak(text.slice(0, 2000), speaking);
      return response;
    },
    askedFor(language) {
      const overrides = decisions || null;
      evidence.push({ source: "explicit_request", language, at: new Date().toISOString() });
      const next = decideLanguage(evidence, deps.offerable);
      record(next, overrides);
      if (next.outcome === "selected") {
        stopSpeaking(); // nothing more in the old language
        decision = next;
        stt.language(next.language);
      }
      return next;
    },
    language: () => decision.language,
    end,
    endAfter(reason) {
      if (ended) return;
      if (!speaking) return end(reason);
      ending = reason;
      endTimer = setTimeout(() => end(reason), 15_000); // a line that never confirms does not hold the caller
      endTimer.unref?.();
    },
  };

  record(decision);
  if (!usable()) {
    // a language that cannot be served is not attempted in English instead: the call goes to a person or ends
    end("no_qualified_language");
  } else {
    talk.say(deps.disclosures[decision.language]!);
    deps.conversation.started?.(talk);
  }

  return {
    talk,
    /** One message of caller audio, G.711 mu-law. */
    audio(mulaw: Uint8Array) {
      if (ended) return;
      if (mulaw.length > 4000) return stats.drop(); // half a second is already far more than a frame
      const pcm = mulawDecode(mulaw);
      const joined = new Int16Array(pending.length + pcm.length);
      joined.set(pending);
      joined.set(pcm, pending.length);
      let at = 0;
      for (; at + FRAME_SAMPLES <= joined.length; at += FRAME_SAMPLES) {
        const frame = joined.subarray(at, at + FRAME_SAMPLES);
        const changed = vad.push(frame);
        stats.add(frame, vad.speaking);
        if (changed === "started" && speaking) {
          const since = now();
          const was = stopSpeaking()!;
          deps.journal.measure("interruption", now() - since);
          deps.journal.turn("agent", decision.language, deps.tts.model, true);
          deps.conversation.interrupted?.(was, talk);
          if (ending) { end(ending); return; }
        }
        if (!stt.push(frame)) stats.drop();
        if (changed === "ended") { utteranceEndedAt = now(); stt.commit(); }
      }
      pending = joined.slice(at);
    },
    /** The line has played up to this mark, or has discarded it. */
    played(name: string) {
      if (speaking?.unplayed.delete(name)) {
        if (speaking.finished && speaking.unplayed.size === 0) {
          speaking = null; // only now has the customer heard it all
          if (ending) end(ending);
        }
      } else if (clearedAt !== null) {
        deps.journal.measure("playback_cleared", now() - clearedAt); // the line confirms the discard
        clearedAt = null;
      }
    },
    lost: () => stats.gap(),
    end,
    speaking: () => speaking !== null,
    result: () => ({ reason: ended, ...stats.values() }),
  };
}
export type LiveCall = ReturnType<typeof startCall>;
