// Encryption and secrets checks. Only what can be observed from where this runs; the rest is reported as not checked,
// never as passed. No result, message or error ever carries a secret's value.

export type Outcome = "passed" | "warning" | "failed" | "not_checked";
export interface Check { check: string; outcome: Outcome; detail: string }

const SECRET_SHAPES: readonly RegExp[] = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /\bsk-[A-Za-z0-9_-]{20,}/,
  /\bAKIA[0-9A-Z]{16}\b/,
  /\bgh[pousr]_[A-Za-z0-9]{30,}/,
  /\bxox[abprs]-[A-Za-z0-9-]{10,}/,
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/,
  /\b(password|passwd|secret|api[_-]?key|token)\s*[:=]\s*\S{6,}/i,
  /\b[a-z][a-z0-9+.-]*:\/\/[^\s/:@]+:[^\s/@]+@/i, // a password inside an address
];
/** True when a piece of text looks like it holds a credential. It catches common shapes, not every secret. */
export const secretIn = (value: unknown): boolean => {
  if (typeof value === "string") return SECRET_SHAPES.some((s) => s.test(value));
  if (Array.isArray(value)) return value.some(secretIn);
  return typeof value === "object" && value !== null && Object.values(value).some(secretIn);
};

export interface Host {
  env: Record<string, string | undefined>;
  platform: string;
  /** Size and permission bits, or undefined when the file cannot be read. */
  file(path: string): { size: number; mode: number } | undefined;
}
const SECRET_NAME = /(PASSWORD|SECRET|TOKEN|API_?KEY|_KEY)(_|$)/;
const NOT_A_SECRET = /_(KID|TTL|URL|NAME|DIR)$/;
const OURS = /^(MR_|PG|OPENAI|ANTHROPIC|GEMINI|GOOGLE)/;
const LOCAL = /^(localhost|127\.|::1|\[::1\]|\/)/;
/** This host, or a service name on a private network (no dot): unencrypted is a weakness, but not across a public path. */
const near = (host: string) => LOCAL.test(host) || !host.includes(".");

export function checkHost(host: Host): Check[] {
  const checks: Check[] = [];
  const add = (check: string, outcome: Outcome, detail: string) => checks.push({ check, outcome, detail });
  for (const [name, value] of Object.entries(host.env).sort(([a], [b]) => a.localeCompare(b))) {
    if (!value) continue;
    if (/_FILE(_|$)/.test(name)) {
      if (!SECRET_NAME.test(name)) continue;
      const found = host.file(value);
      if (!found || found.size === 0) add(`secret_file:${name}`, "failed", "the file cannot be read or is empty");
      else if (host.platform === "win32") add(`secret_file:${name}`, "not_checked", "file permissions are not checked on this system");
      else if (found.mode & 0o004) add(`secret_file:${name}`, "warning", "readable by every account on this host");
      else add(`secret_file:${name}`, "passed", "present and not readable by every account");
    } else if (OURS.test(name) && SECRET_NAME.test(name.replace("PGPASSWORD", "PG_PASSWORD")) && !NOT_A_SECRET.test(name)) {
      add(`secret_in_environment:${name}`, "failed", "a secret is given as a value; give it in a file");
    }
  }
  const dbHost = host.env.PGHOST ?? "";
  if (host.env.PGSSLMODE === "require" || host.env.PGSSLMODE === "verify-full") add("database_transport", "passed", "TLS with certificate checking is required");
  else add("database_transport", near(dbHost) ? "warning" : "failed", "PGSSLMODE is not require or verify-full");
  for (const [name, value] of Object.entries(host.env)) {
    if (!value?.startsWith("http://") || LOCAL.test(value.slice(7))) continue;
    add(`plain_http:${name}`, "failed", "an address without TLS");
  }
  return checks;
}

export function checkDatabase(facts: { ssl: boolean | null; passwords: string }, dbHost = ""): Check[] {
  return [
    { check: "database_connection_encrypted", outcome: facts.ssl ? "passed" : near(dbHost) ? "warning" : "failed",
      detail: facts.ssl ? "this connection is encrypted" : "this connection is not encrypted" },
    { check: "database_password_storage", outcome: facts.passwords === "scram-sha-256" ? "passed" : "failed",
      detail: `password_encryption is ${facts.passwords.slice(0, 20)}` },
  ];
}
/** The one query the database checks need. */
export const DATABASE_FACTS = `SELECT (SELECT ssl FROM pg_catalog.pg_stat_ssl WHERE pid = pg_catalog.pg_backend_pid()) AS ssl,
  pg_catalog.current_setting('password_encryption') AS passwords`;

/** From the first bytes of a backup file: a plain dump is recognisable, and so are the common encrypted forms. */
export function checkBackup(head: Uint8Array): Check {
  const text = Buffer.from(head.subarray(0, 40)).toString("latin1");
  const made = (outcome: Outcome, detail: string): Check => ({ check: "backup_encrypted", outcome, detail });
  if (text.startsWith("PGDMP") || text.startsWith("--") || text.startsWith("\x1f\x8b")) return made("failed", "the backup is not encrypted");
  if (text.startsWith("age-encryption.org/") || text.startsWith("-----BEGIN PGP MESSAGE-----") || text.startsWith("Salted__")
      || (head[0]! & 0x80) !== 0) return made("passed", "the file is in an encrypted form");
  return made("not_checked", "the form of the file is not recognised");
}

/** Not observable from inside the platform. Listed so that silence is not read as a pass. */
export const NOT_OBSERVABLE: readonly Check[] = [
  { check: "database_volume_encrypted", outcome: "not_checked", detail: "set and evidenced by whoever hosts the database" },
  { check: "key_rotation", outcome: "not_checked", detail: "record it as a control with evidence" },
];
