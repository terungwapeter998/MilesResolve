// Counters and gauges in the Prometheus text format. Labels are a fixed allow-list: ids never become labels.
const LABELS = ["reason", "consumer", "code", "state", "provider"];

export function createMetrics() {
  const counts = new Map<string, number>();
  const gauges = new Map<string, number>();
  const series = (name: string, labels: [string, string | number][]) => `${name}{${labels.map(([k, v]) => `${k}="${v}"`).join(",")}}`;
  const pick = (fields: Record<string, string | number>) => LABELS.filter((k) => k in fields).map((k) => [k, fields[k]!] as [string, string | number]);
  return {
    log(name: string, fields: Record<string, string | number> = {}) {
      const key = series("mr_events_total", [["name", name], ...pick(fields)]);
      counts.set(key, (counts.get(key) ?? 0) + 1);
    },
    gauge(name: string, labels: Record<string, string>, value: number) {
      gauges.set(series(name, Object.entries(labels)), value);
    },
    clearGauges: () => gauges.clear(),
    render: () => [...counts, ...gauges].map(([k, v]) => `${k} ${v}`).join("\n") + "\n",
  };
}
