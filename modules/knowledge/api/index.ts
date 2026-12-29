// The only file other modules and hosts may import.
export {
  createDocument, publishVersion, purgeVersion, registerSource, rejectVersion, revokeSource, search, submitVersion, withdrawVersion,
  STRATEGY, type Hit, type Purpose, type Submission,
} from "../application/knowledge.ts";
export { passages, type Passage } from "../domain/passages.ts";
