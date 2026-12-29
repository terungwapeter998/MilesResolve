// What a model is asked for when it interprets a message: the taxonomy and the shape of the answer. The gateway sends and
// checks the shape; BC-08 decides whether to believe it. Published values are not edited: a change is a new version.
export const SCHEMA_VERSION = 1;
export const TAXONOMY_VERSION = "v1";

export const INTENT_CODES = ["order.status", "order.tracking", "delivery.missing", "product.damaged", "product.incorrect",
  "return.request", "refund.request", "refund.question", "cancellation.request", "payment.problem", "billing.dispute",
  "subscription.request", "account.access", "product.question", "purchase.assistance", "complaint", "technical.support",
  "sales.inquiry", "general.inquiry", "unknown"];
export const TOPIC_CODES = ["order", "delivery", "return", "refund", "payment", "billing", "subscription", "account", "product",
  "technical", "privacy", "other"];
export const ENTITY_TYPES = ["order_reference", "product", "sku", "payment_reference", "invoice_reference", "tracking_number",
  "subscription_reference", "date", "time", "money", "address", "person", "organization", "location", "support_reference"];
export const URGENCY_KINDS = ["deadline", "repeat_contact", "financial_harm", "safety", "service_outage", "escalation_threat"];
export const SENTIMENTS = ["positive", "neutral", "negative", "unclear"];
export const ABSTENTIONS = ["none", "ambiguous", "insufficient_context", "unsupported_language"];

export interface Quoted { quote: string }
export interface Answer {
  languages: ({ code: string } & Quoted)[];
  intents: ({ code: string; role: string; basis: string } & Quoted)[];
  topics: ({ code: string } & Quoted)[];
  entities: ({ type: string } & Quoted)[];
  urgencySignals: ({ kind: string } & Quoted)[];
  sentiment: string;
  abstention: string;
  needsHuman: boolean;
}

interface Shape {
  type: "object" | "string" | "boolean" | "array";
  properties?: Record<string, Shape>; required?: string[]; additionalProperties?: false; items?: Shape; enum?: string[];
}
const object = (properties: Record<string, Shape>): Shape =>
  ({ type: "object", properties, required: Object.keys(properties), additionalProperties: false });
const text: Shape = { type: "string" };
const one = (values: string[]): Shape => ({ type: "string", enum: values });
const list = (properties: Record<string, Shape>): Shape => ({ type: "array", items: object({ ...properties, quote: text }) });

export const OUTPUT_SCHEMA: Shape = object({
  languages: list({ code: text }),
  intents: list({ code: one(INTENT_CODES), role: one(["primary", "secondary"]), basis: one(["explicit", "inferred"]) }),
  topics: list({ code: one(TOPIC_CODES) }),
  entities: list({ type: one(ENTITY_TYPES) }),
  urgencySignals: list({ kind: one(URGENCY_KINDS) }),
  sentiment: one(SENTIMENTS),
  abstention: one(ABSTENTIONS),
  needsHuman: { type: "boolean" },
});
