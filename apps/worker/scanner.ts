// Runs the operator's virus scanner over quarantined chat files. MR_SCAN_COMMAND is a program and its arguments, run without a
// shell, given the file on standard input; exit 0 is clean, 1 is infected (as clamdscan does), anything else decides nothing.
// Without it nothing is scanned and nothing is released.
import { spawn } from "node:child_process";
import { scanPending, unscannedWorkspaces } from "../../modules/continuity/api/index.ts";
import { withTenant, type Pool } from "../../libs/tenant-context/src/with-tenant.ts";

export function runScanCommand(argv: string[], body: Buffer): Promise<"clean" | "rejected" | null> {
  return new Promise((done) => {
    const child = spawn(argv[0]!, argv.slice(1), { stdio: ["pipe", "ignore", "ignore"], timeout: 60_000 });
    child.on("error", () => done(null));
    child.on("close", (code) => done(code === 0 ? "clean" : code === 1 ? "rejected" : null));
    child.stdin.on("error", () => {}); // a scanner that stops reading still reports by its exit code
    child.stdin.end(body);
  });
}

export function createScanner(deps: { appPool: Pool; maintenance: Parameters<typeof unscannedWorkspaces>[0]; command: string;
  mintToken(tenant: string): string; log(name: string, fields?: Record<string, string | number>): void }) {
  const argv = deps.command.split(" ").filter(Boolean);
  return async () => {
    let done = 0;
    for (const { tenant } of await unscannedWorkspaces(deps.maintenance)) {
      try {
        done += await withTenant(deps.appPool, deps.mintToken(tenant), (tx) => scanPending(tx, (body) => runScanCommand(argv, body)));
      } catch (error) {
        deps.log("attachment.scan_failed", { code: String((error as { code?: unknown }).code ?? "error").slice(0, 20) });
      }
    }
    return done;
  };
}
