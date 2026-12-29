// Small, bounded building blocks for the HTTP layer. Both are in memory and per process: with more than one server instance a shared
// store is needed (recorded as a limitation). Neither grows without bound, so a flood cannot exhaust memory.
export interface Limiter { allow(key: string): boolean }

/** Fixed-window limiter: at most `max` calls per `windowMs` per key. At `maxKeys` keys the oldest are dropped, never the newest. */
export function createLimiter(opts: { max: number; windowMs: number; maxKeys?: number; now?: () => number }): Limiter {
  const { max, windowMs, maxKeys = 10_000, now = Date.now } = opts;
  if (!(max >= 1) || !(windowMs >= 1)) throw new Error("limiter needs positive max and window");
  const hits = new Map<string, { start: number; count: number }>();
  return {
    allow(key) {
      const t = now();
      const e = hits.get(key);
      if (e && t - e.start < windowMs) {
        e.count += 1;
        return e.count <= max;
      }
      hits.delete(key); // re-insert so the map stays ordered oldest to newest
      if (hits.size >= maxKeys) {
        for (const k of hits.keys()) { hits.delete(k); if (hits.size < maxKeys) break; }
      }
      hits.set(key, { start: t, count: 1 });
      return true;
    },
  };
}

export interface PendingStore<T> { put(value: T): string | undefined; take(id: string): T | undefined }

/** Single-use values with a time limit and a size cap. `take` removes the value whether or not it is still valid. */
export function createPendingStore<T>(opts: { ttlMs: number; max: number; newId: () => string; now?: () => number }): PendingStore<T> {
  const { ttlMs, max, newId, now = Date.now } = opts;
  const items = new Map<string, { value: T; at: number }>();
  const sweep = (t: number) => { for (const [k, v] of items) { if (t - v.at >= ttlMs) items.delete(k); else break; } };
  return {
    put(value) {
      const t = now();
      sweep(t);
      if (items.size >= max) return undefined; // refuse new logins rather than evict a login someone is in the middle of
      const id = newId();
      items.set(id, { value, at: t });
      return id;
    },
    take(id) {
      const e = items.get(id);
      items.delete(id);
      return e && now() - e.at < ttlMs ? e.value : undefined;
    },
  };
}
