"use strict";
// Reports, experiments, comparisons, forecasts and savings estimates. Server text is written as text, never markup.
(() => {
  const button = (label, work) => h("button", { type: "button", onclick: run(work) }, label);
  const field = (label, control) => h("label", null, `${label} `, control);
  const select = (values) => h("select", null, ...values.map(([value, label]) => h("option", { value }, label)));
  const input = (attrs = {}) => h("input", { maxlength: 200, ...attrs });
  const base = "/api/analytics";
  const zone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
  const back = () => h("div", { class: "actions" }, button("Back to measures", async () => window.openAnalytics()));
  const formats = () => select([["xlsx", "spreadsheet"], ["pdf", "PDF"], ["csv", "CSV"]]);
  const save = (file) => {
    const url = URL.createObjectURL(new Blob([Uint8Array.from(atob(file.base64), (c) => c.charCodeAt(0))], { type: "application/octet-stream" }));
    h("a", { href: url, download: file.filename }).click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  };
  const catalogue = () => api(base);
  const caseRates = (metrics) => metrics.filter((m) => m.unit === "percent" && m.dims.includes("category")).map((m) => [m.id, m.name]);

  async function reports() {
    const [found, known] = [await api(`${base}/reports`), await catalogue()];
    const name = input({ maxlength: 80 }), days = input({ type: "number", min: 1, max: 400, value: 30 });
    const cadence = select([["manual", "only when asked"], ["daily", "every day"], ["weekly", "every Monday"], ["monthly", "on the 1st"]]);
    const hour = input({ type: "number", min: 0, max: 23, value: 7 }), format = formats();
    const chosen = known.metrics.map((m) => [m, h("input", { type: "checkbox" })]);
    const label = (id) => known.metrics.find((m) => m.id === id)?.name ?? id;
    show(
      h("h2", null, "Reports"),
      h("p", { class: "tag" }, "Reports are read and downloaded here. Nothing is e-mailed or sent elsewhere."),
      field("Download as", format),
      table(["Name", "Measures", "Period", "Runs", "Next", ""], found.reports.map((r) => [r.name, r.items.map((i) => label(i.metric)).join(", "),
        `${r.days} days`, r.cadence, r.active && r.nextRunAt ? when(r.nextRunAt) : "-",
        h("span", null, button("Download now", async () => save(await api(`${base}/reports/${r.id}/file`, { format: format.value }))),
          r.cadence === "manual" ? "" : button(r.active ? "Stop schedule" : "Resume", async () => {
            await api(`${base}/reports/${r.id}/active`, { active: !r.active });
            await reports();
          }))]), "No saved reports."),
      h("h3", null, "Scheduled results (kept 90 days)"),
      table(["Report", "Due", "Result", ""], found.runs.map((u) => [found.reports.find((r) => r.id === u.reportId)?.name ?? "", when(u.scheduledFor),
        u.status === "ok" ? "ready" : `${u.status}: ${u.reason ?? ""}`,
        u.status === "ok" ? button("Download", async () => save(await api(`${base}/runs/${u.id}/file`, { format: format.value }))) : ""]), "None yet."),
      h("h3", null, "Save a report"),
      h("div", { class: "actions" }, field("Name", name), field("Days covered", days), field("Runs", cadence), field("At hour", hour)),
      h("fieldset", null, h("legend", null, "Measures (up to 20)"), ...chosen.map(([m, box]) => h("label", null, box, ` ${m.name}`))),
      h("div", { class: "actions" }, button("Save", async () => {
        await api(`${base}/reports`, { name: name.value, days: Number(days.value), cadence: cadence.value, hour: Number(hour.value),
          timezone: zone(), items: chosen.filter(([, box]) => box.checked).map(([m]) => ({ metric: m.id, by: null, bucket: "none" })) });
        await reports();
      })),
      back());
  }

  async function experiments() {
    const [found, known] = [await api(`${base}/experiments`), await catalogue()];
    const rates = caseRates(known.metrics);
    const name = input({ maxlength: 80 }), hypothesis = input({ maxlength: 1000 }), primary = select(rates), guard = select([["", "none"], ...rates]);
    const control = input({ maxlength: 1000 }), treatment = input({ maxlength: 1000 });
    const category = input({ maxlength: 60 }), channel = input({ maxlength: 20 });
    const baseline = input({ type: "number", min: 1, max: 99, value: 50 }), effect = input({ type: "number", min: 1, max: 50, value: 10 });
    const move = (e, state) => async () => {
      const reason = state === "stopped" ? await ask("Stop experiment", "Why is it stopping? At least 10 characters.", "Stop") : null;
      if (state === "stopped" && !reason) return;
      await api(`${base}/experiments/${e.id}/state`, { state, reason });
      await experiments();
    };
    const arm = (c) => `${c.hits} of ${c.of}`;
    show(
      h("h2", null, "Experiments"),
      h("p", { class: "tag" }, "Cases are split by the system; people follow the instruction of the case's arm. One experiment runs at a time, and results stay closed until the planned size or until it is stopped."),
      ...found.experiments.map((e) => h("section", null,
        h("h3", null, `${e.name} (${e.state})`), h("p", null, e.hypothesis),
        h("p", { class: "tag" }, `Control: ${e.controlText} Treatment: ${e.treatmentText} Planned: ${e.samplePerArm} settled cases per arm.`),
        h("div", { class: "actions" }, e.state === "draft" ? button("Approve", move(e, "approved")) : "",
          e.state === "approved" ? button("Start", move(e, "running")) : "", e.state === "stopped" ? "" : button("Stop", move(e, "stopped"))),
        !e.result ? "" : h("p", null, `Assigned: control ${e.result.progress.control}, treatment ${e.result.progress.treatment}; settled in the smaller arm ${e.result.progress.settled}.`),
        !e.result || e.result.notYet ? "" : h("div", null, ...e.result.warnings.map((w) => h("p", { role: "alert" }, w)),
          table(["Measure", "Control", "Treatment", "Difference, points", "95% interval", "p (adjusted)"], e.result.measures.map((m) => [
            m.metric, arm(m.control), arm(m.treatment), m.difference ? String(m.difference.points) : "no data",
            m.difference ? m.difference.interval.join(" to ") : "", String(m.adjustedP)]), "None.")))),
      h("h3", null, "Register"),
      h("div", { class: "actions" }, field("Name", name), field("Hypothesis (20+ characters)", hypothesis), field("Judged by", primary),
        field("Also watch", guard), field("Control instruction", control), field("Treatment instruction", treatment),
        field("Only category code", category), field("Only channel", channel), field("Rate today, %", baseline),
        field("Smallest change worth seeing, points", effect), button("Register", async () => {
          await api(`${base}/experiments`, { name: name.value, hypothesis: hypothesis.value, primaryMetric: primary.value,
            guardrails: guard.value ? [guard.value] : [], controlText: control.value, treatmentText: treatment.value,
            category: category.value, channel: channel.value, baselinePercent: Number(baseline.value), minEffectPoints: Number(effect.value) });
          await experiments();
        })),
      back());
  }

  async function compare() {
    const known = await catalogue();
    const metric = select(caseRates(known.metrics)), by = select(["channel", "queue", "category", "priority", "language"].map((v) => [v, v]));
    const treated = input(), other = input(), changed = input({ type: "date" }), days = input({ type: "number", min: 7, max: 120, value: 28 });
    const out = h("div", { "aria-live": "polite" });
    show(
      h("h2", null, "Compare with a group that did not change"),
      h("p", { class: "tag" }, "Difference in differences: how much more one group's rate moved than another's after a change."),
      h("div", { class: "actions" }, field("Rate", metric), field("Grouped by", by), field("Group that changed", treated),
        field("Comparison group", other), field("Date of change", changed), field("Days each side", days), button("Estimate", async () => {
          const r = await api(`${base}/compare`, { metric: metric.value, by: by.value, treated: treated.value, other: other.value,
            changedAt: changed.value, days: Number(days.value) });
          const effect = (e) => e ? `${e.points} points (95%: ${e.interval.join(" to ")})` : "too few cases";
          out.replaceChildren(h("p", null, h("strong", null, r.verdict)), h("p", null, `Estimate: ${effect(r.effect)}`),
            h("p", null, `Same sum one period earlier, where nothing changed: ${effect(r.placebo)}`), h("p", { class: "tag" }, r.caution),
            table(["Group and period", "Cases"], ["changed group, before", "changed group, after", "comparison, before", "comparison, after"]
              .map((label, i) => [label, `${r.cells[i].hits} of ${r.cells[i].of}`]), ""));
        })),
      out, back());
  }

  async function forecasts() {
    const [known, past] = [await catalogue(), await api(`${base}/forecasts`)];
    const metric = select(known.metrics.filter((m) => m.unit === "count").map((m) => [m.id, m.name]));
    const out = h("div", { "aria-live": "polite" });
    show(
      h("h2", null, "Forecasts"),
      h("p", { class: "tag" }, "Daily counts for the next 14 days, from past weeks. It knows nothing of holidays, campaigns or outages."),
      h("div", { class: "actions" }, field("Measure", metric), button("Forecast", async () => {
        const r = await api(`${base}/forecast`, { metric: metric.value });
        if (!r.forecast) { out.replaceChildren(h("p", { class: "empty" }, `No forecast: ${r.reason}.`)); return; }
        const f = r.forecast;
        const points = [...r.recent.map((p) => ({ label: p.date, value: p.value })),
          ...f.points.map((p) => ({ label: p.date, value: p.value, low: p.low, high: p.high, forecast: true }))];
        out.replaceChildren(
          h("p", null, `Method ${f.method}, from ${f.historyDays} days. In past weeks it was off by ${f.meanError} a day on average.`),
          h("p", { class: "tag" }, "Solid: recorded. Dashed: forecast. Shaded: where 8 in 10 past errors fell."),
          window.analyticsCharts.line(points, "Recorded and forecast daily counts", (v) => String(Math.round(v * 10) / 10)),
          table(["Date", "Forecast", "Likely range"], f.points.map((p) => [p.date, String(p.value), `${p.low} to ${p.high}`]), "None."));
      })),
      out,
      h("h3", null, "How earlier forecasts turned out"),
      table(["Measure", "Made", "Method", "Days passed", "Average error", "Inside range", ""], past.forecasts.map((f) => [f.metric,
        when(f.madeAt), f.method, String(f.days), f.meanError === null ? "-" : String(f.meanError), f.insideRange ?? "-",
        f.worse ? h("strong", null, "no longer fits") : ""]), "None made."),
      back());
  }

  async function savings() {
    const found = await api(`${base}/savings?days=30`);
    const operation = input({ maxlength: 80 }), low = input({ type: "number", min: 0 }), high = input({ type: "number", min: 0 });
    const hourly = input({ type: "number", min: 0 }), currency = input({ maxlength: 3 }), evidence = input({ maxlength: 500 });
    show(
      h("h2", null, "Estimated effort avoided (last 30 days)"),
      h("p", { role: "note" }, "An estimate from your own assumptions. It is not money saved."),
      table(["Action type", "Verified automated", "Minutes each", "Low", "High", "Evidence for the assumption"], found.lines.map((l) => [
        l.operation, String(l.verifiedAutomated), `${l.minutesLow} to ${l.minutesHigh}`, `${l.lowMinor} ${l.currency}`,
        `${l.highMinor} ${l.currency}`, l.evidence]), "No assumptions recorded, so there is no estimate."),
      h("p", { class: "tag" }, `Assumes: ${found.assumptions.join(" ")} Leaves out: ${found.excluded.join(", ")}. Amounts are in minor units.`),
      h("h3", null, "Record an assumption"),
      h("div", { class: "actions" }, field("Action type", operation), field("Minutes a person would need, at least", low), field("at most", high),
        field("Cost of an hour, minor units", hourly), field("Currency", currency), field("How you know (20+ characters)", evidence),
        button("Record", async () => {
          await api(`${base}/baselines`, { operation: operation.value, minutesLow: Number(low.value), minutesHigh: Number(high.value),
            hourlyCostMinor: Number(hourly.value), currency: currency.value.toUpperCase(), evidence: evidence.value });
          await savings();
        })),
      back());
  }

  async function arms() {
    const found = await api(`${base}/arms`);
    show(h("h2", null, "Experiment instructions for open cases"),
      table(["Case", "Experiment", "Arm", "Do this"], found.arms.map((a) => [a.reference, a.name, a.arm, a.instruction]), "No experiment is running."),
      back());
  }

  window.analyticsStudies = { reports, experiments, compare, forecasts, savings, arms };
})();
