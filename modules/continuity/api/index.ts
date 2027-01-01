// The only file other modules and hosts may import.
export { evaluate, RULE_VERSION, WINDOW_HOURS, type Arrival, type Candidate, type Evidence, type Outcome, type Verdict } from "../domain/continuity.ts";
export { CHANNELS, CAPABILITY_VERSION, deliveryOf, orderingDoubts, type Delivery, type Support } from "../domain/channels.ts";
export { associate, associatePending, pendingWorkspaces, list, context, setHandling, offerHandoff, cancelHandoff,
  redeemHandoff, confirm, separate, recordPreference, continuityStats, ContinuityError } from "../infrastructure/store.ts";
export { inviteChat, endChatByStaff, replyInChat, chatWorkspace, openChat, chatSend, chatRecorded, chatPoll, endChat,
  purgeChatReplies, CHAT_PER_MINUTE } from "../infrastructure/chat.ts";
export { recordDeliveryReport, arrangeFallback, REPORTS } from "../infrastructure/delivery.ts";
export { storeAttachment, attachmentFile, scanPending, unscannedWorkspaces, sniff, safeName, MAX_ATTACHMENT_BYTES } from "../infrastructure/attachments.ts";
