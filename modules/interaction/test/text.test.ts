import { test } from "node:test";
import assert from "node:assert/strict";
import { textOf } from "../domain/text.ts";

const of = (type: string, s: string) => textOf(type, Buffer.from(s));

test("only the words of a message are taken", () => {
  assert.equal(of("application/json", '{"text":" hello ","sender":{"email":"a@b.test"}}'), "hello");
  assert.equal(of("application/json", '{"sender":{"email":"a@b.test"}}'), null);
  assert.equal(of("message/rfc822", "From: a@b.test\r\nSubject: Late\r\n\r\nWhere is it?"), "Subject: Late\n\nWhere is it?");
  const multi = 'From: a@b.test\r\nContent-Type: multipart/mixed; boundary="x"\r\n\r\n--x\r\nContent-Type: text/plain\r\n\r\nHi\r\n--x\r\nContent-Type: application/pdf\r\n\r\nJVBER\r\n--x--';
  assert.equal(of("message/rfc822", multi), "Hi");
  assert.equal(of("message/rfc822", "Content-Type: text/html\r\n\r\n<b>x</b>"), null);
});

test("a byte order mark is not part of the words", () => {
  assert.equal(of("application/json", '\uFEFF{"text":"help"}'), "help");
});
