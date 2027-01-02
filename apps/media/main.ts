// The media process (MR-VCE Phases 4 and 6): WSS /v1/voice/media/<configuration>. Long-lived audio connections, so its own
// process in the same release. A call whose workspace names a published agent gets the conversation engine, when a model key
// is configured. With MR_VOICE_MEDIA_PROMPT set, a workspace without an agent gets an evaluation conversation that repeats
// that text. With neither, every connection is refused.
import { createServer } from "node:http";
import { WebSocketServer } from "ws";
import { attach, openAiSynthesiser, openAiTranscriber, platformConversation, VOICE_DISCLOSURES, type AgentRelease }
  from "../../modules/voice/api/index.ts";
import { configuredProviders } from "../worker/ai.ts";
import { fileSecrets } from "../shared/secrets.ts";
import { adminServer, checkConfig, env, num, observability, pool } from "../shared/runtime.ts";

checkConfig({ required: ["PGHOST", "PGDATABASE", "MR_VOICE_SECRETS_DIR"], numbers: ["PGPORT", "MR_POOL_SIZE", "MR_VOICE_MAX_STREAMS"] });
const { metrics, log } = observability("media");
const ingress = pool("mr_ingress");
const secrets = fileSecrets(env("MR_VOICE_SECRETS_DIR"));
const prompt = process.env.MR_VOICE_MEDIA_PROMPT || null;
const providers = configuredProviders(); // MR_AI_<PROVIDER>_KEY_FILE, as the worker reads them
const anything = prompt !== null || providers.size > 0;
// how many calls this process has the capacity to carry; each workspace's own allowance is held by the database
const maxStreams = num("MR_VOICE_MAX_STREAMS", 100);
const live = new Set<ReturnType<typeof attach>>();

const server = createServer((_req, res) => void res.writeHead(404).end());
server.headersTimeout = 5000;
const sockets = new WebSocketServer({ noServer: true, maxPayload: 16_384, perMessageDeflate: false });
const PATH = /^\/v1\/voice\/media\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;

server.on("upgrade", (request, socket, head) => {
  const configId = PATH.exec(request.url ?? "")?.[1];
  // a browser sends an Origin and the carrier does not
  if (!configId || request.headers.origin || !anything || live.size >= maxStreams) {
    log("voice.media_refused", { reason: !anything ? "no_conversation" : live.size >= maxStreams ? "capacity" : "request" });
    socket.end("HTTP/1.1 503 Service Unavailable\r\n\r\n");
    return;
  }
  sockets.handleUpgrade(request, socket, head, (ws) => {
    const connection = attach({
      ingress, secrets, log, disclosures: VOICE_DISCLOSURES,
      speech: (provider, keys) => (provider.stt === "openai-stt" && provider.tts === "openai-tts"
        ? { stt: openAiTranscriber({ key: keys.stt, sttModel: process.env.MR_VOICE_STT_MODEL || undefined }),
            tts: openAiSynthesiser({ key: keys.tts, ttsModel: process.env.MR_VOICE_TTS_MODEL || undefined,
              voice: process.env.MR_VOICE_TTS_VOICE || undefined }) }
        : null),
      conversation: async ({ configId: config, sessionId, agent }) => {
        const engine = agent
          ? await platformConversation({ ingress, providers, log }, config, sessionId, agent as AgentRelease)
          : prompt ? { heard: (t: { final: boolean; text: string }, call: { say(text: string): number }) => {
            if (t.final && t.text.trim()) call.say(prompt);
          } } : null;
        return engine && { ...engine, failed: (reason, call) => {
          log("voice.speech_failed", { reason });
          (engine as { failed?: (r: string, c: typeof call) => void }).failed?.(reason, call);
        } };
      },
    }, configId, ws);
    live.add(connection);
    metrics.gauge("mr_voice_streams", {}, live.size);
    ws.on("message", (data, binary) => { if (!binary) connection.receive(String(data)); });
    ws.on("error", () => ws.terminate());
    ws.on("close", () => {
      connection.closed();
      live.delete(connection);
      metrics.gauge("mr_voice_streams", {}, live.size);
    });
  });
});

const admin = adminServer(metrics.render, async () => { await ingress.query("SELECT 1"); });
server.listen(Number(env("MR_PORT", "8085")), env("MR_HOST", "127.0.0.1"), () => {
  log("process.started", {});
});

const stop = async () => {
  server.close();
  admin.close();
  await Promise.all([...live].map((c) => c.drain()));
  await ingress.end();
  process.exit(0);
};
process.on("SIGTERM", stop);
process.on("SIGINT", stop);
