// The only file other modules and hosts may import. Phase 21: the people's workspace.
export { me, home, notifications, changes, assist, handoverSummary, feedback, people, setName, getPreference, savePreference,
  getSettings, saveSettings, team, casesOf, commandCentre, reviews, writeReview, moveReview, type Settings } from "../infrastructure/store.ts";
export { DEFINITIONS } from "../domain/metrics.ts";
export { fromRecords, type CaseFacts, type Suggestion } from "../domain/assist.ts";
