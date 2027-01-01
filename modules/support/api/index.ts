// The only file other modules and hosts may import. Phase 20: the support case lifecycle.
export { StaleCase, VIEWS, listCases, getCase, createCase, changeCase, classify, addNote, replyArguments, linkAction, linkMessageToCase,
  escalate, moveEscalation, proposeResolution, decideResolution, attachResolutionEvidence, linkCases, unlinkCases, merge, split,
  notifications, readNotification, metrics, quality, retryIntake, setup, saveQueue, saveMember, removeMember, saveCategory, saveSla,
  saveCalendar, saveTemplate, saveSettings, supportWorkspaces, runIntake, sweepCases, supportStats,
  type Change, type Search, type Source, type LinkKind } from "../infrastructure/store.ts";
export { ask, answer, requestsFor, noteWithMentions, saveDraft, draftOf, setAvailability, dismissNotification,
  type RequestKind } from "../infrastructure/collaboration.ts";
