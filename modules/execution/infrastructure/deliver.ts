// One HTTPS POST, once. No redirects (node does not follow them), no private or local addresses, a bounded wait, and the
// answer's body is discarded unless a status lookup asks for a bounded amount of it. The address is checked in the lookup
// the connection itself uses, so a name cannot change between check and connect.
import { lookup, type LookupAddress } from "node:dns";
import { request } from "node:https";
import { BlockList, isIP } from "node:net";
import type { Sent } from "../domain/outcome.ts";

const blocked = new BlockList();
for (const [net, bits] of [["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12],
  ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4]] as const) {
  blocked.addSubnet(net, bits, "ipv4");
}

/** IPv6 is allowed only from the global unicast range, which excludes loopback, link-local, private and mapped addresses. */
const global6 = new BlockList();
global6.addSubnet("2000::", 3, "ipv6");

export function publicAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 4) return !blocked.check(address, "ipv4");
  return family === 6 && global6.check(address, "ipv6") && !address.toLowerCase().startsWith("2001:db8") && !address.startsWith("2002:");
}

export interface Delivery { url: string; body: Uint8Array; headers: Record<string, string>; timeoutMs?: number; readLimit?: number }
export type Delivered = Sent & { body?: Uint8Array };

export function deliver({ url, body, headers, timeoutMs = 10_000, readLimit = 0 }: Delivery): Promise<Delivered> {
  const target = new URL(url);
  const host = target.hostname.replace(/^\[|\]$/g, "");
  if (target.protocol !== "https:" || target.username || target.password || (isIP(host) && !publicAddress(host))) {
    return Promise.resolve({ error: "not_sent", code: "blocked_address" });
  }
  return new Promise((done) => {
    let connected = false;
    const req = request(target, {
      method: "POST", agent: false, signal: AbortSignal.timeout(timeoutMs),
      headers: { ...headers, "content-type": "application/json", "content-length": String(body.byteLength) },
      lookup: (name, options, callback) => lookup(name, { ...options, all: true }, (error, found) => {
        const addresses = found as LookupAddress[];
        const bad = error ?? (addresses.length === 0 || addresses.some((a) => !publicAddress(a.address))
          ? Object.assign(new Error("address not allowed"), { code: "BLOCKED_ADDRESS" }) : null);
        if (options.all) (callback as (e: Error | null, a: LookupAddress[]) => void)(bad, addresses ?? []);
        else callback(bad, addresses?.[0]?.address ?? "", addresses?.[0]?.family ?? 4);
      }),
    }, (res) => {
      const status = res.statusCode ?? 0;
      if (readLimit <= 0) {
        res.resume(); // the status is the answer
        return done({ status });
      }
      const parts: Buffer[] = [];
      let size = 0;
      res.on("data", (part: Buffer) => {
        size += part.length;
        if (size > readLimit) res.destroy(); // too long to be the answer asked for
        else parts.push(part);
      });
      res.on("end", () => done({ status, body: Buffer.concat(parts) }));
      res.on("close", () => done({ status })); // cut off: no body, so it establishes nothing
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
