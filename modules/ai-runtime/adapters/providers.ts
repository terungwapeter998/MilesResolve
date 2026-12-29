// The three provider adapters. Plain HTTPS to fixed hosts: no SDK, and nothing from the database can change where a key is sent.
// Request shapes follow each provider's published reference as read on 2026-12-22 (docs/engineering/ai-infrastructure).
import { ProviderError, type Capability, type ErrorCategory, type ModelRequest, type ModelResponse, type Provider,
  type ProviderName } from "../domain/contract.ts";

type Fetch = typeof fetch;
type Json = Record<string, any>;
const MAX_RESPONSE_BYTES = 1_000_000;
const CAPABILITIES: ReadonlySet<Capability> = new Set(["text", "structured_output", "tools"]);

interface Wire {
  url(r: ModelRequest): string;
  headers(key: string): Record<string, string>;
  body(r: ModelRequest): Json;
  requestIdHeader: string;
  parse(body: Json): Omit<ModelResponse, "requestId">;
  refine?(status: number, body: Json): ErrorCategory | undefined;
}

const count = (input: unknown, output: unknown) =>
  Number.isInteger(input) && Number.isInteger(output) ? { inputTokens: input as number, outputTokens: output as number } : null;
const parsed = (s: unknown) => { try { return JSON.parse(String(s)); } catch { return undefined; } };

const openai: Wire = {
  url: () => "https://api.openai.com/v1/responses",
  headers: (key) => ({ authorization: `Bearer ${key}` }),
  requestIdHeader: "x-request-id",
  body: (r) => ({
    model: r.model, instructions: r.system, input: r.input, max_output_tokens: r.maxOutputTokens,
    store: false, // the default is to keep the response
    ...(r.schema ? { text: { format: { type: "json_schema", name: r.schema.name, schema: r.schema.schema, strict: true } } } : {}),
    ...(r.tools?.length ? { tools: r.tools.map((t) => ({ type: "function", name: t.name, description: t.description,
      parameters: t.inputSchema, strict: true })) } : {}),
  }),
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
  body: (r) => ({
    model: r.model, system: r.system, max_tokens: r.maxOutputTokens, messages: [{ role: "user", content: r.input }],
    output_config: { effort: "low", ...(r.schema ? { format: { type: "json_schema", schema: r.schema.schema } } : {}) },
    ...(r.tools?.length ? { tools: r.tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.inputSchema,
      strict: true })) } : {}),
  }),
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
  url: (r) => `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(r.model)}:generateContent`,
  headers: (key) => ({ "x-goog-api-key": key }), // a header, so the key never appears in a URL
  requestIdHeader: "x-request-id",
  body: (r) => ({
    systemInstruction: { parts: [{ text: r.system }] }, contents: [{ role: "user", parts: [{ text: r.input }] }],
    store: false,
    generationConfig: { maxOutputTokens: r.maxOutputTokens,
      ...(r.schema ? { responseMimeType: "application/json", responseJsonSchema: r.schema.schema } : {}) },
    ...(r.tools?.length ? { tools: [{ functionDeclarations: r.tools.map((t) => ({ name: t.name, description: t.description,
      parametersJsonSchema: t.inputSchema })) }] } : {}),
  }),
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
  if (status === 529 || status === 503) return "overloaded";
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

export function createProvider(name: ProviderName, apiKey: string, fetchFn: Fetch = fetch): Provider {
  const wire = { openai, anthropic, gemini }[name];
  if (!wire) throw new Error("unknown provider");
  if (!/^[!-~]{8,}$/.test(apiKey)) throw new Error(`the ${name} API key is missing or malformed`);
  return {
    name,
    capabilities: CAPABILITIES,
    async generate(request, signal) {
      let response: Response, body: Json;
      try {
        response = await fetchFn(wire.url(request), { method: "POST", signal, redirect: "error",
          headers: { "content-type": "application/json", ...wire.headers(apiKey) }, body: JSON.stringify(wire.body(request)) });
      } catch {
        throw new ProviderError(signal.aborted ? "timeout" : "unavailable");
      }
      const requestId = response.headers.get(wire.requestIdHeader);
      try {
        body = await readCapped(response);
      } catch {
        throw new ProviderError(signal.aborted ? "timeout" : response.ok ? "malformed_response" : category(response.status),
          retryAfter(response.headers), requestId);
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
