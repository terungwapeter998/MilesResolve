import { test } from "node:test";
import assert from "node:assert/strict";
import { classify, deliver, publicAddress } from "../api/index.ts";

test("only a 2xx answer is success", () => {
  assert.equal(classify({ status: 202 }).state, "succeeded");
  for (const status of [0, 101, 301, 302, 500, 502, 503, 504]) assert.equal(classify({ status }).state, "unknown", String(status));
});
test("a clear refusal is a failure; an ambiguous one is unknown", () => {
  for (const status of [400, 401, 403, 404, 413, 422, 429]) assert.equal(classify({ status }).state, "failed", String(status));
  for (const status of [408, 409, 425]) assert.equal(classify({ status }).state, "unknown", String(status));
});
test("an error is a failure only when nothing left", () => {
  assert.equal(classify({ error: "not_sent", code: "enotfound" }).state, "failed");
  assert.equal(classify({ error: "no_answer", code: "aborterror" }).state, "unknown");
});
test("private, local and mapped addresses are refused", () => {
  for (const a of ["127.0.0.1", "10.1.2.3", "172.16.0.1", "192.168.1.1", "169.254.169.254", "0.0.0.0", "100.64.0.1", "224.0.0.1",
    "::1", "::", "fe80::1", "fc00::1", "::ffff:127.0.0.1", "2002:7f00:1::", "2001:db8::1", "localhost"]) {
    assert.equal(publicAddress(a), false, a);
  }
  for (const a of ["93.184.216.34", "2606:4700:4700::1111"]) assert.equal(publicAddress(a), true, a);
});
test("nothing is sent to a plain or private destination", async () => {
  for (const url of ["http://example.com/x", "https://127.0.0.1/x", "https://[::1]/x", "https://user:pw@example.com/x", "https://localhost/x"]) {
    const sent = await deliver({ url, body: Buffer.from("{}"), headers: {}, timeoutMs: 2000 });
    assert.equal("error" in sent && sent.error, "not_sent", url);
  }
});
