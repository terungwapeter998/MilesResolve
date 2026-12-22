// Failure classification and backoff. Only a short code is ever recorded: messages may hold customer data.
const CODE = /^[a-z0-9_]{1,40}$/;

export class PermanentError extends Error {
  readonly reason: string;
  constructor(reason: string) {
    super(reason);
    this.reason = CODE.test(reason) ? reason : "permanent_error";
  }
}

// Database error classes that running again cannot fix: bad data, integrity violation, no privilege or our own refusals.
const PERMANENT_SQL = /^(22|23|42|55)/;

export function classify(error: unknown): { permanent: boolean; code: string } {
  if (error instanceof PermanentError) return { permanent: true, code: error.reason };
  const sql = (error as { code?: unknown } | null)?.code;
  if (typeof sql === "string" && /^[0-9A-Z]{5}$/.test(sql)) return { permanent: PERMANENT_SQL.test(sql), code: `db_${sql}` };
  return { permanent: false, code: "handler_error" };
}

export function retryDelaySeconds(attempt: number, { baseSeconds, maxSeconds }: { baseSeconds: number; maxSeconds: number },
  random: () => number = Math.random): number {
  const ceiling = Math.min(maxSeconds, baseSeconds * 2 ** Math.min(attempt - 1, 30));
  return Math.max(1, Math.ceil(random() * ceiling));
}
