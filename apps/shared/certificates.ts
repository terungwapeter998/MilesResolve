// Time left on certificate files this process can read. A file it cannot read counts as expired, so that the alert fires.
import { X509Certificate } from "node:crypto";
import { readFileSync } from "node:fs";
import { basename } from "node:path";

export function certificateExpiry(list: string | undefined, now: number = Date.now()) {
  return (list ?? "").split(",").map((p) => p.trim()).filter(Boolean).map((path) => {
    try {
      const until = Date.parse(new X509Certificate(readFileSync(path)).validTo);
      return { file: basename(path), seconds: Math.floor((until - now) / 1000) };
    } catch {
      return { file: basename(path), seconds: 0 };
    }
  });
}
