import assert from "node:assert/strict";
import test from "node:test";
import { verifyWebhook } from "../../interaction/api/index.ts";
import { STATES, TRANSITIONS, canMove, isTerminal, outcomeOf, decideLanguage, declarationProblems, effectOf, retrySafe,
  failoverAllowed, route, parseEvent, createSimulator, ProviderFailure, type Candidate, type Evidence } from "../api/index.ts";

const at = "2027-01-02T10:00:00Z";
const says = (source: Evidence["source"], language: string, more: Partial<Evidence> = {}): Evidence => ({ source, language, at, ...more });

test("a finished call never moves again, and unknown is neither success nor failure", () => {
  for (const s of ["completed", "failed", "cancelled"] as const) {
    assert.ok(isTerminal(s));
    for (const to of STATES) assert.equal(canMove(s, to), false);
  }
  assert.equal(canMove("created", "active"), false);
  assert.equal(canMove("unknown", "initializing"), false, "an unknown call is never dialled again");
  assert.equal(outcomeOf("unknown"), "reconciliation_required");
  assert.equal(outcomeOf("ringing"), "pending");
  assert.deepEqual(Object.keys(TRANSITIONS).sort(), [...STATES].sort());
});

test("what the customer asked for wins over every other source", () => {
  const d = decideLanguage([says("profile_preference", "en"), says("speech_identification", "fr", { confidence: 0.99 }),
    says("explicit_request", "yo")], new Set(["en", "fr", "yo"]));
  assert.deepEqual([d.language, d.outcome, d.source], ["yo", "selected", "explicit_request"]);
});
test("speech that contradicts the stored preference is asked about, not assumed", () => {
  const d = decideLanguage([says("profile_preference", "en"), says("speech_identification", "ha")], new Set(["en", "ha"]));
  assert.deepEqual([d.language, d.outcome, d.reason], ["en", "confirm", "speech_differs"]);
});
test("two identifiers that disagree are not settled by comparing their scores", () => {
  const d = decideLanguage([says("speech_identification", "fr", { provider: "a", confidence: 0.4 }),
    says("speech_identification", "es", { provider: "b", confidence: 0.99 })], new Set(["fr", "es"]));
  assert.equal(d.outcome, "confirm");
});
test("an unqualified language that was asked for goes to a person; one that was guessed is offered a fallback to confirm", () => {
  assert.equal(decideLanguage([says("explicit_request", "am")], new Set(["en"])).outcome, "human");
  const guessed = decideLanguage([says("profile_preference", "am")], new Set(["en"]));
  assert.deepEqual([guessed.language, guessed.outcome, guessed.source], ["en", "fallback", "fallback_portfolio"]);
  assert.equal(decideLanguage([], new Set()).outcome, "human");
});
test("Nigerian Pidgin is its own language: qualifying English does not qualify it", () => {
  assert.notEqual(decideLanguage([says("explicit_request", "pcm")], new Set(["en"])).outcome, "selected");
});

test("a lost answer is unknown and not repeated; only a clear refusal may go elsewhere", () => {
  for (const c of ["timeout", "connection_lost", "server_error", "malformed_response"] as const) {
    assert.equal(effectOf(c), "unknown");
    assert.equal(retrySafe(c), false);
    assert.equal(failoverAllowed(c), false);
  }
  assert.ok(retrySafe("rate_limited") && failoverAllowed("overloaded") && !failoverAllowed("rejected"));
});

const capabilities = { streaming: true, interruption: true, languages: ["en"], maxSessionSeconds: 3600, requestsPerSecond: 10,
  costMicrosPerMinute: 100, latencyMs: 200, limitations: [] };
const provider = (code: string, more: Partial<Candidate> = {}): Candidate =>
  ({ code, category: "telephony", state: "enabled", health: "healthy", regions: ["ng"], capabilities, ...more });

test("a declaration is checked, not trusted", () => {
  assert.deepEqual(declarationProblems(capabilities), []);
  assert.ok(declarationProblems({ ...capabilities, languages: ["English"] }).length > 0);
  assert.ok(declarationProblems({ ...capabilities, unlimited: true }).length > 0);
});
test("routing explains every exclusion and does not treat an unmeasured provider as fast", () => {
  const r = route([provider("down", { health: "down" }), provider("elsewhere", { regions: ["eu"] }),
    provider("unmeasured", { capabilities: { ...capabilities, latencyMs: null } }), provider("measured")],
    { category: "telephony", region: "ng" });
  assert.deepEqual(r.ranked.map((c) => c.code), ["measured", "unmeasured"]);
  assert.deepEqual(r.excluded, { down: "down", elsewhere: "region" });
});

test("the simulator signs its events and never places a second call for one key", async () => {
  const sim = createSimulator(), signal = AbortSignal.timeout(1000);
  sim.failNext("timeout");
  await assert.rejects(sim.dial({ idempotencyKey: "session-1", to: "+2348000000000", correlationId: "c" }, signal), ProviderFailure);
  await sim.dial({ idempotencyKey: "session-1", to: "+2348000000000", correlationId: "c" }, signal);
  assert.equal(sim.calls().length, 1);
  const secret = "s".repeat(40), now = 1_800_000_000;
  const e = sim.event(secret, sim.calls()[0]!.providerRef, "answered", 1, now);
  assert.equal(verifyWebhook({ secrets: [secret], headers: e.headers, body: e.body, now }).ok, true);
  assert.equal(verifyWebhook({ secrets: ["x".repeat(40)], headers: e.headers, body: e.body, now }).ok, false);
  assert.notEqual(parseEvent(JSON.parse(e.body.toString())), null);
  assert.equal(parseEvent({ eventId: "e", type: "answered" }), null);
});
