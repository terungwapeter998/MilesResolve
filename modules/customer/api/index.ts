// The only file other modules and hosts may import.
export { RULESET, decide, normalize, mask, type Outcome, type Kind } from "../domain/rules.ts";
export { resolve, NORMALIZATION_VERSION, type Assertion, type ResolveInput, type Resolution } from "../application/resolve.ts";
export { assembleContext, type ContextRequest, type Context } from "../application/context.ts";
export { openCandidates, rejectCandidate, compare, merge, reverseMerge, verifyIdentifier, unlinkIdentifier, eraseCustomer } from "../application/review.ts";
export { retentionDays, setRetention, tenantsWithRetention, expireCustomers, identityStats, findCustomers, mergesOf, arrivals, reassign,
  identitySources, registerSource, type Source, type Found, type Merge, type Arrival, type Selected } from "../application/lifecycle.ts";
