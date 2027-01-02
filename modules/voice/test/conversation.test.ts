// The conversation engine with a made-up model. Nothing here shows what a real model would say.
import assert from "node:assert/strict";
import { test } from "node:test";
import { compileVoiceAgent } from "../../configuration/api/index.ts";
import { conversationCall, handlingFor, replyProblem, scripted, twiml, type AgentRelease } from "../api/index.ts";

const agent = compileVoiceAgent({
  purpose: "Answers questions about orders.", instructions: "Be brief. We are open 9 to 5.", languages: ["en", "fr"],
  capabilities: [{ name: "gather_information" }, { name: "propose_refund" }], escalateWhen: ["customer_asks"], knowledge: [],
  speech: { speechToText: "openai-stt", textToSpeech: "openai-tts" }, model: { provider: "openai", model: "x" }, scenarios: [],
}).compiled as unknown as AgentRelease;

const given = { passages: ["P1"], sources: "Returns are accepted within 14 days." };

test("a reply may not claim an action, invent a figure, carry a link or cite what it was not given", () => {
  assert.equal(replyProblem(scripted({ reply: "I've cancelled your order." }), given), "claims_an_action");
  assert.equal(replyProblem(scripted({ reply: "Your refund has been approved." }), given), "claims_an_action");
  assert.equal(replyProblem(scripted({ reply: "You have 30 days." }), given), "unsupported_figure");
  assert.equal(replyProblem(scripted({ reply: "See https://example.com" }), given), "link");
  assert.equal(replyProblem(scripted({ reply: "Yes.", passages: ["P2"] }), given), "cites_what_was_not_given");
  assert.equal(replyProblem(scripted({ reply: "You have 14 days.", passages: ["P1"] }), given), null);
});

test("facts are kept, corrected and offered again as what the caller said", async () => {
  const c = await conversationCall(agent, async (n) => n === 1
    ? scripted({ reply: "When was it due?", facts: ["ordered a blue chair"] })
    : scripted({ reply: "Thank you.", kind: "answer", withdrawn: ["F1"], facts: ["ordered a red chair"] }));
  await c.say("I ordered a blue chair.");
  await c.listen();
  await c.say("Sorry, it was red.");
  await c.listen();
  await c.say("Anything else?");
  const facts = (JSON.parse(c.inputs.at(-1)!) as { facts_the_caller_stated: { text: string }[] }).facts_the_caller_stated;
  assert.deepEqual(facts.map((f) => f.text), ["ordered a red chair"]);
});

test("the same question is not asked twice", async () => {
  const c = await conversationCall(agent, async () => scripted());
  await c.say("It is broken.");
  await c.listen();
  await c.say("I told you.");
  await c.listen();
  assert.equal(c.spoken.filter((s) => s === "Which order is this about?").length, 1);
  assert.equal(c.closed(), true);
});

test("with nobody to pass the caller to, none is promised", async () => {
  const c = await conversationCall(agent, async () => scripted({ kind: "handover", reply: "ok" }), { canHandOver: false });
  await c.say("A person, please.");
  await c.listen();
  assert.equal(c.spoken.at(-1), "I cannot help with that on this call. Please contact us another way.");
});

test("closing the audio passes the caller on only where a number is set", () => {
  const media = { url: "wss://voice.example/v1/voice/media/c", token: "t" };
  const options = { statusUrl: "https://example.com/s" };
  assert.match(twiml(handlingFor({ sessionId: "s", number: "+15550000001", forwardTo: "+15550000002" }, media), options),
    /<\/Connect><Dial callerId="\+15550000001"/);
  assert.doesNotMatch(twiml(handlingFor({ sessionId: "s", number: "+15550000001", forwardTo: null }, media), options), /<Dial/);
});
