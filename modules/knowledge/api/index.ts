// The only file other modules and hosts may import.
export {
  createDocument, library, versionText, publishVersion, purgeVersion, registerSource, rejectVersion, revokeSource, search, submitVersion, withdrawVersion,
  citable, type Citable, STRATEGY, CATEGORIES, type Category, type DocumentRow, type Hit, type Purpose, type SourceRow, type Submission, type VersionRow,
} from "../application/knowledge.ts";
export { passages, type Passage } from "../domain/passages.ts";
export { extractText } from "../domain/extract.ts";
export { setReviewBy, reminders, retrievals, retrieval, noLongerCitable, knowledgeStats, REMINDER_DAYS } from "../application/upkeep.ts";
export { pdfText } from "../infrastructure/pdf.ts";
export { knowledgeLanguages, setKnowledgeLanguages } from "../application/language.ts";
