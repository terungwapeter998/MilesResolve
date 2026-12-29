// Flags passages that give different figures for what looks like the same thing, so a person can check before relying on
// either. A word-overlap rule, not an understanding of meaning: it misses figures written in words and paraphrases, and it
// can flag two rules that differ for a good reason. No I/O.
const FIGURE = /(\d+(?:[.,]\d+)?)\s*(%|percent\b|(?:minute|hour|day|week|month|year)s?\b)/i;
const MAX_STATEMENTS = 20;

export interface Conflict { passages: [string, string]; unit: string; values: [string, string] }
interface Statement { unit: string; value: string; words: Set<string> }

const statements = (text: string): Statement[] => text.split(/(?<=[.!?])\s+|\n+/).flatMap((sentence) => {
  const found = FIGURE.exec(sentence);
  if (!found) return [];
  const unit = found[2]!.toLowerCase();
  return [{ unit: unit === "%" ? "percent" : unit.replace(/s$/, ""), value: found[1]!,
    words: new Set(sentence.toLowerCase().match(/\p{L}{4,}/gu)) }];
}).slice(0, MAX_STATEMENTS);

/** At most one conflict per pair of passages from different documents. "About the same thing" is three shared words. */
export function conflicts(hits: readonly { passageId: string; documentId: string; text: string }[]): Conflict[] {
  const read = hits.map((h) => ({ ...h, statements: statements(h.text) }));
  const found: Conflict[] = [];
  for (const [i, a] of read.entries()) {
    for (const b of read.slice(i + 1)) {
      if (a.documentId === b.documentId) continue;
      pair: for (const x of a.statements) {
        for (const y of b.statements) {
          if (x.unit !== y.unit || x.value === y.value || [...x.words].filter((w) => y.words.has(w)).length < 3) continue;
          found.push({ passages: [a.passageId, b.passageId], unit: x.unit, values: [x.value, y.value] });
          break pair;
        }
      }
    }
  }
  return found;
}
