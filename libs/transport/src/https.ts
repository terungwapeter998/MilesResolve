// The one way out of the platform: HTTPS only, no redirects followed, no private or local addresses, a bounded wait and a
// bounded answer. The address is checked in the lookup the connection itself uses, so a name cannot change in between.
import { lookup, type LookupAddress } from "node:dns";
import { request } from "node:https";
import { BlockList, isIP } from "node:net";

const blocked = new BlockList();
for (const [net, bits] of [["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12],
  ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.88.99.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24],
  ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4]] as const) {
  blocked.addSubnet(net, bits, "ipv4");
}

/** IPv6 is allowed only from global unicast, which excludes loopback, link-local, private and mapped addresses; the ranges
 * inside it that carry an IPv4 address (Teredo, 6to4) and the documentation range are refused too. */
const global6 = new BlockList(), tunnelled = new BlockList();
global6.addSubnet("2000::", 3, "ipv6");
for (const [net, bits] of [["2001::", 32], ["2001:db8::", 32], ["2002::", 16]] as const) tunnelled.addSubnet(net, bits, "ipv6");

export function publicAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 4) return !blocked.check(address, "ipv4");
  return family === 6 && global6.check(address, "ipv6") && !tunnelled.check(address, "ipv6");
}

export interface Exchange {
  method: "GET" | "POST"; url: string; headers: Record<string, string>; body?: Uint8Array;
  timeoutMs?: number | undefined; /** Most bytes of the answer to keep. 0 discards it. */ readLimit?: number | undefined;
}
export type Answer =
  | { status: number; headers: Record<string, string>; body?: Uint8Array }
  | { error: "not_sent" | "no_answer"; code: string };

export function exchange({ method, url, headers, body, timeoutMs = 10_000, readLimit = 0 }: Exchange): Promise<Answer> {
  const target = new URL(url);
  const host = target.hostname.replace(/^\[|\]$/g, "");
  if (target.protocol !== "https:" || target.username || target.password || (isIP(host) && !publicAddress(host))) {
    return Promise.resolve({ error: "not_sent", code: "blocked_address" });
  }
  return new Promise((done) => {
    let connected = false;
    const req = request(target, {
      method, agent: false, signal: AbortSignal.timeout(timeoutMs),
      headers: body ? { ...headers, "content-length": String(body.byteLength) } : headers,
      lookup: (name, options, callback) => lookup(name, { ...options, all: true }, (error, found) => {
        const addresses = found as LookupAddress[];
        const bad = error ?? (addresses.length === 0 || addresses.some((a) => !publicAddress(a.address))
          ? Object.assign(new Error("address not allowed"), { code: "BLOCKED_ADDRESS" }) : null);
        if (options.all) (callback as (e: Error | null, a: LookupAddress[]) => void)(bad, addresses ?? []);
        else callback(bad, addresses?.[0]?.address ?? "", addresses?.[0]?.family ?? 4);
      }),
    }, (res) => {
      const status = res.statusCode ?? 0;
      const answered: Record<string, string> = {};
      for (const [k, v] of Object.entries(res.headers)) if (typeof v === "string") answered[k] = v;
      if (readLimit <= 0) {
        res.resume(); // the status is the answer
        return done({ status, headers: answered });
      }
      const parts: Buffer[] = [];
      let size = 0;
      res.on("data", (part: Buffer) => {
        size += part.length;
        if (size > readLimit) res.destroy(); // too long to be the answer asked for
        else parts.push(part);
      });
      res.on("end", () => done({ status, headers: answered, body: Buffer.concat(parts) }));
      res.on("close", () => done({ status, headers: answered })); // cut off: no body, so it establishes nothing
    });
    // Until the TLS session exists nothing of the request has left.
    req.on("socket", (socket) => socket.once("secureConnect", () => { connected = true; }));
    req.on("error", (error: Error & { code?: string }) => {
      const code = String(error.code ?? error.name).toLowerCase().replace(/[^a-z0-9_]/g, "").slice(0, 30) || "error";
      done({ error: connected ? "no_answer" : "not_sent", code });
    });
    req.end(body);
  });
}
