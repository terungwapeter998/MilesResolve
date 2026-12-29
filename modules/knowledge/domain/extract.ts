// Reads the words of an HTML page or a Word document as the plain Markdown-like text the passage splitter understands. The
// input is untrusted: every scan is linear and unpacking is bounded. Layout and images are lost, and a page that hides text
// with a stylesheet keeps it, so a reviewer reads the extracted text, which is exactly what would be served. No I/O.
import { inflateRawSync } from "node:zlib";

/** The most a Word document's main part may unpack to. */
export const MAX_INFLATED = 5_000_000;

export function extractText(format: "html" | "docx", input: Buffer): string {
  return format === "html" ? fromHtml(input.toString("utf8")) : fromDocx(input);
}

const NAMED: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
const decode = (text: string) => text.replace(/&(#x[0-9a-fA-F]{1,6}|#\d{1,7}|[a-zA-Z]{1,8});/g, (whole, name: string) => {
  if (name[0] !== "#") return NAMED[name] ?? whole;
  const code = name[1] === "x" ? parseInt(name.slice(2), 16) : Number(name.slice(1));
  return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
});

/** Calls back for each run of text and each tag, in order. Comments are skipped. */
function scan(source: string, text: (t: string) => void, tag: (name: string, closing: boolean, attributes: string) => number | void) {
  let at = 0;
  while (at < source.length) {
    const open = source.indexOf("<", at);
    if (open === -1) return text(source.slice(at));
    if (open > at) text(source.slice(at, open));
    if (source.startsWith("<!--", open)) {
      const end = source.indexOf("-->", open + 4);
      at = end === -1 ? source.length : end + 3;
      continue;
    }
    if (!/[A-Za-z/!?]/.test(source[open + 1] ?? "")) { text("<"); at = open + 1; continue; }
    const close = source.indexOf(">", open + 1);
    if (close === -1) return text(source.slice(open));
    const inner = source.slice(open + 1, close), closing = inner[0] === "/";
    const name = /^\/?([^\s/>]*)/.exec(inner)![1]!;
    at = tag(name, closing, inner.slice(name.length + (closing ? 1 : 0))) ?? close + 1;
  }
}

const UNREAD = new Set(["script", "style", "head", "template", "noscript", "svg"]);
const BLOCK = new Set(["p", "div", "section", "article", "header", "footer", "main", "nav", "aside", "ul", "ol", "table",
  "blockquote", "pre", "h1", "h2", "h3", "h4", "h5", "h6", "hr", "dl", "figure", "form"]);

function fromHtml(source: string): string {
  const lower = source.toLowerCase();
  const out: string[] = [];
  let cells = 0, from = 0;
  scan(source, (t) => out.push(decode(t).replace(/\s+/g, " ")), (raw, closing) => {
    const name = raw.toLowerCase();
    if (!closing && UNREAD.has(name)) {
      // Everything up to the matching end tag, whatever it looks like.
      from = lower.indexOf(`<${name}`, from);
      const end = lower.indexOf(`</${name}`, from);
      const after = end === -1 ? -1 : lower.indexOf(">", end);
      from = after === -1 ? source.length : after + 1;
      return from;
    }
    if (BLOCK.has(name)) out.push("\n\n");
    if (!closing && /^h[1-6]$/.test(name)) out.push(`${"#".repeat(Number(name[1]))} `);
    else if (!closing && name === "li") out.push("\n- ");
    else if (!closing && name === "tr") { out.push("\n"); cells = 0; }
    else if (!closing && (name === "td" || name === "th")) { if (cells++) out.push(" | "); }
    else if (name === "br") out.push("\n");
    return undefined;
  });
  return out.join("").split("\n").map((line) => line.replace(/ {2,}/g, " ").trim()).filter((line) => line !== "-")
    .join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

/** The one part of the ZIP that holds the body text. */
function documentXml(zip: Buffer): string {
  const end = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (end === -1) throw new Error("no directory");
  let at = zip.readUInt32LE(end + 16);
  for (let entry = zip.readUInt16LE(end + 10); entry > 0; entry--) {
    if (zip.readUInt32LE(at) !== 0x02014b50) throw new Error("bad directory");
    const nameLength = zip.readUInt16LE(at + 28);
    if (zip.toString("utf8", at + 46, at + 46 + nameLength) === "word/document.xml") {
      const method = zip.readUInt16LE(at + 10), size = zip.readUInt32LE(at + 20), local = zip.readUInt32LE(at + 42);
      const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
      const data = zip.subarray(start, start + size);
      if (data.length !== size || (method !== 0 && method !== 8) || (method === 0 && size > MAX_INFLATED)) throw new Error("bad entry");
      return (method === 8 ? inflateRawSync(data, { maxOutputLength: MAX_INFLATED }) : data).toString("utf8");
    }
    at += 46 + nameLength + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32);
  }
  throw new Error("no document");
}

type Kind = "text" | "list" | "row";

function fromDocx(input: Buffer): string {
  let xml: string;
  try { xml = documentXml(input); } catch { throw new Error("not a readable Word document"); }
  const blocks: { kind: Kind; text: string }[] = [];
  let paragraph = "", prefix = "", kind: Kind = "text", reading = false, hidden = false, row: string[] | undefined;
  const flush = () => {
    const line = paragraph.replace(/ {2,}/g, " ").trim();
    if (line && row) row[row.length - 1] = `${row.at(-1) ?? ""} ${line}`.trim();
    else if (line) blocks.push({ kind, text: prefix + line });
    paragraph = ""; prefix = ""; kind = "text";
  };
  scan(xml, (t) => { if (reading && !hidden) paragraph += decode(t); }, (name, closing, attributes) => {
    const opening = !closing && !attributes.endsWith("/");
    const value = /w:val="([^"]*)"/.exec(attributes)?.[1];
    if (name === "w:t") reading = opening;
    else if (name === "w:r") hidden = false;
    else if (name === "w:vanish") hidden = value !== "false" && value !== "0";
    else if (name === "w:tab" && !closing) paragraph += " ";
    else if (name === "w:br" && !closing) paragraph += "\n";
    else if (name === "w:pStyle") {
      const level = value === "Title" ? 1 : Number(/^Heading([1-6])$/.exec(value ?? "")?.[1] ?? 0);
      if (level) prefix = `${"#".repeat(level)} `;
    } else if (name === "w:numPr" && !closing) { prefix = "- "; kind = "list"; }
    else if (name === "w:p" && !opening) flush();
    else if (name === "w:tr") {
      if (opening) row = [];
      else { const cells = row?.filter(Boolean) ?? []; row = undefined; if (cells.length) blocks.push({ kind: "row", text: cells.join(" | ") }); }
    } else if (name === "w:tc" && opening) row?.push("");
    return undefined;
  });
  return blocks.map((b, i) => (i === 0 ? "" : b.kind !== "text" && blocks[i - 1]!.kind === b.kind ? "\n" : "\n\n") + b.text).join("");
}
