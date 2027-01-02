import assert from "node:assert/strict";
import test from "node:test";
import { compileVoice } from "../domain/kinds.ts";

test("voice settings refuse a bad time zone, reversed hours and anything extra", () => {
  const good = { inbound: true, outbound: false, timeZone: "Africa/Lagos", callingHours: { from: 9, to: 18 },
    defaultLanguage: "en", fallbackLanguages: ["en"], retentionDays: 90 };
  assert.notEqual(compileVoice("voice", good).compiled, null);
  assert.equal(compileVoice("voice", { ...good, timeZone: "Mars/Base" }).compiled, null);
  assert.equal(compileVoice("voice", { ...good, callingHours: { from: 18, to: 9 } }).compiled, null);
  assert.equal(compileVoice("voice", { ...good, recording: true }).compiled, null);
  assert.equal(compileVoice("other", good).compiled, null);
});
