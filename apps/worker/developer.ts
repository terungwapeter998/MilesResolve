// Webhook delivery and the thirty-day purge. Without MR_WEBHOOK_KEY_FILE nothing is sent; deliveries wait.
import { readFileSync } from "node:fs";
import { deliver, purge, type deliver as Deliver } from "../../modules/developer/api/index.ts";

export function createDeveloperRunner(o: {
  maintenance: Parameters<typeof Deliver>[0]; keyFile: string | undefined; log: Parameters<typeof Deliver>[2];
}) {
  const master = o.keyFile ? readFileSync(o.keyFile, "utf8").trim() : "";
  let nextPurge = 0;
  return async (): Promise<number> => {
    if (Date.now() >= nextPurge) {
      nextPurge = Date.now() + 3_600_000;
      await purge(o.maintenance);
    }
    return master ? deliver(o.maintenance, master, o.log) : 0;
  };
}
