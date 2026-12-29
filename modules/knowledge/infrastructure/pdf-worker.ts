// The thread pdf.ts starts. It answers once, with the text or a short reason, and never with anything from the file.
import { createRequire } from "node:module";
import { parentPort, workerData } from "node:worker_threads";

// The package's own types assume a browser, so only what is used here is described.
type Item = { str?: string; height: number; transform: number[] };
type Pdf = { numPages: number; getPage(n: number): Promise<{ getTextContent(): Promise<{ items: Item[] }> }> };
// require() carries no types, and still names the package literally, so the architecture check can see it.
const { getDocument } = createRequire(import.meta.url)("pdfjs-dist/legacy/build/pdf.mjs") as
  { getDocument(options: Record<string, unknown>): { promise: Promise<Pdf> } };

const { data, maxPages, maxChars } = workerData as { data: Uint8Array; maxPages: number; maxChars: number };

async function read(): Promise<{ text: string } | { failure: "unreadable" | "empty" | "long" }> {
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

parentPort!.postMessage(await read().catch(() => ({ failure: "unreadable" as const })));
