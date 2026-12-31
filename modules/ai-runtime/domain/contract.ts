// The one contract every provider adapter implements. No provider type appears outside adapters/.
export type ProviderName = "openai" | "anthropic" | "gemini";
export type Capability = "text" | "structured_output" | "tools" | "image_input" | "audio_input";
export type MediaType = "image/png" | "image/jpeg" | "image/webp" | "audio/wav" | "audio/mpeg";
/** A picture or a recording. Untrusted, like `input`, and nothing in it can be redacted. */
export interface Media { mediaType: MediaType; data: Uint8Array }

export interface ToolDefinition { name: string; description: string; inputSchema: Schema }
export interface Schema {
  type: "object" | "string" | "boolean" | "array";
  properties?: Record<string, Schema>;
  required?: string[];
  additionalProperties?: false;
  items?: Schema;
  enum?: string[];
}

export interface ModelRequest {
  model: string;
  system: string;          // our instructions only
  input: string;           // untrusted content only
  maxOutputTokens: number;
  schema?: { name: string; schema: Schema };
  tools?: ToolDefinition[];
  media?: Media[];
  /** Read the answer as it is produced. The caller still gets only a whole answer, or an error. */
  stream?: boolean;
}

export interface Usage { inputTokens: number; outputTokens: number }
export interface ModelResponse {
  finish: "complete" | "truncated" | "refused" | "schema_failed" | "other";
  text: string;
  toolCalls: { name: string; input: unknown }[]; // proposals; nothing is run from here
  usage: Usage | null;
  model: string;
  requestId: string | null;
}

export type ErrorCategory =
  | "authentication" | "permission" | "billing" | "invalid_request" | "too_large"
  | "rate_limited" | "overloaded" | "unavailable" | "timeout" | "malformed_response";

// Only these may be tried again or moved to another provider. A wrong key or a bad request fails the same way twice.
export const TRANSIENT: ReadonlySet<ErrorCategory> = new Set(["rate_limited", "overloaded", "unavailable", "timeout"]);

export class ProviderError extends Error {
  readonly category: ErrorCategory;
  readonly retryAfterMs: number | null;
  readonly requestId: string | null;
  constructor(category: ErrorCategory, retryAfterMs: number | null = null, requestId: string | null = null) {
    super(category); // never the provider's message: it can quote what was sent
    this.category = category;
    this.retryAfterMs = retryAfterMs;
    this.requestId = requestId;
  }
}

export interface Provider {
  readonly name: ProviderName;
  readonly capabilities: ReadonlySet<Capability>;
  generate(request: ModelRequest, signal: AbortSignal): Promise<ModelResponse>;
}
