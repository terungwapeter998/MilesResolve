import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { csvCell, METRICS, metricOf, SOURCES, wilson } from "../../modules/analytics/api/index.ts";

test("a published metric definition is never edited: a new meaning is a new version", () => {
  const lock = JSON.parse(readFileSync(new URL("../../modules/analytics/domain/metrics.lock.json", import.meta.url), "utf8"));
  const now = Object.fromEntries(METRICS.map((m) => [`${m.id}@${m.version}`, createHash("sha256").update(JSON.stringify(m)).digest("hex")]));
  assert.deepEqual(now, lock);
});

test("every metric reads a projected source and states what it is", () => {
  assert.equal(new Set(METRICS.map((m) => m.id)).size, METRICS.length);
  for (const m of METRICS) {
    assert.ok(m.definition.length > 10, m.id);
    if (m.type === "per") assert.ok(metricOf(m.over) && metricOf(m.under), m.id);
    else assert.ok(SOURCES[m.kind], m.id);
  }
});

test("no source reads words, names or customer identifiers into a fact", () => {
  for (const [kind, sql] of Object.entries(SOURCES)) {
    assert.doesNotMatch(sql, /\b(c\.subject|r\.body|payload|summary|display_name|email|phone)\b/, kind);
    assert.doesNotMatch(sql, /AS customer_id/, kind);
  }
});

test("the interval of a proportion: nothing to judge, and known values", () => {
  assert.equal(wilson(0, 0), null);
  assert.deepEqual(wilson(8, 10), [49, 94.3]);
  assert.deepEqual(wilson(0, 10), [0, 27.8]);
  assert.deepEqual(wilson(10, 10), [72.2, 100]);
});

test("a spreadsheet does not run an exported cell", () => {
  assert.equal(csvCell("=1+1"), "'=1+1");
  assert.equal(csvCell("@x"), "'@x");
  assert.equal(csvCell("a,b"), '"a,b"');
  assert.equal(csvCell(null), "");
  assert.equal(csvCell(0), "0");
});
