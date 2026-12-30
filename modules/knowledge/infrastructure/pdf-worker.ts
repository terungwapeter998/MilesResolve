// The process pdf.ts starts. It answers once, with the text or a short reason, and never with anything else from the file.
import { createRequire } from "node:module";

// The package's own types assume a browser, so only what is used here is described.
type Item = { str?: string; height: number; transform: number[] };
type Pdf = { numPages: number; getPage(n: number): Promise<{ getTextContent(): Promise<{ items: Item[] }> }> };
// require() carries no types, and still names the package literally, so the architecture check can see it.
const { getDocument } = createRequire(import.meta.url)("pdfjs-dist/legacy/build/pdf.mjs") as
  { getDocument(options: Record<string, unknown>): { promise: Promise<Pdf> } };

interface Job { data: Uint8Array; maxPages: number; maxChars: number }

async function read({ data, maxPages, maxChars }: Job): Promise<{ text: string } | { failure: "unreadable" | "empty" | "long" }> {
  const document = await getDocument({ data, verbosity: 0, disableFontFace: true, useSystemFonts: false }).promise;
  if (document.numPages > maxPages) return { failure: "long" };
  const pages: string[] = [];
  let length = 0;
  for (let number = 1; number <= document.numPages; number++) {
    const { items } = await (await document.getPage(number)).getTextContent();
    let text = "", baseline: number | undefined;
    for (const item of items) {
      if (!item.str?.trim()) continue;
      const y = item.transform[5]!, height = item.height || 10;
      // Same line, next line, or far enough below (or back up, as in a new column) to be another paragraph.
      if (baseline !== undefined) {
        const drop = baseline - y;
        text += Math.abs(drop) < height / 2 ? " " : drop > 0 && drop <= height * 1.8 ? "\n" : "\n\n";
      }
      text += item.str.trim();
      baseline = y;
      if (length + text.length > maxChars) return { failure: "long" };
    }
    if (text) { pages.push(text); length += text.length + 2; }
  }
  return pages.length ? { text: pages.join("\n\n") } : { failure: "empty" };
}

// The listener stays until the answer is sent, which keeps the channel, and so the process, alive while the parser works.
process.on("message", (job) => {
  // The parser may take the memory it is given, so it gets a plain copy of the bytes.
  const { data, ...limits } = job as Job;
  void read({ ...limits, data: new Uint8Array(data) }).catch(() => ({ failure: "unreadable" as const }))
    .then((answer) => process.send!(answer, () => process.disconnect()));
});
process.on("disconnect", () => process.exit());
