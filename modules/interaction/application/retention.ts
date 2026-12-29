// Erases message content that has passed its connection's retention period and is not on hold. The record itself stays.
export async function purgeExpiredContent(maintenancePool: { query(text: string, params?: unknown[]): Promise<unknown> },
  batch = 500): Promise<number> {
  let total = 0;
  for (;;) { // each batch is its own transaction; stopping at one batch would fall behind a busy connection
    const result = await maintenancePool.query("SELECT app.purge_expired_content($1) AS n", [batch]);
    const erased = Number((result as { rows: { n: number }[] }).rows[0]!.n);
    total += erased;
    if (erased < batch) return total;
  }
}
