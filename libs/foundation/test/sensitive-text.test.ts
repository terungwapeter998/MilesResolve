import { test } from "node:test";
import assert from "node:assert/strict";
import { findSensitive } from "../src/sensitive-text.ts";

const found = (text: string) => findSensitive(text).map((s) => [s.kind, text.slice(s.start, s.end)]);

test("finds addresses, card numbers and phone numbers where they are", () => {
  assert.deepEqual(found("Mail ada@example.test, card 4111 1111 1111 1111, ring +44 20 7946 0958."),
    [["email", "ada@example.test"], ["card", "4111 1111 1111 1111"], ["phone", "+44 20 7946 0958"]]);
});

test("a long number that fails the card check is a phone number, and nothing is found twice", () => {
  assert.deepEqual(found("ref 1234567890123456"), [["phone", "1234567890123456"]]);
  assert.deepEqual(found("12345678@example.test"), [["email", "12345678@example.test"]]);
});
