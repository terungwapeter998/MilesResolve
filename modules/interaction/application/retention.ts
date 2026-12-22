// Erases message content that has passed its connection's retention period and is not on hold. The record itself stays.
export async function purgeExpiredContent(maintenancePool: { query(text: string, params?: unknown[]): Promise<unknown> },
  batch = 500): Promise<number> {
  const result = await maintenancePool.query("SELECT app.purge_expired_content($1) AS n", [batch]);
  return Number((result as { rows: { n: number }[] }).rows[0]!.n);
}
