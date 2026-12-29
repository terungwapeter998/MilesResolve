// Reads the words of an uploaded PDF. The file is untrusted and the parser is large, so it runs in a thread of its own with a
// time, memory, page and length limit, and nothing it prints is kept. Text that is drawn invisibly is read like any other, so
// a reviewer reads the extracted text before publishing it. Scanned pages have no text and are not recognised.
import { Worker } from "node:worker_threads";

export const MAX_PAGES = 300;
const MAX_CHARS = 200_000;
const TIMEOUT_MS = 20_000;
const AT_ONCE = 2;

const MESSAGES = {
  unreadable: "not a readable PDF",
  empty: "no text found in the PDF (scanned pages are not read)",
  long: "the PDF is too long",
  slow: "the PDF took too long to read",
  busy: "other files are being read: try again in a moment",
} as const;
type Failure = keyof typeof MESSAGES;

let running = 0;

export async function pdfText(input: Buffer, options: { timeoutMs?: number } = {}): Promise<string> {
  const fail = (why: Failure) => new Error(MESSAGES[why]);
  if (running >= AT_ONCE) throw fail("busy");
  running++;
  const data = new Uint8Array(input); // a copy: the parser takes the memory it is given
  const worker = new Worker(new URL("./pdf-worker.ts", import.meta.url), {
    workerData: { data, maxPages: MAX_PAGES, maxChars: MAX_CHARS }, transferList: [data.buffer],
    resourceLimits: { maxOldGenerationSizeMb: 256 }, stdout: true, stderr: true,
  });
  worker.stdout.resume();
  worker.stderr.resume();
  let timer: NodeJS.Timeout | undefined;
  try {
    return await new Promise<string>((done, failed) => {
      timer = setTimeout(() => failed(fail("slow")), options.timeoutMs ?? TIMEOUT_MS);
      worker.on("message", (m: { text: string } | { failure: Failure }) => ("text" in m ? done(m.text) : failed(fail(m.failure))));
      worker.on("error", () => failed(fail("unreadable")));
      worker.on("exit", () => failed(fail("unreadable"))); // ignored if an answer has already come
    });
  } finally {
    clearTimeout(timer);
    running--;
    await worker.terminate();
  }
}
