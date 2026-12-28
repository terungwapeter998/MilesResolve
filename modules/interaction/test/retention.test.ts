import { test } from "node:test";
import assert from "node:assert/strict";
import { purgeExpiredContent } from "../application/retention.ts";

test("the sweep carries on until a batch comes back short, so it cannot fall behind", async () => {
  const batches = [2, 2, 1, 2];
  const pool = { async query() { return { rows: [{ n: batches.shift() }] }; } };
  assert.equal(await purgeExpiredContent(pool, 2), 5);
  assert.deepEqual(batches, [2]);
});
