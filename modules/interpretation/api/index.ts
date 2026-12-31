// The only file other modules and hosts may import.
export { record, interpretationsFor, type Incoming } from "../application/record.ts";
export { score, scoreForEvaluation } from "../domain/interpret.ts";
export { reviewQueue, correct, correctionChoices, findingsFor, interpretationStats } from "../application/review.ts";
export type { Correction } from "../domain/correction.ts";
export { interpretationsOf } from "../application/export.ts";
export { interpretationQuality, languagesOfReceipts, type InterpretationFact } from "../application/quality.ts";
