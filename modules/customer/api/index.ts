// The only file other modules and hosts may import.
export { RULESET, decide, normalize, mask, type Outcome, type Kind } from "../domain/rules.ts";
export { resolve, NORMALIZATION_VERSION, type Assertion, type ResolveInput, type Resolution } from "../application/resolve.ts";
export { assembleContext, type ContextRequest, type Context } from "../application/context.ts";
export { openCandidates, rejectCandidate, compare, merge, reverseMerge, verifyIdentifier, unlinkIdentifier, eraseCustomer } from "../application/review.ts";
export { retentionDays, setRetention, tenantsWithRetention, expireCustomers, identityStats, findCustomers, mergesOf, arrivals, reassign,
  identitySources, registerSource, type Source, type Found, type Merge, type Arrival, type Selected } from "../application/lifecycle.ts";
export { uncertainDecisions, linksFor, linkMessage } from "../application/decisions.ts";
export { createCustomer, manualSources, addIdentifier, recordFact, addRelationship, endRelationship, FACT_ATTRIBUTES, RELATIONS }
  from "../application/manual.ts";
export { exportCustomer, scanDuplicates, reassignmentsOf, undoReassignment } from "../application/records.ts";
export { revokeSource } from "../application/lifecycle.ts";
