// The Twilio adapter against a stand-in for the network. Nothing here reaches Twilio, and passing says nothing about it.
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { test } from "node:test";
import { handlingFor, twilioCarrier, twilioCredential, twilioEvents, twilioGenuine, twilioSignature, twiml } from "../api/index.ts";

const secret = JSON.stringify({ accountSid: `AC${"a".repeat(32)}`, authToken: "t".repeat(32) });
const credential = twilioCredential(secret)!;
const url = "https://voice.example.test/v1/voice/twilio/c/status?ref=r";
const form = (fields: Record<string, string>) => new URLSearchParams({ AccountSid: credential.accountSid, ...fields });
const signal = new AbortController().signal;
const answering = (body: unknown, status = 200) => {
  const seen: { url: string; body: string }[] = [];
  const send = (async (u: string, init: RequestInit) => {
    seen.push({ url: u, body: String(init.body ?? "") });
    return new Response(JSON.stringify(body), { status });
  }) as unknown as typeof fetch;
  return { seen, send };
};

test("the signature covers the address, then each field by name", () => {
  const expected = createHmac("sha1", "key").update("https://x.test/a?b=1Alpha1Zed2").digest("base64");
  assert.equal(twilioSignature("key", "https://x.test/a?b=1", new URLSearchParams({ Zed: "2", Alpha: "1" })), expected);
});

test("only this account's correct signature for this address is genuine", () => {
  const body = form({ CallSid: "CA1234567890", CallStatus: "ringing" });
  const signature = twilioSignature(credential.authToken, url, body);
  assert.equal(twilioGenuine([secret], url, body, signature), true);
  assert.equal(twilioGenuine([secret], `${url}x`, body, signature), false);
  assert.equal(twilioGenuine([secret], url, form({ CallSid: "CA1234567890", CallStatus: "completed" }), signature), false);
  assert.equal(twilioGenuine([secret], url, body, undefined), false);
  assert.equal(twilioGenuine([], url, body, signature), false);
});

test("a dial sends once and returns the carrier's reference; a refusal is not a lost answer", async () => {
  const made = answering({ sid: "CA1234567890abcdef" });
  const handling = handlingFor({ sessionId: "s", number: "+15550000001", forwardTo: "+15550000002" }, undefined);
  const request = { to: "+15550000003", from: "+15550000001", statusUrl: url, handling };
  assert.deepEqual(await twilioCarrier(credential, made.send).place(request, signal), { providerRef: "CA1234567890abcdef" });
  assert.equal(made.seen.length, 1);
  assert.equal(new URLSearchParams(made.seen[0]!.body).getAll("StatusCallbackEvent").length, 4);
  await assert.rejects(twilioCarrier(credential, answering({}, 400).send).place(request, signal), { category: "rejected" });
  await assert.rejects(twilioCarrier(credential, answering({}, 503).send).place(request, signal), { category: "server_error" });
});

test("hanging up cancels a ringing call, completes an answered one and leaves a finished one", async () => {
  for (const [status, sent] of [["ringing", "canceled"], ["in-progress", "completed"]]) {
    const at = answering({ status });
    await twilioCarrier(credential, at.send).hangup("CA1234567890", signal);
    assert.equal(new URLSearchParams(at.seen[1]!.body).get("Status"), sent);
  }
  const done = answering({ status: "completed" });
  await twilioCarrier(credential, done.send).hangup("CA1234567890", signal);
  assert.equal(done.seen.length, 1);
});

test("an unhandled call is rejected unanswered, and text is escaped", () => {
  assert.match(twiml({ kind: "none" }, { statusUrl: url }), /<Reject reason="rejected"\/>/);
  assert.doesNotMatch(twiml({ kind: "forward", to: "<x>", callerId: "\"" }, { statusUrl: url }), /<x>/);
});

test("statuses become events; a forwarded or streamed call ends with its leg", () => {
  const types = (fields: Record<string, string>) => twilioEvents(form({ CallSid: "CA1234567890", ...fields }), null).map((e) => e.type);
  assert.deepEqual(types({ CallStatus: "queued" }), []);
  assert.deepEqual(types({ CallStatus: "busy" }), ["failed"]);
  assert.deepEqual(types({ CallStatus: "in-progress", DialCallStatus: "completed" }), ["answered", "ended"]);
  assert.deepEqual(types({ CallStatus: "in-progress", DialCallStatus: "no-answer" }), ["failed"]);
  assert.deepEqual(types({ StreamEvent: "stream-started" }), ["answered"]);
  assert.deepEqual(types({ StreamEvent: "stream-stopped" }), ["ended"]);
});
