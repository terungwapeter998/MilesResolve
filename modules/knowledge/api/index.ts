// The only file other modules and hosts may import.
export {
  createDocument, library, versionText, publishVersion, purgeVersion, registerSource, rejectVersion, revokeSource, search, submitVersion, withdrawVersion,
  STRATEGY, type DocumentRow, type Hit, type Purpose, type SourceRow, type Submission, type VersionRow,
} from "../application/knowledge.ts";
export { passages, type Passage } from "../domain/passages.ts";
export { extractText } from "../domain/extract.ts";
