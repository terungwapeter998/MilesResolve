// Reads the words of an uploaded PDF. The file is untrusted and the parser is large, so it runs in a process of its own with a
// time, memory, page and length limit, no environment of ours, and nothing it prints is kept. Text that is drawn invisibly is
// read like any other, so a reviewer reads the extracted text before publishing it. Scanned pages have no text and are not
// recognised.
import { fork } from "node:child_process";
import { fileURLToPath } from "node:url";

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
  let timer: NodeJS.Timeout | undefined;
  let child: ReturnType<typeof fork> | undefined;
  try {
    // An empty environment: the parser gets no database password, key path or anything else of ours.
    const reader = child = fork(fileURLToPath(new URL("./pdf-worker.ts", import.meta.url)), [], {
      env: {}, execArgv: ["--max-old-space-size=256"], serialization: "advanced", stdio: ["ignore", "ignore", "ignore", "ipc"],
    });
    return await new Promise<string>((done, failed) => {
      timer = setTimeout(() => failed(fail("slow")), options.timeoutMs ?? TIMEOUT_MS);
      reader.on("message", (m) => {
        const answer = m as { text: string } | { failure: Failure };
        if ("text" in answer) done(answer.text);
        else failed(fail(answer.failure));
      });
      reader.on("error", () => failed(fail("unreadable")));
      reader.on("close", () => failed(fail("unreadable"))); // ignored if an answer has already come
      reader.send({ data: new Uint8Array(input), maxPages: MAX_PAGES, maxChars: MAX_CHARS }, (error) => {
        if (error) failed(fail("unreadable"));
      });
    });
  } finally {
    clearTimeout(timer);
    running--;
    child?.kill("SIGKILL"); // nothing to do if it has already ended
  }
}
