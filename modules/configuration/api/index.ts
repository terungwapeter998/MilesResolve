// The only entry point (FF-01). Phase 23: authoring, validating and publishing tenant configuration. Policy evaluation stays
// with Phase 15, approval with Phase 16 and execution with Phase 17; the host passes each in.
export { NODES, SCHEMA_VERSION, VALIDATOR_VERSION, type Catalog, type Field, type Finding } from "../domain/schema.ts";
export { compileWorkflow, simulate, runTests, ANSWERS, COMPILER_VERSION, LIMITS, type Workflow, type Compiled, type Step,
  type Machine } from "../domain/workflow.ts";
export { compileVoiceAgent, AGENT_CAPABILITIES } from "../domain/kinds.ts";
export { compilePolicy, compileSla, POLICY_TEMPLATES, SLA_FIELDS, PLATFORM_AUTO_APPROVE_CEILING_MINOR, type SlaTarget } from "../domain/kinds.ts";
export { semanticDiff, type Change } from "../domain/diff.ts";
export { TEMPLATES } from "../domain/templates.ts";
export { list, detail, versionOf, create, newDraft, saveDraft, withdraw, check, validate, submit, diff, simulateVersion, publish,
  suspend, exportVersion, configurationStats, type Host, type Approval, type Publication, type Kind, type Environment } from "../infrastructure/store.ts";
