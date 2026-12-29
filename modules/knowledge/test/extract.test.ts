import { test } from "node:test";
import assert from "node:assert/strict";
import { deflateRawSync } from "node:zlib";
import { extractText, MAX_INFLATED } from "../domain/extract.ts";

const html = (s: string) => extractText("html", Buffer.from(s));

test("HTML headings, paragraphs, lists and tables become the text the passage splitter understands", () => {
  assert.equal(html(`<html><head><title>no</title></head><body><h1>Returns</h1><p>Send it <b>back</b>\n   soon.</p>
    <ul><li>Shoes</li><li>Hats</li></ul><table><tr><th>Item</th><th>Days</th></tr><tr><td>Shoes</td><td>30</td></tr></table>
    <h2>Exceptions</h2><p>Not food.<br>Not flowers.</p></body></html>`),
    "# Returns\n\nSend it back soon.\n\n- Shoes\n- Hats\n\nItem | Days\nShoes | 30\n\n## Exceptions\n\nNot food.\nNot flowers.");
});

test("HTML scripts, styles, comments and templates are never text; entities are decoded once", () => {
  assert.equal(html(`<p>a</p><script>var x = "<p>b</p>";</script><style>p{}</style><!-- c --><template><p>d</p></template>
    <p>Tom &amp; Jerry&nbsp;&lt;3 &#233; &#x41; &amp;lt; &unknown;</p>`), "a\n\nTom & Jerry <3 é A &lt; &unknown;");
});

/** A minimal ZIP: local entries, central directory, end record. */
function zip(files: Record<string, string>): Buffer {
  const locals: Buffer[] = [], central: Buffer[] = [];
  let offset = 0;
  for (const [name, content] of Object.entries(files)) {
    const data = deflateRawSync(Buffer.from(content)), n = Buffer.from(name);
    const local = Buffer.alloc(30); local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(8, 8);
    local.writeUInt32LE(data.length, 18); local.writeUInt16LE(n.length, 26);
    const entry = Buffer.alloc(46); entry.writeUInt32LE(0x02014b50, 0); entry.writeUInt16LE(8, 10);
    entry.writeUInt32LE(data.length, 20); entry.writeUInt16LE(n.length, 28); entry.writeUInt32LE(offset, 42);
    locals.push(local, n, data); central.push(entry, n); offset += 30 + n.length + data.length;
  }
  const directory = Buffer.concat(central);
  const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(directory.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, directory, end]);
}
const word = (body: string) => zip({ "[Content_Types].xml": "<Types/>", "word/document.xml": `<?xml version="1.0"?><w:document><w:body>${body}</w:body></w:document>` });
const p = (text: string, props = "") => `<w:p><w:pPr>${props}</w:pPr><w:r><w:t xml:space="preserve">${text}</w:t></w:r></w:p>`;

test("DOCX headings, list items and table rows keep their shape", () => {
  const cell = (t: string) => `<w:tc>${p(t)}</w:tc>`;
  assert.equal(extractText("docx", word(p("Returns", '<w:pStyle w:val="Heading1"/>') + p("Send it back &amp; wait.")
    + p("Shoes", "<w:numPr/>") + p("Hats", "<w:numPr/>") + `<w:tbl><w:tr>${cell("Item")}${cell("Days")}</w:tr></w:tbl>`)),
    "# Returns\n\nSend it back & wait.\n\n- Shoes\n- Hats\n\nItem | Days");
});

test("DOCX text the author cannot see is left out: hidden runs, deletions and field codes", () => {
  const body = `<w:p><w:r><w:t>Seen</w:t></w:r><w:r><w:rPr><w:vanish/></w:rPr><w:t> hidden</w:t></w:r>
    <w:del><w:r><w:delText> deleted</w:delText></w:r></w:del><w:r><w:instrText> HYPERLINK x</w:instrText></w:r><w:r><w:t> here</w:t></w:r></w:p>`;
  assert.equal(extractText("docx", word(body)), "Seen here");
});

test("what is not a Word document, or unpacks too large, is refused", () => {
  for (const bad of [Buffer.from("plain"), Buffer.alloc(0), zip({ "other.xml": "x" }), word(p("x")).subarray(0, 60)]) {
    assert.throws(() => extractText("docx", bad), /not a readable Word document/);
  }
  assert.throws(() => extractText("docx", word(p("a".repeat(MAX_INFLATED)))), /not a readable Word document/);
});

test("a hostile page is handled in reasonable time", () => {
  const started = Date.now();
  for (const bad of ["<".repeat(500_000), "<script>".repeat(50_000), "<!--".repeat(100_000), "<p ".repeat(100_000), "&".repeat(500_000)]) html(bad);
  assert.ok(Date.now() - started < 4000, `${Date.now() - started} ms`);
});
