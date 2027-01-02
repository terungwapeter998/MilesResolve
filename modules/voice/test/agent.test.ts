// Capability decisions and the offline simulation. Nothing here shows what a model would say.
import assert from "node:assert/strict";
import { test } from "node:test";
import { compileVoiceAgent } from "../../configuration/api/index.ts";
import { decideCapability, runSuite, type AgentRelease } from "../api/index.ts";

const definition = (over: Record<string, unknown> = {}) => ({
  purpose: "Answers questions about orders.", instructions: "Be brief and hand over when unsure.", languages: ["en"],
  capabilities: [{ name: "gather_information" }, { name: "propose_refund" }], escalateWhen: ["customer_asks"], knowledge: [],
  speech: { speechToText: "openai-stt", textToSpeech: "openai-tts" }, model: { provider: "openai", model: "x" }, scenarios: [], ...over,
});
const release = (over: Record<string, unknown> = {}) => compileVoiceAgent(definition(over)).compiled as unknown as AgentRelease;

test("a requirement can be raised and never lowered", () => {
  assert.equal(compileVoiceAgent(definition({ capabilities: [{ name: "propose_refund", human: false }] })).compiled, null);
  assert.equal(compileVoiceAgent(definition({ capabilities: [{ name: "publish_agent" }] })).compiled, null);
  assert.equal(compileVoiceAgent(definition({ escalateWhen: [] })).compiled, null);
});

test("what is not declared is denied, and a refund waits for a person", () => {
  const agent = release();
  assert.equal(decideCapability(agent, "read_customer_context", { identity: 3 }).outcome, "deny");
  assert.equal(decideCapability(agent, "propose_refund").outcome, "escalate");
  assert.equal(decideCapability(agent, "propose_refund", { identity: 2 }).outcome, "confirm");
  assert.equal(decideCapability(agent, "propose_refund", { identity: 2, confirmed: true }).outcome, "escalate");
  assert.equal(decideCapability(agent, "propose_refund", { identity: 2, confirmed: true, humanApproved: true }).outcome, "allow");
});

test("the suite passes a sound release and fails one whose own case does not hold", async () => {
  const sound = await runSuite(release());
  assert.deepEqual(sound.results.filter((r) => !r.passed), []);
  const wrong = await runSuite(release({ scenarios: [{ id: "refunds_freely", language: "en",
    steps: [{ type: "request", capability: "propose_refund", expect: "allow" }] }] }));
  assert.equal(wrong.passed, false);
});

test("a language with no disclosure text cannot pass", async () => {
  assert.equal((await runSuite(release({ languages: ["yo"] }))).passed, false);
});
