import { test } from "node:test";
import assert from "node:assert/strict";
import { passages, MAX_PASSAGE } from "../domain/passages.ts";

const cut = (text: string) => passages(text).map((p) => ({ heading: p.heading, text: p.text }));
const exact = (text: string) => {
  const points = [...text];
  for (const p of passages(text)) assert.equal(points.slice(p.start, p.end).join(""), p.text);
};

test("each passage keeps the headings it sits under", () => {
  assert.deepEqual(cut("# Returns\n\nSend it back.\n\n## Exceptions\n\nNot food.\n\n# Delivery\n\nTwo days."), [
    { heading: "Returns", text: "Send it back." },
    { heading: "Returns > Exceptions", text: "Not food." },
    { heading: "Delivery", text: "Two days." },
  ]);
});
test("short neighbours under one heading stay together, so a rule keeps its exception", () => {
  assert.deepEqual(cut("# R\n\nRefunds within 30 days.\n\nExcept opened software.").map((p) => p.text),
    ["Refunds within 30 days.\n\nExcept opened software."]);
});
test("positions count code points in the original, whatever the line endings or symbols", () => {
  exact("# 🚚 Delivery\r\n\r\nParcels 📦 arrive.\r\n\r\nمرحبا بكم.\r\n");
});
test("a table or list longer than the limit is one passage, never cut from its header", () => {
  const table = "| item | price |\n|---|---|\n" + Array.from({ length: 200 }, (_, i) => `| sku-${i} | ${i} |`).join("\n");
  assert.ok(table.length > MAX_PASSAGE);
  assert.deepEqual(cut(table).map((p) => p.text), [table]);
});
test("long prose is split between sentences and nothing is lost", () => {
  const prose = Array.from({ length: 120 }, (_, i) => `Sentence number ${i} is here.`).join(" ");
  const parts = passages(prose);
  assert.ok(parts.length > 1 && parts.every((p) => [...p.text].length <= MAX_PASSAGE));
  assert.equal(parts.map((p) => p.text).join(" "), prose);
  exact(prose);
});
test("a document of only headings or blank lines has no passages", () => {
  assert.deepEqual(passages("# A\n\n## B\n\n \n"), []);
});
