// The three provider adapters. Plain HTTPS to fixed hosts: no SDK, and nothing from the database can change where a key is sent.
// Request shapes follow each provider's published reference as read on 2026-12-22 (docs/engineering/ai-infrastructure).
// UNVERIFIED: the streaming event shapes and the image and audio parts were written from knowledge of the same references,
// not re-read on that day and never sent to a provider. Probe each one (ai-admin probe) before switching it on.
import { ProviderError, type Capability, type ErrorCategory, type Media, type ModelRequest, type ModelResponse, type Provider,
  type ProviderName } from "../domain/contract.ts";
import { mediaCapabilities, mediaProblem } from "../domain/media.ts";

type Fetch = typeof fetch;
type Json = Record<string, any>;
const MAX_RESPONSE_BYTES = 1_000_000;
const MAX_STREAM_BYTES = 8_000_000; // the same answer, repeated in many small events
const BASE: readonly Capability[] = ["text", "structured_output", "tools"];

interface Wire {
  url(r: ModelRequest): string;
  headers(key: string): Record<string, string>;
  body(r: ModelRequest): Json;
  requestIdHeader: string;
  inputs: readonly Capability[];
  /** The events of a stream, put back together as the body `parse` reads. */
  assemble(events: AsyncIterable<Json>): Promise<Json>;
  parse(body: Json): Omit<ModelResponse, "requestId">;
  refine?(status: number, body: Json): ErrorCategory | undefined;
}

/** A stream that did not give a whole answer. Never a category that is sent again: the provider may bill what it produced. */
class Interrupted extends Error {
  readonly category: ErrorCategory;
  constructor(category: ErrorCategory = "malformed_response") {
    super(category);
    this.category = category;
  }
}

const count = (input: unknown, output: unknown) =>
  Number.isInteger(input) && Number.isInteger(output) ? { inputTokens: input as number, outputTokens: output as number } : null;
const parsed = (s: unknown) => { try { return JSON.parse(String(s)); } catch { return undefined; } };
const base64 = (m: Media) => Buffer.from(m.data).toString("base64");

const openai: Wire = {
  url: () => "https://api.openai.com/v1/responses",
  headers: (key) => ({ authorization: `Bearer ${key}` }),
  requestIdHeader: "x-request-id",
  inputs: ["image_input", "audio_input"],
  body: (r) => ({
    model: r.model, instructions: r.system, max_output_tokens: r.maxOutputTokens,
    input: r.media?.length ? [{ role: "user", content: [{ type: "input_text", text: r.input },
      ...r.media.map((m) => m.mediaType.startsWith("image/")
        ? { type: "input_image", image_url: `data:${m.mediaType};base64,${base64(m)}` }
        : { type: "input_audio", input_audio: { data: base64(m), format: m.mediaType === "audio/wav" ? "wav" : "mp3" } })] }] : r.input,
    store: false, // the default is to keep the response
    ...(r.stream ? { stream: true } : {}),
    ...(r.schema ? { text: { format: { type: "json_schema", name: r.schema.name, schema: r.schema.schema, strict: true } } } : {}),
    ...(r.tools?.length ? { tools: r.tools.map((t) => ({ type: "function", name: t.name, description: t.description,
      parameters: t.inputSchema, strict: true })) } : {}),
  }),
  // The last event carries the whole response, usage included.
  async assemble(events) {
    for await (const e of events) {
      if (e.type === "response.completed" || e.type === "response.incomplete") return e.response as Json;
      if (e.type === "response.failed" || e.type === "error") throw new Interrupted("unavailable");
    }
    throw new Interrupted();
  },
  parse(b) {
    const output: Json[] = b.output ?? [];
    const content: Json[] = output.filter((o) => o.type === "message").flatMap((o) => o.content ?? []);
    const finish = content.some((c) => c.type === "refusal") || b.incomplete_details?.reason === "content_filter" ? "refused"
      : b.status === "completed" ? "complete" : b.status === "incomplete" ? "truncated" : "other";
    return { finish, model: String(b.model), usage: count(b.usage?.input_tokens, b.usage?.output_tokens),
      text: content.filter((c) => c.type === "output_text").map((c) => c.text).join(""),
      toolCalls: output.filter((o) => o.type === "function_call").map((o) => ({ name: String(o.name), input: parsed(o.arguments) })) };
  },
  refine: (status, b) => status === 429 && /limit_exceeded$|exhausted$/.test(b.error?.code ?? "") && b.error?.code !== "rate_limit_exceeded"
    ? "billing" : undefined,
};

const anthropic: Wire = {
  url: () => "https://api.anthropic.com/v1/messages",
  headers: (key) => ({ "x-api-key": key, "anthropic-version": "2026-10-21" }),
  requestIdHeader: "request-id",
  inputs: ["image_input"], // no audio input
  body: (r) => ({
    model: r.model, system: r.system, max_tokens: r.maxOutputTokens,
    messages: [{ role: "user", content: r.media?.length ? [
      ...r.media.map((m) => ({ type: "image", source: { type: "base64", media_type: m.mediaType, data: base64(m) } })),
      { type: "text", text: r.input }] : r.input }],
    ...(r.stream ? { stream: true } : {}),
    output_config: { effort: "low", ...(r.schema ? { format: { type: "json_schema", schema: r.schema.schema } } : {}) },
    ...(r.tools?.length ? { tools: r.tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.inputSchema,
      strict: true })) } : {}),
  }),
  async assemble(events) {
    let message: Json | undefined;
    const blocks: Json[] = [], partial: string[] = [];
    for await (const e of events) {
      if (e.type === "error") throw new Interrupted("unavailable");
      if (e.type === "message_start") message = { ...e.message };
      else if (e.type === "content_block_start") blocks[e.index] = { ...e.content_block };
      else if (e.type === "content_block_delta") {
        const block = blocks[e.index];
        if (!block) throw new Interrupted();
        if (e.delta?.type === "text_delta") block.text = (block.text ?? "") + e.delta.text;
        else if (e.delta?.type === "input_json_delta") partial[e.index] = (partial[e.index] ?? "") + e.delta.partial_json;
      } else if (e.type === "content_block_stop") {
        if (partial[e.index]) blocks[e.index]!.input = parsed(partial[e.index]);
      } else if (e.type === "message_delta" && message) {
        message.stop_reason = e.delta?.stop_reason;
        message.usage = { ...message.usage, ...e.usage }; // the output count here is the total
      } else if (e.type === "message_stop" && message?.stop_reason) {
        return { ...message, content: blocks.filter(Boolean) };
      }
    }
    throw new Interrupted();
  },
  parse(b) {
    const content: Json[] = b.content ?? [];
    const finish = b.stop_reason === "end_turn" || b.stop_reason === "tool_use" ? "complete"
      : b.stop_reason === "max_tokens" || b.stop_reason === "model_context_window_exceeded" ? "truncated"
      : b.stop_reason === "refusal" ? "refused" : b.stop_reason === "schema_enforcement_failed" ? "schema_failed" : "other";
    const u = b.usage ?? {};
    return { finish, model: String(b.model),
      usage: count(u.input_tokens + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0), u.output_tokens),
      text: content.filter((c) => c.type === "text").at(-1)?.text ?? "", // thinking blocks come first and are not output
      toolCalls: content.filter((c) => c.type === "tool_use").map((c) => ({ name: String(c.name), input: c.input })) };
  },
  refine: (status, b) => status === 402 || b.error?.details?.error_code === "enforced_spend_limit_reached" ? "billing" : undefined,
};

const gemini: Wire = {
  url: (r) => `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(r.model)}:`
    + (r.stream ? "streamGenerateContent?alt=sse" : "generateContent"),
  headers: (key) => ({ "x-goog-api-key": key }), // a header, so the key never appears in a URL
  requestIdHeader: "x-request-id",
  inputs: ["image_input", "audio_input"],
  body: (r) => ({
    systemInstruction: { parts: [{ text: r.system }] },
    contents: [{ role: "user", parts: [{ text: r.input },
      ...(r.media ?? []).map((m) => ({ inlineData: { mimeType: m.mediaType, data: base64(m) } }))] }],
    store: false,
    generationConfig: { maxOutputTokens: r.maxOutputTokens,
      ...(r.schema ? { responseMimeType: "application/json", responseJsonSchema: r.schema.schema } : {}) },
    ...(r.tools?.length ? { tools: [{ functionDeclarations: r.tools.map((t) => ({ name: t.name, description: t.description,
      parametersJsonSchema: t.inputSchema })) }] } : {}),
  }),
  // Each event is a part of one response; the last one says why it finished.
  async assemble(events) {
    const whole: Json = {}, parts: Json[] = [];
    let reason: unknown;
    for await (const e of events) {
      if (e.error) throw new Interrupted("unavailable");
      for (const key of ["modelVersion", "responseId", "usageMetadata", "promptFeedback"]) if (e[key] !== undefined) whole[key] = e[key];
      parts.push(...(e.candidates?.[0]?.content?.parts ?? []));
      reason = e.candidates?.[0]?.finishReason ?? reason;
    }
    if (reason === undefined && !whole.promptFeedback?.blockReason) throw new Interrupted();
    return { ...whole, candidates: reason === undefined ? [] : [{ finishReason: reason, content: { parts } }] };
  },
  parse(b) {
    const candidate = b.candidates?.[0];
    const parts: Json[] = candidate?.content?.parts ?? [];
    const reason = candidate?.finishReason;
    const finish = b.promptFeedback?.blockReason || /SAFETY|BLOCKLIST|PROHIBITED|SPII|RECITATION/.test(reason ?? "") ? "refused"
      : reason === "STOP" ? "complete" : reason === "MAX_TOKENS" ? "truncated" : "other";
    const u = b.usageMetadata ?? {};
    return { finish, model: String(b.modelVersion),
      usage: count(u.promptTokenCount, (u.candidatesTokenCount ?? 0) + (u.thoughtsTokenCount ?? 0)),
      text: parts.filter((p) => typeof p.text === "string" && !p.thought).map((p) => p.text).join(""),
      toolCalls: parts.filter((p) => p.functionCall).map((p) => ({ name: String(p.functionCall.name), input: p.functionCall.args })) };
  },
};

function category(status: number): ErrorCategory {
  if (status === 401) return "authentication";
  if (status === 402) return "billing";
  if (status === 403 || status === 404) return "permission";
  if (status === 408 || status === 504) return "timeout";
  if (status === 413) return "too_large";
  if (status === 429) return "rate_limited";
  // 529 says the request was not taken on. A 503 can come from anything in between, after the work was done and billed.
  if (status === 529) return "overloaded";
  return status >= 500 ? "unavailable" : "invalid_request";
}

function retryAfter(h: Headers): number | null {
  const ms = Number(h.get("retry-after-ms"));
  if (h.has("retry-after-ms") && Number.isFinite(ms)) return ms;
  const s = Number(h.get("retry-after"));
  return h.has("retry-after") && Number.isFinite(s) ? s * 1000 : null;
}

async function readCapped(response: Response): Promise<Json> {
  // Counted as it arrives: a body that never ends must not be held in memory first.
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of response.body ?? []) {
    size += chunk.byteLength;
    if (size > MAX_RESPONSE_BYTES) throw new Error("too large"); // leaving the loop cancels the stream
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8")) as Json;
}

/** Server-sent events as parsed data. An event not closed by a blank line is not an event: the stream was cut. */
async function* serverEvents(response: Response): AsyncGenerator<Json> {
  const decoder = new TextDecoder();
  let pending = "", size = 0, data: string[] = [];
  for await (const chunk of response.body ?? []) {
    size += chunk.byteLength;
    if (size > MAX_STREAM_BYTES) throw new Interrupted();
    pending += decoder.decode(chunk, { stream: true });
    for (let end = pending.indexOf("\n"); end >= 0; end = pending.indexOf("\n")) {
      const line = pending.slice(0, end).replace(/\r$/, "");
      pending = pending.slice(end + 1);
      if (line.startsWith("data:")) data.push(line.slice(5).replace(/^ /, ""));
      else if (line === "" && data.length > 0) {
        const text = data.join("\n");
        data = [];
        if (text === "[DONE]") continue;
        const event = parsed(text);
        if (typeof event !== "object" || event === null) throw new Interrupted();
        yield event as Json;
      }
    }
  }
}

export function createProvider(name: ProviderName, apiKey: string, fetchFn: Fetch = fetch): Provider {
  const wire = { openai, anthropic, gemini }[name];
  if (!wire) throw new Error("unknown provider");
  if (!/^[!-~]{8,}$/.test(apiKey)) throw new Error(`the ${name} API key is missing or malformed`);
  const capabilities: ReadonlySet<Capability> = new Set([...BASE, ...wire.inputs]);
  return {
    name,
    capabilities,
    async generate(request, signal) {
      const media = request.media ?? [];
      // Refused before anything leaves: what this provider cannot take, or what is not what it claims to be.
      if (mediaProblem(media) !== null || mediaCapabilities(media).some((c) => !capabilities.has(c))) {
        throw new ProviderError("invalid_request");
      }
      let response: Response, body: Json;
      try {
        response = await fetchFn(wire.url(request), { method: "POST", signal, redirect: "error",
          headers: { "content-type": "application/json", ...wire.headers(apiKey) }, body: JSON.stringify(wire.body(request)) });
      } catch {
        throw new ProviderError(signal.aborted ? "timeout" : "unavailable");
      }
      const requestId = response.headers.get(wire.requestIdHeader);
      if (request.stream && response.ok) {
        try {
          body = await wire.assemble(serverEvents(response));
        } catch (error) {
          throw new ProviderError(signal.aborted ? "timeout" : error instanceof Interrupted ? error.category : "unavailable",
            null, requestId);
        }
      } else {
        try {
          body = await readCapped(response);
        } catch {
          throw new ProviderError(signal.aborted ? "timeout" : response.ok ? "malformed_response" : category(response.status),
            retryAfter(response.headers), requestId);
        }
      }
      if (!response.ok) {
        throw new ProviderError(wire.refine?.(response.status, body) ?? category(response.status), retryAfter(response.headers), requestId);
      }
      let out: Omit<ModelResponse, "requestId">;
      try {
        out = wire.parse(body);
      } catch {
        throw new ProviderError("malformed_response", null, requestId);
      }
      return { ...out, requestId: requestId ?? (typeof body.id === "string" ? body.id : body.responseId ?? null) };
    },
  };
}
