import { test } from "node:test";
import assert from "node:assert/strict";
import { locate } from "../domain/evidence.ts";

const slice = (text: string, s: { start: number; end: number }) => [...text].slice(s.start, s.end).join("");

test("offsets are code points: emoji and combining marks before a quote do not shift it", () => {
  const text = "👩‍👩‍👧 café — cafe\u0301 order 77 please";
  const at = locate("order 77", text, text, [])!;
  assert.equal(slice(text, at), "order 77");
  assert.equal(at.repeated, false);
});

test("right-to-left text is located in logical order", () => {
  const text = "مرحبا، أين طلبي؟";
  assert.equal(slice(text, locate("طلبي", text, text, [])!), "طلبي");
});

test("a quote around a removed address points at the whole address in the original", () => {
  const original = "Write to ada@example.test today";
  const sent = "Write to [email removed] today";
  const spans = [{ kind: "email" as const, start: 9, end: 25 }];
  assert.equal(slice(original, locate("to [email removed] today", sent, original, spans)!), "to ada@example.test today");
  assert.equal(slice(original, locate("today", sent, original, spans)!), "today");
  assert.equal(slice(original, locate("[email removed]", sent, original, spans)!), "ada@example.test");
});

test("a quote that is not there, or is empty, is not located", () => {
  assert.equal(locate("refund", "hello", "hello", []), null);
  assert.equal(locate("", "hello", "hello", []), null);
  assert.equal(locate("Hello", "hello", "hello", []), null);
});

test("the first occurrence is taken and marked as repeated", () => {
  assert.deepEqual(locate("no", "no no", "no no", []), { start: 0, end: 2, repeated: true });
});

test("half of an emoji is not a quote", () => {
  assert.equal(locate("\ud83d", "😀", "😀", []), null);
});

test("a word that only occurs inside a placeholder is not the customer's word", () => {
  const original = "Call +44 20 7946 0958, my phone is broken";
  const sent = "Call [phone removed], my phone is broken";
  const spans = [{ kind: "phone" as const, start: 5, end: 21 }];
  const at = locate("phone", sent, original, spans)!;
  assert.equal(slice(original, at), "phone");
  assert.equal(at.repeated, false);
  assert.equal(locate("removed", sent, original, spans), null);
});
