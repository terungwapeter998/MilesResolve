// Fixed one-minute window per key, held in memory, so it limits one process. ponytail: put the limit at the edge (proxy or
// gateway) when there is more than one intake process.
export function createLimiter({ perMinute, maxKeys = 10_000, now = Date.now }:
  { perMinute: number; maxKeys?: number; now?: () => number }): (key: string) => boolean {
  let window = -1;
  const seen = new Map<string, number>();
  return (key) => {
    const current = Math.floor(now() / 60_000);
    if (current !== window) { window = current; seen.clear(); }
    const n = seen.get(key);
    if (n === undefined && seen.size >= maxKeys) return false;
    seen.set(key, (n ?? 0) + 1);
    return (n ?? 0) < perMinute;
  };
}
