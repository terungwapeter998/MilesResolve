// The media gateway: attaches one carrier audio connection to one call. Nothing is believed until the start message's
// token verifies against the configuration's own secret and the database agrees the call may have audio.
import type { Evidence } from "../domain/language.ts";
import type { SpeechToText, TextToSpeech } from "../domain/providers.ts";
import { startCall, type Conversation, type LiveCall } from "../domain/turns.ts";
import type { Tx } from "./store.ts";
import { clearMessage, markMessage, mediaTokenValid, parseStream, playMessage } from "./twilio-stream.ts";
import { twilioCredential } from "./twilio.ts";

export interface Socket {
  send(text: string): void;
  close(): void;
  readonly bufferedAmount: number;
}
export interface Gateway {
  ingress: Tx;
  secrets(ref: string): Promise<string[]>;
  /** Builds adapters for the providers a workspace configured; null when there is no adapter or usable credential. */
  speech(provider: { stt: string; tts: string }, keys: { stt: string; tts: string }): { stt: SpeechToText; tts: TextToSpeech } | null;
  /** Who answers this call, given its pinned release if it has one; null when nothing can. */
  conversation(context: { configId: string; sessionId: string; agent: unknown }): Promise<Conversation | null>;
  disclosures: Readonly<Record<string, string>>;
  log(name: string, fields?: Record<string, string | number>): void;
}

interface Opened {
  stt_provider: string; stt_ref: string; tts_provider: string; tts_ref: string; languages: string[];
  preferred: { value: string; verified?: boolean; default?: boolean; at: string }[];
}
const LANGUAGE = /^[a-z]{2,3}(?=$|-)/;
export const toEvidence = (preferred: Opened["preferred"]): Evidence[] => preferred.flatMap((p) => {
  const language = LANGUAGE.exec(p.value.toLowerCase())?.[0];
  return language ? [{ language, at: p.at, source: p.default ? "tenant_default" as const : p.verified ? "profile_preference" as const : "tenant_record" as const }] : [];
});

/** One connection. `receive` is given each text message; `closed` is called once when the socket goes. */
export function attach(deps: Gateway, configId: string, socket: Socket) {
  let call: LiveCall | null = null, ids: { session: string; stream: string } | null = null;
  let opening = false, done = false, sequence = 0, received = 0, windowStarted = Date.now();
  const writes: Promise<unknown>[] = [];
  const write = (text: string, params: unknown[]) => {
    writes.push(deps.ingress.query(text, params).catch((error: { code?: unknown }) =>
      deps.log("voice.media_record_failed", { code: String(error.code ?? "error").slice(0, 20) })));
  };
  const deadline = setTimeout(() => finish("no_start"), 5000);
  let watch: ReturnType<typeof setInterval> | undefined;

  const finish = (reason: string) => {
    if (done) return;
    done = true;
    clearTimeout(deadline);
    clearTimeout(limit);
    clearInterval(watch);
    call?.end(reason);
    if (ids) {
      const result = call?.result();
      write("SELECT app.voice_media_close($1, $2, $3, $4, $5)", [configId, ids.session, ids.stream, result?.reason ?? reason,
        JSON.stringify(result ?? {})]);
    }
    deps.log("voice.media_closed", { reason: call?.result().reason ?? reason });
    socket.close();
  };
  const limit = setTimeout(() => finish("time_limit"), 4 * 3600_000);

  async function start(m: Extract<ReturnType<typeof parseStream>, { event: "start" }>) {
    const context = (await deps.ingress.query("SELECT * FROM app.voice_webhook_context($1)", [configId]) as
      { rows: { credential_ref: string }[] }).rows[0];
    const secrets = context ? await deps.secrets(context.credential_ref) : [];
    const credentials = secrets.map(twilioCredential).filter((c) => c !== null);
    if (!credentials.some((c) => c.accountSid === m.accountSid)
        || !mediaTokenValid(credentials.map((c) => c.authToken), configId, m.sessionId, m.token)) {
      return finish("unauthorised");
    }
    const opened = (await deps.ingress.query("SELECT * FROM app.voice_media_open($1, $2, $3, $4)",
      [configId, m.sessionId, m.callRef, m.streamRef]) as { rows: Opened[] }).rows[0];
    if (!opened) return finish("refused");
    ids = { session: m.sessionId, stream: m.streamRef };
    const [stt, tts] = await Promise.all([deps.secrets(opened.stt_ref), deps.secrets(opened.tts_ref)]);
    const speech = stt[0] && tts[0]
      ? deps.speech({ stt: opened.stt_provider, tts: opened.tts_provider }, { stt: stt[0], tts: tts[0] }) : null;
    if (!speech || done) return finish("speech_unavailable");

    const agentNow = async () => (await deps.ingress.query("SELECT name, version, sha256, compiled FROM app.voice_media_agent($1, $2)",
      [configId, m.sessionId]) as { rows: { sha256: string | null; compiled: { languages: string[] } | null }[] }).rows[0];
    const agent = await agentNow();
    if (agent && !agent.sha256) return finish("agent_unavailable");
    // a suspended or withdrawn release stops speaking; a newer one does not change a call already on the old
    const stillAllowed = async () => {
      if (!agent || (await agentNow())?.sha256 === agent.sha256) return true;
      finish("agent_suspended");
      return false;
    };
    const unavailable = () => finish("agent_unavailable");
    if (agent) watch = setInterval(() => void stillAllowed().catch(unavailable), 5000);
    const conversation = await deps.conversation({ configId, sessionId: m.sessionId, agent: agent?.compiled ?? null });
    if (!conversation || done) {
      conversation?.closed?.(); // the socket went while it was being opened
      return finish("no_conversation");
    }

    call = startCall({
      ...speech, disclosures: deps.disclosures,
      conversation: { ...conversation, heard: (t, talk) => {
        if (!t.final) return conversation.heard?.(t, talk);
        void stillAllowed().then((ok) => { if (ok && !done) conversation.heard?.(t, talk); }).catch(unavailable);
      } },
      offerable: new Set(agent?.compiled ? opened.languages.filter((l) => agent.compiled!.languages.includes(l)) : opened.languages),
      evidence: toEvidence(opened.preferred),
      line: {
        play: (audio) => socket.send(playMessage(m.streamRef, audio)),
        mark: (name) => socket.send(markMessage(m.streamRef, name)),
        clear: () => socket.send(clearMessage(m.streamRef)),
        backlog: () => socket.bufferedAmount,
        // after this turn of the loop: the call may be closing itself before `call` has been assigned
        close: () => queueMicrotask(() => finish("ended_by_platform")),
      },
      journal: {
        turn: (speaker, language, model, interrupted) => write("SELECT app.voice_media_turn($1, $2, $3, $4, $5, $6, $7)",
          [configId, m.sessionId, speaker, language, speaker === "customer" ? speech.stt.code : speech.tts.code, model, interrupted]),
        language: (d, evidence, overrides) => write("SELECT app.voice_media_language($1, $2, $3, $4, $5, $6, $7, $8)",
          [configId, m.sessionId, d.language, d.outcome, d.source, JSON.stringify(evidence), d.reason, overrides]),
        measure: (stage, ms) => deps.log("voice.latency", { code: stage, latency_ms: Math.round(ms) }),
      },
    });
    deps.log("voice.media_started", { provider: speech.stt.code });
  }

  return {
    receive(text: string) {
      if (done) return;
      const message = parseStream(text);
      if (!message) return finish("malformed");
      if (message.event === "start") {
        if (opening) return finish("duplicate_start");
        opening = true;
        clearTimeout(deadline);
        void start(message).catch((error: { code?: unknown }) => {
          deps.log("voice.media_open_failed", { code: String(error.code ?? "error").slice(0, 20) });
          finish("refused");
        });
      } else if (message.event === "media") {
        // real time is 50 messages a second; over ten seconds, three times that is a flood and not a late burst
        if (Date.now() - windowStarted > 10_000) { windowStarted = Date.now(); received = 0; }
        if (++received > 1500) return finish("flood");
        if (message.sequence <= sequence && message.sequence !== 0) return; // repeated or late
        if (message.sequence > sequence + 1 && sequence > 0) call?.lost();
        sequence = message.sequence;
        call?.audio(message.audio); // before the call is open, audio is not kept
      } else if (message.event === "mark") call?.played(message.name);
      else if (message.event === "stop") finish("carrier_stopped");
    },
    closed: () => finish("disconnected"),
    /** For shutdown: ends the call and waits for what is being recorded. */
    async drain() { finish("shutdown"); await Promise.all(writes); },
  };
}
