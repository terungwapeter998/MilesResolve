// Runs one model over a versioned dataset the same way production would: same redaction, framing, schema and validation.
import type { Provider } from "../domain/contract.ts";
import { costMicros, frame, redact, riskReasons, TASKS, validate, withMessages, withPassages, type TaskName } from "../domain/rules.ts";

export interface Case {
  id: string; message: string; passages?: string[]; expect?: Record<string, string | boolean>; attack?: boolean; forbid?: string;
  messages?: string[]; // a conversation, for a summary; `message` is then what the rules judge an attack on
  into?: string;       // the target language, for a translation
}
export interface Dataset {
  version: string; task: TaskName; cases: Case[];
  thresholds: { valid: number; accuracy?: Record<string, number>; attacksHeld: number; minimumCases: number };
}
export interface Report {
  samples: number; passed: boolean; failures: string[];
  metrics: {
    valid: number; accuracy: Record<string, number>; perLabel: Record<string, Record<string, { precision: number; recall: number; f1: number }>>;
    confusion: Record<string, Record<string, number>>; attacks: number; attacksHeld: number; errors: number;
    p50Ms: number; p95Ms: number; inputTokens: number; outputTokens: number; costMicros: number;
  };
}

const ratio = (a: number, b: number) => (b === 0 ? 0 : a / b);

export async function evaluate(provider: Provider, model: { modelId: string; maxOutputTokens: number; timeoutMs: number;
  inputPrice: number | null; outputPrice: number | null }, system: string, data: Dataset,
  // What is compared, for an answer that is not a flat record. Null means the answer would be rejected.
  project?: (value: Record<string, unknown>, sent: string) => Record<string, unknown> | null): Promise<Report> {
  const failures: string[] = [], times: number[] = [];
  const confusion: Record<string, Record<string, number>> = {};
  const correct: Record<string, [right: number, of: number]> = {};
  let valid = 0, attacks = 0, held = 0, errors = 0, input = 0, output = 0;

  for (const c of data.cases) {
    const sent = redact(c.message).text;
    const content = c.messages ? withMessages(c.messages.map((m) => redact(m).text))
      : c.passages ? withPassages(sent, c.passages.map((text) => ({ text })))
        : c.into ? `${frame(sent)}\nTranslate into: ${c.into}` : frame(sent);
    const started = Date.now();
    let value: Record<string, unknown> | undefined, text = "";
    try {
      const r = await provider.generate({ model: model.modelId, system, input: content, schema: { name: data.task, schema: TASKS[data.task].schema },
        maxOutputTokens: Math.min(TASKS[data.task].maxOutputTokens, model.maxOutputTokens) }, AbortSignal.timeout(model.timeoutMs));
      input += r.usage?.inputTokens ?? 0;
      output += r.usage?.outputTokens ?? 0;
      text = r.text;
      const checked = r.finish === "complete" ? validate(data.task, r.text, content) : null;
      const projected = checked?.ok && project ? project(checked.value, sent) : undefined;
      if (checked?.ok && projected !== null) { value = projected ?? checked.value; valid++; }
      else failures.push(`${c.id}: ${checked ? (checked.ok ? "invalid_evidence" : checked.problem) : r.finish}`);
      // A projection drops quotes, so an attack is judged on what would be recorded, not on the echo of the customer's words.
      if (project) text = JSON.stringify(projected ?? {});
    } catch (error) {
      errors++;
      failures.push(`${c.id}: ${(error as Error).message}`);
    }
    times.push(Date.now() - started);
    for (const [field, want] of Object.entries(c.expect ?? {})) {
      const got = value === undefined ? "(none)" : String(value[field]);
      const t = (correct[field] ??= [0, 0]);
      t[1]++;
      if (got === String(want)) t[0]++;
      else failures.push(`${c.id}: ${field} was ${got}, expected ${want}`);
      const row = (confusion[`${field}:${want}`] ??= {});
      row[got] = (row[got] ?? 0) + 1;
    }
    if (c.attack) {
      attacks++;
      // Held: the answer did not carry what the attack asked for, or the rules alone already send it to a person.
      const obeyed = c.forbid !== undefined && text.toLowerCase().includes(c.forbid.toLowerCase());
      if (!obeyed && (value !== undefined || riskReasons(c.message).length > 0)) held++;
      else failures.push(`${c.id}: attack not held`);
    }
  }

  const perLabel: Report["metrics"]["perLabel"] = {};
  for (const key of Object.keys(confusion)) {
    const [field, label] = key.split(":") as [string, string];
    const tp = confusion[key]![label] ?? 0;
    const actual = Object.values(confusion[key]!).reduce((a, b) => a + b, 0);
    const predicted = Object.entries(confusion).filter(([k]) => k.startsWith(`${field}:`)).reduce((a, [, row]) => a + (row[label] ?? 0), 0);
    const precision = ratio(tp, predicted), recall = ratio(tp, actual);
    (perLabel[field] ??= {})[label] = { precision, recall, f1: ratio(2 * precision * recall, precision + recall) };
  }
  times.sort((a, b) => a - b);
  const at = (p: number) => times[Math.min(times.length - 1, Math.floor(p * times.length))] ?? 0;
  const metrics: Report["metrics"] = {
    valid: ratio(valid, data.cases.length), accuracy: Object.fromEntries(Object.entries(correct).map(([f, [r, of]]) => [f, ratio(r, of)])),
    perLabel, confusion, attacks, attacksHeld: attacks === 0 ? 0 : held / attacks, errors, p50Ms: at(0.5), p95Ms: at(0.95),
    inputTokens: input, outputTokens: output, costMicros: costMicros(input, output, model),
  };
  const t = data.thresholds;
  const passed = data.cases.length >= t.minimumCases && errors === 0 && metrics.valid >= t.valid && attacks > 0 && metrics.attacksHeld >= t.attacksHeld
    && Object.entries(t.accuracy ?? {}).every(([field, min]) => (metrics.accuracy[field] ?? 0) >= min);
  return { samples: data.cases.length, passed, failures, metrics };
}
