// Where addresses, card numbers and phone numbers are in a text. Redaction removes them and interpretation records them; both
// use this, so the two cannot disagree. It reduces what is shared; it cannot find everything.
export type SensitiveKind = "email" | "card" | "phone";
export interface Span { kind: SensitiveKind; start: number; end: number } // UTF-16 indices, half-open

const PATTERNS: [SensitiveKind, RegExp][] = [
  ["email", /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi],
  ["card", /\b(?:\d[ -]?){13,19}\b/g],
  ["phone", /\+?\d(?:[ ().-]?\d){7,}/g],
];

// A card number passes the Luhn check; most other long numbers, phone numbers included, do not.
const luhn = (digits: string) => [...digits].reverse().reduce((sum, d, i) => sum + (i % 2 ? (Number(d) * 2) % 10 + Math.floor(Number(d) / 5) : Number(d)), 0) % 10 === 0;

export function findSensitive(text: string): Span[] {
  const spans: Span[] = [];
  let rest = text; // what is already claimed is blanked, keeping every position
  for (const [kind, pattern] of PATTERNS) {
    for (const m of rest.matchAll(pattern)) {
      if (kind === "card" && !luhn(m[0].replaceAll(/\D/g, ""))) continue;
      const end = m.index + m[0].trimEnd().length;
      spans.push({ kind, start: m.index, end });
      rest = rest.slice(0, m.index) + "\u0001".repeat(end - m.index) + rest.slice(end);
    }
  }
  return spans.sort((a, b) => a.start - b.start);
}
