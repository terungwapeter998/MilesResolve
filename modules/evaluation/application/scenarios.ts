// The scenario catalogue of the brief's section 30, as versioned data (config/scenarios.json). It records what is to be
// tried and where it stands; it is not a record of anything having been run.
import { readFileSync } from "node:fs";

// In application/ because the domain layer does not read files.
export const STATUSES = ["DESIGNED", "IMPLEMENTED", "EXECUTABLE", "EXECUTED", "PASSED", "FAILED", "BLOCKED",
  "DEFERRED_TO_INTEGRATED_CAMPAIGN", "NOT_APPLICABLE"] as const;
export type ScenarioStatus = (typeof STATUSES)[number];

interface Group {
  group: string; title: string; phase: string; preconditions: string; procedure: string; evidence: string; owner: string;
  /** [id, title, component, risk, test data, expected, prohibited, status, reason when not DESIGNED] */
  scenarios: [number, string, string, string, string, string, string, ScenarioStatus, string?][];
}
export interface Catalogue { version: string; acceptance: string; milestone: string; environment: string; groups: Group[] }
export interface Scenario {
  id: string; group: string; phase: string; component: string; title: string; risk: string; preconditions: string; testData: string;
  procedure: string; expected: string; prohibited: string; evidence: string; status: ScenarioStatus; reason: string | null;
  owner: string; regressionTest: string | null;
}

export function expand(catalogue: Catalogue): Scenario[] {
  return catalogue.groups.flatMap((g) => g.scenarios.map(([n, title, component, risk, testData, expected, prohibited, status, reason]) => ({
    id: `S${String(n).padStart(3, "0")}`, group: `${g.group} ${g.title}`, phase: g.phase, component, title, risk,
    preconditions: g.preconditions, testData, procedure: g.procedure, expected, prohibited, evidence: g.evidence, status,
    reason: reason ?? null, owner: g.owner, regressionTest: null,
  })));
}

export function scenarioProblems(all: readonly Scenario[]): string[] {
  const found: string[] = [];
  const ids = new Set<string>();
  for (const s of all) {
    if (ids.has(s.id)) found.push(`${s.id}: used twice`);
    ids.add(s.id);
    if (!STATUSES.includes(s.status)) found.push(`${s.id}: unknown status`);
    if ((s.status === "BLOCKED" || s.status === "DEFERRED_TO_INTEGRATED_CAMPAIGN" || s.status === "NOT_APPLICABLE") && !s.reason) {
      found.push(`${s.id}: ${s.status} needs a reason`);
    }
    // Nothing may be reported as run from this file: results live in evaluation runs.
    if (s.status === "EXECUTED" || s.status === "PASSED" || s.status === "FAILED") found.push(`${s.id}: the catalogue records no results`);
  }
  for (let n = 1; n <= 150; n++) if (!ids.has(`S${String(n).padStart(3, "0")}`)) found.push(`S${String(n).padStart(3, "0")}: missing`);
  return found;
}

export function loadScenarios(): { version: string; acceptance: string; milestone: string; environment: string; scenarios: Scenario[] } {
  const c = JSON.parse(readFileSync(new URL("../config/scenarios.json", import.meta.url), "utf8")) as Catalogue;
  return { version: c.version, acceptance: c.acceptance, milestone: c.milestone, environment: c.environment, scenarios: expand(c) };
}
