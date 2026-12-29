import { test } from "node:test";
import assert from "node:assert/strict";
import { conflicts } from "../domain/conflicts.ts";

const hit = (passageId: string, text: string, documentId = passageId) => ({ passageId, documentId, text });

test("different figures with the same unit about the same thing are reported", () => {
  assert.deepEqual(conflicts([hit("a", "Parcels may be returned within 30 days."), hit("b", "Parcels can be returned within 14 days.")]),
    [{ passages: ["a", "b"], unit: "day", values: ["30", "14"] }]);
  assert.deepEqual(conflicts([hit("a", "The restocking fee on opened items is 10%."), hit("b", "Opened items carry a restocking fee of 15 percent.")]),
    [{ passages: ["a", "b"], unit: "percent", values: ["10", "15"] }]);
});

test("nothing is reported for agreement, unrelated sentences, other units or one document", () => {
  const base = "Parcels may be returned within 30 days.";
  for (const other of ["Parcels may be returned within 30 days.", "Parcels may be returned within 1 month.",
    "Invoices are paid after 14 days.", "Parcels may be returned."]) {
    assert.deepEqual(conflicts([hit("a", base), hit("b", other)]), [], other);
  }
  assert.deepEqual(conflicts([hit("a", base, "d"), hit("b", "Parcels may be returned within 14 days.", "d")]), []);
});

test("a passage full of figures is handled in reasonable time", () => {
  const long = "Parcels returned within 1 days. ".repeat(1000), started = Date.now();
  conflicts(Array.from({ length: 20 }, (_, i) => hit(String(i), long.replaceAll("1", String(i)))));
  assert.ok(Date.now() - started < 2000);
});
