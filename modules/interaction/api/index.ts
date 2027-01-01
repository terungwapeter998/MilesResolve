// The only file other modules and hosts may import.
export { signWebhook, verifyWebhook, TOLERANCE_SECONDS, type WebhookHeaders } from "../domain/webhook.ts";
export { ingest, NORMALIZATION_VERSION, type IngestDeps, type IngestOutcome, type IngestRequest } from "../application/ingest.ts";
export { createIngestHandler } from "../infrastructure/http-ingest.ts";
export { recordChatMessage } from "../application/chat-intake.ts";
export { createLimiter } from "../infrastructure/limiter.ts";
export { purgeExpiredContent } from "../application/retention.ts";
export { senderFor } from "../application/sender.ts";
export { textFor } from "../application/content.ts";
export type { Sender } from "../domain/sender.ts";
export { listMessages, messageMeta, openMessage, type Message } from "../application/messages.ts";
export { listConnections, createConnection, updateConnection, revokeConnection, type Connection, type NewConnection } from "../application/connections.ts";
export { conversations, CONVERSATION_GAP_HOURS, type Conversation } from "../application/conversations.ts";
