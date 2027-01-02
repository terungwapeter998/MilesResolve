// Audio, turn-taking and stream rules with stand-ins for the telephone and the speech services. Nothing here proves that
// any provider behaves this way, or how long anything takes.
import assert from "node:assert/strict";
import { test } from "node:test";
import { FRAME_SAMPLES } from "../domain/audio.ts";
import { VOICE_DISCLOSURES, downsampler3, mediaToken, mediaTokenValid, mulawDecode, mulawEncode, parseStream, startCall, upsample3,
  voiceActivity, type SpeechToText, type TextToSpeech, type Transcript } from "../api/index.ts";

const tone = (amplitude: number, samples = FRAME_SAMPLES) =>
  Int16Array.from({ length: samples }, (_, i) => Math.round(amplitude * Math.sin(i / 3)));
const settle = () => new Promise((resolve) => setImmediate(resolve));

test("mu-law survives a round trip closely enough, and silence stays silent", () => {
  const original = tone(8000);
  const back = mulawDecode(mulawEncode(original));
  original.forEach((v, i) => assert.ok(Math.abs(v - back[i]!) <= 256));
  assert.equal(mulawDecode(mulawEncode(new Int16Array(1)))[0], 0);
});

test("rates convert by three, across chunks of any length", () => {
  assert.equal(upsample3(tone(100)).length, FRAME_SAMPLES * 3);
  const down = downsampler3();
  assert.equal(down(tone(100, 101)).length + down(tone(100, 199)).length, 100);
});

test("speech starts after a few loud frames and ends after quiet", () => {
  const vad = voiceActivity();
  const seen = [...Array(10).fill(0), ...Array(10).fill(8000), ...Array(40).fill(0)].map((a) => vad.push(tone(a))).filter(Boolean);
  assert.deepEqual(seen, ["started", "ended"]);
});

function call(options: { offerable?: string[] } = {}) {
  const line = { played: 0, marks: [] as string[], cleared: 0, closed: 0 };
  let transcript: (t: Transcript) => void = () => {};
  const journal: string[] = [];
  const stt: SpeechToText = { code: "fake-stt", model: "m", open: (_o, on) => {
    transcript = on.transcript;
    return { push: () => true, commit: () => {}, language: () => {}, close: () => {} };
  } };
  let release = () => {};
  const tts: TextToSpeech = { code: "fake-tts", model: "m", async *synthesise() {
    yield tone(1000, 2400);
    await new Promise<void>((resolve) => { release = resolve; });
    yield tone(1000, 2400); // arrives after an interruption: it must not be played
  } };
  const live = startCall({
    stt, tts, conversation: {}, disclosures: VOICE_DISCLOSURES, offerable: new Set(options.offerable ?? ["en", "fr"]),
    evidence: [{ source: "tenant_default", language: "en", at: new Date().toISOString() }],
    line: { play: (b) => { line.played += b.length; }, mark: (n) => line.marks.push(n), clear: () => { line.cleared++; },
      backlog: () => 0, close: () => { line.closed++; } },
    journal: { turn: (who, _l, _m, cut) => journal.push(`${who}${cut ? " cut" : ""}`), language: (d) => journal.push(d.language),
      measure: () => {} },
  });
  return { live, line, journal, hear: (t: Transcript) => transcript(t), release: () => release() };
}
const speak = (live: ReturnType<typeof call>["live"]) => { for (let i = 0; i < 6; i++) live.audio(mulawEncode(tone(8000))); };

test("a caller who speaks over the platform stops it, and late audio is never played", async () => {
  const c = call();
  await settle();
  const before = c.line.played;
  assert.ok(before > 0);
  speak(c.live);
  assert.equal(c.line.cleared, 1);
  c.release();
  await settle();
  assert.equal(c.line.played, before);
  assert.ok(c.journal.includes("agent cut"));
});

test("two turns in another language change it; one does not", () => {
  const c = call();
  c.hear({ turn: "1", text: "bonjour", final: true, language: "fr" });
  assert.equal(c.live.talk.language(), "en");
  c.hear({ turn: "2", text: "bonjour", final: true, language: "fr" });
  assert.ok(c.journal.includes("en"));
  assert.equal(c.live.talk.askedFor("fr").outcome, "selected");
  assert.equal(c.live.talk.language(), "fr");
});

test("with no qualified language nothing is spoken and the line is released", () => {
  const c = call({ offerable: [] });
  assert.equal(c.line.played, 0);
  assert.equal(c.line.closed, 1);
});

test("a stream token is bound to its configuration, session and time", () => {
  const token = mediaToken("secret", "config", "session", 1_000_000_000_000);
  assert.equal(mediaTokenValid(["secret"], "config", "session", token, 1_000_000_000_000), true);
  assert.equal(mediaTokenValid(["secret"], "other", "session", token, 1_000_000_000_000), false);
  assert.equal(mediaTokenValid(["wrong"], "config", "session", token, 1_000_000_000_000), false);
  assert.equal(mediaTokenValid(["secret"], "config", "session", token, 1_000_000_700_000), false);
});

test("malformed, oversized or wrongly encoded stream messages are refused", () => {
  assert.equal(parseStream("nonsense"), null);
  assert.equal(parseStream(JSON.stringify({ event: "media", media: { payload: "A".repeat(9000) } })), null);
  assert.equal(parseStream(JSON.stringify({ event: "start", start: { mediaFormat: { encoding: "audio/opus" } } })), null);
});
