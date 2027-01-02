// Log hygiene, request measurement and loop heartbeats. Trace ids are in libs/foundation; nothing is exported to a tracing
// backend today.
import type { IncomingMessage, ServerResponse } from "node:http";
import { currentTrace, runIn, withTrace } from "../../libs/foundation/src/trace.ts";

export { currentTrace, traceFrom, withTrace } from "../../libs/foundation/src/trace.ts";

const SENSITIVE = /(password|passwd|secret|cookie|authorization|api_?key|email|phone|address$|^token$|_token$|^body$|^text$)/i;
/** Log fields are codes and counts. This is the net under that rule: known sensitive names are masked and long text cut. */
export function redact(fields: Record<string, string | number>): Record<string, string | number> {
  return Object.fromEntries(Object.entries(fields).map(([k, v]) =>
    [k, SENSITIVE.test(k) ? "[redacted]" : typeof v === "string" && v.length > 200 ? `${v.slice(0, 200)}…` : v]));
}
export const severityOf = (name: string) =>
  /(failed|parked|exhausted|broken)/.test(name) ? "error" : /(rejected|retry|refused|stalled|held)/.test(name) ? "warn" : "info";

/** Loops say they are alive each time round. One that stops saying so is stuck, whatever the process looks like. */
export function createHeartbeats(now: () => number = Date.now) {
  const loops = new Map<string, { last: number; limitMs: number }>();
  return {
    register(name: string, limitMs: number) { loops.set(name, { last: now(), limitMs }); },
    beat(name: string) { const l = loops.get(name); if (l) l.last = now(); },
    stalled: () => [...loops].filter(([, l]) => now() - l.last > l.limitMs).map(([name]) => name),
    render: () => [...loops].map(([name, l]) => `mr_loop_age_seconds{loop="${name}"} ${Math.round((now() - l.last) / 1000)}`).join("\n") + "\n",
  };
}

type Handler = (req: IncomingMessage, res: ServerResponse) => unknown;
interface Measured {
  metrics: { log(name: string, fields: Record<string, string | number>): void };
  log(name: string, fields: Record<string, string | number>): void;
}
/** Times every request, gives it an id the caller can quote, and refuses above a limit instead of queueing without end.
 * The caller's own trace headers are not believed: this is the public edge. Paths are not recorded. */
export function instrument(surface: string, handler: Handler, o: Measured, maxInFlight = 500): Handler {
  let inFlight = 0;
  return (req, res) => withTrace(undefined, () => {
    const started = Date.now(), trace = currentTrace()!;
    res.setHeader("x-request-id", trace.traceId);
    if (inFlight >= maxInFlight) {
      o.metrics.log("http.request", { surface, class: "5xx", reason: "overloaded" });
      res.writeHead(503, { "retry-after": "2" }).end();
      return;
    }
    inFlight++;
    res.once("close", () => {
      inFlight--;
      const latency = Date.now() - started;
      const fields = { surface, class: `${Math.floor(res.statusCode / 100)}xx`, latency_ms: latency };
      // every request is counted; only the failed and the slow are written out
      if (res.statusCode >= 500 || latency > 1000) runIn(trace, () => o.log("http.request", fields));
      else o.metrics.log("http.request", fields);
    });
    // every handler reads the address with new URL; one that cannot be read is answered here, not thrown inside them
    if (!URL.canParse(req.url ?? "/", "http://local")) {
      res.writeHead(400).end();
      return;
    }
    // the servers do not await: without this a rejected handler would end the process
    return Promise.resolve().then(() => handler(req, res)).catch((error) => {
      o.log("http.unhandled", { surface, code: String((error as { code?: unknown } | undefined)?.code ?? "error").slice(0, 20) });
      if (!res.headersSent) res.writeHead(500).end();
      else res.destroy();
    });
  });
}
