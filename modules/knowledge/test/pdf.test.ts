import { test } from "node:test";
import assert from "node:assert/strict";
import { pdfText, MAX_PAGES } from "../infrastructure/pdf.ts";

/** A minimal PDF: one Helvetica font, one content stream per page, with a correct cross-reference table. */
function pdf(pages: [y: number, text: string][][]): Buffer {
  const objects = ["<< /Type /Catalog /Pages 2 0 R >>", "", "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"];
  const kids: string[] = [];
  for (const lines of pages) {
    const stream = lines.map(([y, t]) => `BT /F1 12 Tf 72 ${y} Td (${t}) Tj ET`).join("\n");
    objects.push(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${objects.length} 0 R >>`);
    kids.push(`${objects.length} 0 R`);
  }
  objects[1] = `<< /Type /Pages /Count ${kids.length} /Kids [${kids.join(" ")}] >>`;
  let body = "%PDF-1.4\n";
  const offsets = objects.map((o, i) => { const at = body.length; body += `${i + 1} 0 obj\n${o}\nendobj\n`; return at; });
  const xref = body.length;
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`;
  return Buffer.from(`${body}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`, "latin1");
}

test("lines stay together, a wider gap and a new page start a new paragraph", async () => {
  const text = await pdfText(pdf([[[700, "Parcels may be returned"], [686, "within thirty days."], [640, "Food is not taken back."]],
    [[700, "Delivery takes two days."]]]));
  assert.equal(text, "Parcels may be returned\nwithin thirty days.\n\nFood is not taken back.\n\nDelivery takes two days.");
});

test("what is not a PDF, or holds no text, is refused with a fixed message", async () => {
  for (const bad of [Buffer.from("plain text"), Buffer.alloc(0), pdf([[[700, "x"]]]).subarray(0, 40)]) {
    await assert.rejects(pdfText(bad), { message: "not a readable PDF" });
  }
  await assert.rejects(pdfText(pdf([[]])), { message: "no text found in the PDF (scanned pages are not read)" });
});

test("too many pages or too much text is refused", async () => {
  await assert.rejects(pdfText(pdf(Array.from({ length: MAX_PAGES + 1 }, () => [[700, "a"]]))), { message: "the PDF is too long" });
  const full: [number, string][] = Array.from({ length: 60 }, (_, i) => [750 - i * 12, "a".repeat(70)]);
  await assert.rejects(pdfText(pdf(Array.from({ length: 50 }, () => full))), { message: "the PDF is too long" });
});

test("a file that takes too long is stopped", async () => {
  await assert.rejects(pdfText(pdf([[[700, "slow"]]]), { timeoutMs: 1 }), { message: "the PDF took too long to read" });
});

test("the caller's bytes are left as they were", async () => {
  const input = pdf([[[700, "kept"]]]), before = Buffer.from(input);
  await pdfText(input);
  assert.deepEqual(input, before);
});
