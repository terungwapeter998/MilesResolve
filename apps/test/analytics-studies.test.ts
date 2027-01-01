import { test } from "node:test";
import assert from "node:assert/strict";
import { compareProportions, differenceInDifferences, forecast, holm, pdf, sampleSize, splitIsBroken, xlsx, MIN_DAYS }
  from "../../modules/analytics/api/index.ts";

test("two proportions: nothing to compare, no difference, a clear difference", () => {
  assert.equal(compareProportions({ hits: 0, of: 0 }, { hits: 1, of: 2 }), null);
  assert.equal(compareProportions({ hits: 50, of: 100 }, { hits: 50, of: 100 })!.points, 0);
  const d = compareProportions({ hits: 400, of: 1000 }, { hits: 500, of: 1000 })!;
  assert.equal(d.points, 10);
  assert.ok(d.p < 0.001 && d.interval[0] > 0);
});

test("a smaller effect needs more cases", () => {
  assert.ok(sampleSize(50, 5) > sampleSize(50, 10));
  assert.ok(sampleSize(50, 10) > 350 && sampleSize(50, 10) < 420);
});

test("a lopsided split is noticed, an ordinary one is not", () => {
  assert.equal(splitIsBroken(505, 495), false);
  assert.equal(splitIsBroken(700, 300), true);
  assert.equal(splitIsBroken(9, 1), false); // too few to say
});

test("Holm adjusts several looks and never goes down", () => {
  assert.deepEqual(holm([0.01, 0.04, 0.03]), [0.03, 0.06, 0.06]);
});

test("difference in differences removes what both groups did, and refuses small groups", () => {
  const c = (hits: number) => ({ hits, of: 1000 });
  assert.equal(differenceInDifferences(c(400), c(600), c(400), c(500))!.points, 10);
  assert.equal(differenceInDifferences({ hits: 1, of: 5 }, c(1), c(1), c(1)), null);
});

test("no forecast from little history; a steady series stays steady", () => {
  assert.equal(forecast(new Array(MIN_DAYS).fill(3)), null);
  const f = forecast(new Array(90).fill(3))!;
  assert.equal(f.meanError, 0);
  assert.ok(f.points.every((p) => p.value === 3 && p.low === 3 && p.high === 3));
});

test("files have the right shape and keep formulas as text", () => {
  const sheet = xlsx([["a", 1], ["=1+1", null]]);
  assert.equal(sheet.subarray(0, 2).toString(), "PK");
  assert.ok(sheet.includes('<t xml:space="preserve">=1+1</t>'));
  assert.ok(!sheet.includes("<f>"));
  const page = pdf([["a(b)", "é€"]]).toString("latin1");
  assert.ok(page.startsWith("%PDF-1.4") && page.endsWith("%%EOF"));
  assert.ok(page.includes("a\\(b\\)") && page.includes("é?"));
});
