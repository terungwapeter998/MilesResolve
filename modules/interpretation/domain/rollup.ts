// What several messages of one conversation were found to be about, each finding with the messages that show it. Counted from
// stored interpretations: no model is asked and no words are produced. A person's correction stands in place of the model's
// codes, and has no positions. No I/O.
interface Located { start: number; end: number }
export interface Current {
  receiptId: string; status: string;
  result: { intents: ({ code: string } & Located)[]; topics: ({ code: string } & Located)[];
    urgencySignals: ({ kind: string } & Located)[] };
  correction: { intents: string[]; topics: string[]; urgency: string[] } | null;
}
export interface Finding { code: string; evidence: { receiptId: string; start: number | null; end: number | null }[] }

export function rollUp(messages: readonly Current[]) {
  const collect = (pick: (m: Current) => { code: string; start: number | null; end: number | null }[]): Finding[] => {
    const found = new Map<string, Finding["evidence"]>();
    for (const m of messages) {
      for (const { code, start, end } of pick(m)) {
        const evidence = found.get(code) ?? [];
        evidence.push({ receiptId: m.receiptId, start, end });
        found.set(code, evidence);
      }
    }
    return [...found].map(([code, evidence]) => ({ code, evidence }));
  };
  const corrected = (codes: string[]) => codes.map((code) => ({ code, start: null, end: null }));
  return {
    intents: collect((m) => (m.correction ? corrected(m.correction.intents) : m.result.intents)),
    topics: collect((m) => (m.correction ? corrected(m.correction.topics) : m.result.topics)),
    urgency: collect((m) => (m.correction ? corrected(m.correction.urgency)
      : m.result.urgencySignals.map((u) => ({ code: u.kind, start: u.start, end: u.end })))),
    waitingForReview: messages.filter((m) => m.status === "review_required" && !m.correction).map((m) => m.receiptId),
  };
}
