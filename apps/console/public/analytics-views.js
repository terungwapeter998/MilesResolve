"use strict";
// Measures. Every figure is shown with its definition, limits, period and the age of its data; "no data" is never 0.
// Tables only, so nothing depends on seeing a chart. Server text is written as text, never markup.
(() => {
  const button = (label, work) => h("button", { type: "button", onclick: run(work) }, label);
  const field = (label, control) => h("label", null, `${label} `, control);
  const select = (values) => h("select", null, ...values.map(([value, label]) => h("option", { value }, label)));
  const base = "/api/analytics";
  const HEADLINE = ["cases_opened", "verified_resolution_rate", "reopen_rate", "sla_breach_rate", "action_success_rate",
    "action_unknown_rate", "ai_rejection_rate", "ai_cost", "sync_failure_rate", "messages_received"];
  const dollars = (micros) => `US$ ${(micros / 1e6).toFixed(4)}`;
  const shown = (value, unit) => value === null ? "no data" : unit === "percent" ? `${value}%` : unit === "usd_micros" ? dollars(value)
    : unit === "count" || unit === "number" ? String(value) : `${value} ${unit}`;
  // a line for a measure over time, bars for one split; a single figure needs no chart
  const chart = (result) => {
    const m = result.metric, points = result.points;
    if (result.unavailable || points.length < 2) return "";
    const text = (v) => shown(v, m.unit);
    const over = points.every((p) => p.bucket), split = points.some((p) => p.group !== null);
    if (over && !split) return window.analyticsCharts.line(points.map((p) => ({ label: when(p.bucket), value: p.value })), m.name, text);
    if (!over) return window.analyticsCharts.bars(points.map((p) => ({ label: p.group ?? "", value: p.value })), m.name, text);
    // over time and split: one small chart per group, never more colours
    return h("div", null, ...[...new Set(points.map((p) => p.group))].slice(0, 8).map((g) => h("div", null, h("h5", null, g),
      window.analyticsCharts.line(points.filter((p) => p.group === g).map((p) => ({ label: when(p.bucket), value: p.value })), `${m.name}: ${g}`, text))));
  };
  const status = (sources) => sources.map((s) => `${s.kind}: ${s.status === "never" ? "never read" : s.status}${s.asOf ? `, as of ${when(s.asOf)}` : ""}`).join("; ");
  const save = (name, text) => {
    const url = URL.createObjectURL(new Blob([text], { type: "application/octet-stream" }));
    h("a", { href: url, download: name }).click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  };

  async function open() {
    const found = await api(base);
    const metric = select(found.metrics.map((m) => [m.id, m.name]));
    const days = select([["7", "7 days"], ["30", "30 days"], ["90", "90 days"], ["365", "365 days"]]);
    days.value = "30";
    const bucket = select([["none", "whole period"], ["day", "by day"], ["week", "by week"], ["month", "by month"]]);
    const by = h("select", null);
    const splits = () => by.replaceChildren(h("option", { value: "" }, "not split"),
      ...found.metrics.find((m) => m.id === metric.value).dims.map((d) => h("option", { value: d }, `by ${d}`)));
    metric.addEventListener("change", splits);
    splits();
    const out = h("div", { "aria-live": "polite" });
    const overview = h("div", null);
    const asked = (id, span = Number(days.value), end = Date.now()) => ({ metric: id, from: new Date(end - span * 86_400_000).toISOString(),
      to: new Date(end).toISOString(), bucket: bucket.value, by: by.value || null,
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone });

    show(
      h("h2", null, "Measures"),
      h("p", { class: "tag" }, "A measure describes what was recorded. A change between periods does not show what caused it."),
      h("p", null, found.enabled ? "Measurement is on. Figures are rebuilt about every ten minutes." : "Measurement is off for this workspace."),
      h("div", { class: "actions" }, button(found.enabled ? "Turn measurement off" : "Turn measurement on", async () => {
        await api(`${base}/enabled`, { enabled: !found.enabled });
        await open();
      }), button("Last 30 days at a glance", async () => {
        const rows = [];
        for (const id of HEADLINE) {
          const whole = { ...asked(id, 30), bucket: "none", by: null };
          const end = Date.parse(whole.from);
          const now = await api(`${base}/query`, whole);
          const before = await api(`${base}/query`, { ...whole, from: new Date(end - 30 * 86_400_000).toISOString(), to: whole.from });
          const value = (r) => r.unavailable || !r.points.length ? "no data" : shown(r.points[0].value, r.metric.unit);
          rows.push([now.metric.name, value(now), value(before), status(now.sources)]);
        }
        overview.replaceChildren(h("h3", null, "Last 30 days"), table(["Measure", "Last 30 days", "30 days before", "Data"], rows, "Nothing."));
      }), button("Costs", costs)),
      h("div", { class: "actions" }, button("Reports", async () => window.analyticsStudies.reports()),
        button("Experiments", async () => window.analyticsStudies.experiments()),
        button("Experiment instructions", async () => window.analyticsStudies.arms()),
        button("Compare groups", async () => window.analyticsStudies.compare()),
        button("Forecasts", async () => window.analyticsStudies.forecasts()),
        button("Savings estimate", async () => window.analyticsStudies.savings())),
      overview,
      h("h3", null, "Ask"),
      h("div", { class: "actions" }, field("Measure", metric), field("Period", days), field("Detail", bucket), field("Split", by),
        button("Show", async () => {
          const result = await api(`${base}/query`, asked(metric.value));
          const m = result.metric;
          out.replaceChildren(
            h("h4", null, `${m.name} (version ${m.version})`), h("p", null, m.definition),
            m.limitations ? h("p", { class: "tag" }, `Limits: ${m.limitations}`) : "",
            h("p", result.sources.every((s) => s.status === "fresh") ? { class: "tag" } : { role: "alert" }, `Data: ${status(result.sources)}`),
            chart(result),
            result.unavailable ? h("p", { class: "empty" }, "Nothing has been measured yet.")
              : table(["Period starting", "Split", "Value", "Out of", "95% interval"], result.points.map((p) => [
                p.bucket ? when(p.bucket) : "whole period", p.group ?? "", shown(p.value, m.unit),
                p.numerator === null ? String(p.denominator) : `${p.numerator} of ${p.denominator}`,
                p.interval ? `${p.interval[0]}% to ${p.interval[1]}%` : ""]), "Nothing happened in this period."));
        }), button("Records behind it", async () => {
          const { records } = await api(`${base}/records`, asked(metric.value));
          out.replaceChildren(h("h4", null, "Up to 100 records counted"), table(["When", "Record", "State", "Outcome"],
            records.map((r) => [when(r.occurredAt), r.sourceId, r.state, r.outcome ?? ""]), "None."));
        }), ...[["csv", "Export CSV"], ["xlsx", "Export spreadsheet"], ["pdf", "Export PDF"]].map(([format, label]) =>
          button(label, async () => {
            const file = await api(`${base}/file`, { ...asked(metric.value), format });
            save(file.filename, Uint8Array.from(atob(file.base64), (c) => c.charCodeAt(0)));
          }))),
      out,
      h("h3", null, "Data checks"),
      table(["Source", "State", "As of", "To look at"], found.sources.map((s) => [s.kind, s.status, s.asOf ? when(s.asOf) : "never",
        Object.entries(s.quality).filter(([, n]) => n > 0).map(([k, n]) => `${k}: ${n}`).join(", ")]), "Nothing read yet."));
  }

  async function costs() {
    const found = await api(`${base}/costs`);
    const category = select(["ai", "messaging", "connector", "infrastructure", "labour", "other"].map((v) => [v, v]));
    const method = select(["observed", "provider_reported", "allocated", "estimated"].map((v) => [v, v.replace("_", " ")]));
    const provider = h("input", { maxlength: 80 }), currency = h("input", { maxlength: 3, placeholder: "USD" });
    const amount = h("input", { type: "number", min: 0, step: 1 }), from = h("input", { type: "date" }), to = h("input", { type: "date" });
    const evidence = h("input", { maxlength: 500 });
    show(
      h("h2", null, "Costs"),
      h("p", { class: "tag" }, "Amounts are in minor units (for example cents) and are never converted or mixed. These are entries people made; model cost calculated by the platform is under Measures."),
      table(["Currency", "How known", "Category", "Total, minor units"], found.totals.map((t) => [t.currency, t.method, t.category, t.amountMinor]), "No costs recorded."),
      h("h3", null, "Entries"),
      table(["Period", "Category", "Provider", "Amount", "How known", "Evidence", ""], found.entries.map((e) => [
        `${e.periodStart} to ${e.periodEnd}`, e.category, e.provider, `${e.amountMinor} ${e.currency}`, e.method, e.evidence,
        e.voidedAt ? "voided" : button("Void", async () => { await api(`${base}/costs/${e.id}/void`, {}); await costs(); })]), "None."),
      h("h3", null, "Record a cost"),
      h("div", { class: "actions" }, field("Category", category), field("Provider", provider), field("Currency", currency),
        field("Amount (minor units)", amount), field("From", from), field("To", to), field("How known", method), field("Evidence", evidence),
        button("Record", async () => {
          await api(`${base}/costs`, { category: category.value, method: method.value, provider: provider.value,
            currency: currency.value.toUpperCase(), amountMinor: Number(amount.value), periodStart: from.value, periodEnd: to.value,
            evidence: evidence.value });
          await costs();
        })),
      h("div", { class: "actions" }, button("Back to measures", open)));
  }

  window.openAnalytics = open;
  document.getElementById("show-analytics").addEventListener("click", run(open));
})();
