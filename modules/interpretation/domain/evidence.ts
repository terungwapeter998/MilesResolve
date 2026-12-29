// Finds a model's quote and says where it is in the ORIGINAL message. The model saw the redacted text, so the quote is looked
// for there and the position carried back. Offsets from a model are never used. Positions are code points, half-open.
import type { Span } from "../../../libs/foundation/src/sensitive-text.ts";

export interface Evidence { start: number; end: number; repeated: boolean }

export const placeholder = (s: Span) => `[${s.kind} removed]`;

/** A position in the redacted text, moved to the original. Inside a placeholder it widens to the whole removed span. */
function toOriginal(at: number, spans: Span[], side: "start" | "end"): number {
  let shift = 0; // original minus redacted, before `at`
  for (const s of spans) {
    const from = s.start - shift, to = from + placeholder(s).length;
    if (at < from || (at === from && side === "end")) break;
    if (at < to || (at === to && side === "end")) return side === "start" ? s.start : s.end;
    shift += s.end - s.start - placeholder(s).length;
  }
  return at + shift;
}

const splits = (text: string, at: number) => // between the two halves of one character
  /[\uD800-\uDBFF]/.test(text[at - 1] ?? "") && /[\uDC00-\uDFFF]/.test(text[at] ?? "");

export function locate(quote: string, sent: string, original: string, spans: Span[]): Evidence | null {
  if (quote === "") return null;
  // Words inside a placeholder are ours, not the customer's. A quote of the whole placeholder stands for what it replaced.
  let shift = 0;
  const ours = spans.map((s) => {
    const from = s.start - shift, to = from + placeholder(s).length;
    shift += s.end - s.start - placeholder(s).length;
    return [from, to] as const;
  });
  const theirs = (at: number) => !ours.some(([from, to]) => at >= from && at + quote.length <= to && quote.length < to - from);
  const next = (after: number) => {
    let at = sent.indexOf(quote, after);
    while (at >= 0 && !theirs(at)) at = sent.indexOf(quote, at + 1);
    return at;
  };
  const found = next(0);
  if (found < 0 || splits(sent, found) || splits(sent, found + quote.length)) return null;
  const points = (end: number) => [...original.slice(0, end)].length;
  return {
    start: points(toOriginal(found, spans, "start")),
    end: points(toOriginal(found + quote.length, spans, "end")),
    repeated: next(found + 1) >= 0,
  };
}
