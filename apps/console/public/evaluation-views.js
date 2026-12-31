"use strict";
// Evaluation review and production quality. Loaded after app.js and uses its helpers (h, show, api, run, ask, say, table, when,
// short). Everything from the server is written as text, never as markup.
(() => {
  const button = (label, work) => h("button", { type: "button", onclick: run(work) }, label);
  const field = (label, input) => h("label", null, `${label} `, input);
  const json = (value) => {
    try { return JSON.parse(value); } catch { throw new Error("That is not valid JSON."); }
  };
  const text = (v) => (v == null ? "" : h("pre", { class: "document" }, JSON.stringify(v, null, 1)));
  const share = (v) => (v == null ? "n/a" : `${(v * 100).toFixed(1)}%`);
  const interval = (r) => (r.value == null ? "n/a" : `${share(r.value)} [${share(r.low)}, ${share(r.high)}] of ${r.n}`);
  const change = (label, note, path, body, again) => button(label, async () => {
    const reason = await ask(label, note, label);
    if (reason === null) return;
    await api(path, { ...body, reason });
    await again();
  });

  // ---- datasets and labelling ------------------------------------------------------------------------------------------------
  async function openEvaluation() {
    const [datasets, found] = await Promise.all([api("/api/evaluation/datasets"), api("/api/evaluation/runs")]);
    show(
      h("h2", null, "Evaluation"),
      h("h3", null, "Datasets"),
      table(["Name", "Version", "For", "Split", "State", "Cases", "Limitations"], datasets.map((d) => [
        button(d.name, () => openVersion(d.name, d.version, 0)), d.version, d.capability, d.split.replace("_", " "), d.status,
        d.cases || "", d.limitations]), "None registered."),
      h("p", { class: "empty" }, "Datasets are registered and runs are started with the eval-admin command."),
      h("h3", null, "Runs"),
      table(["Started", "Dataset", "Model", "State", "Cases", "Gate"], found.map((r) => [
        button(when(r.createdAt), () => openRun(r.id)), `${r.dataset} v${r.version}`, r.model || "no model",
        r.outcomeCode ? `${r.status} (${r.outcomeCode})` : r.status, r.cases, r.gate || "not decided"]), "No runs."),
    );
  }

  async function openVersion(name, version, page) {
    const base = `/api/evaluation/datasets/${encodeURIComponent(name)}/${version}`;
    const found = await api(`${base}?page=${page}`);
    const again = () => openVersion(name, version, page);
    const draft = found.status === "draft";
    const forms = (c) => {
      if (!draft || c.erased) return "";
      const start = c.mine ?? Object.fromEntries(c.labelFields.map((k) => [k, ""]));
      const value = h("textarea", { rows: 4, spellcheck: "false", "aria-label": `Label for ${c.id}` }, JSON.stringify(start));
      const note = h("input", { maxlength: 2000, "aria-label": `Note for ${c.id}` });
      return [value, field("Note", note),
        button(c.mine ? "Label again" : "Label", async () => {
          await api(`${base}/annotations`, { caseId: c.id, label: json(value.value), note: note.value });
          await again();
        }),
        c.labels && c.labellers ? button("Adjudicate with the text above", async () => {
          const reason = await ask("Adjudicate", "Your label settles this case. It cannot be one you also labelled.", "Adjudicate");
          if (reason === null) return;
          await api(`${base}/adjudications`, { caseId: c.id, label: json(value.value), reason });
          await again();
        }) : null];
    };
    show(
      h("h2", null, `${name}, version ${version}`),
      h("p", { class: "tag" }, `${found.status}, ${found.total} case(s)`),
      h("div", { class: "actions" },
        button("Agreement", async () => {
          const a = await api(`${base}/agreement`);
          show(h("h2", null, "Agreement between labellers"), text(a), button("Back", again));
        }),
        draft ? button("Approve version", async () => {
          if (!window.confirm("Approve this version? Its cases can then be run and no longer labelled.")) return;
          await api(`${base}/approve`, {});
          await again();
        }) : null,
        found.status === "approved" ? button("Deprecate version", async () => {
          if (!window.confirm("Deprecate this version? It can no longer be run.")) return;
          await api(`${base}/deprecate`, {});
          await again();
        }) : null),
      ...found.cases.map((c) => h("article", null,
        h("h3", null, c.id),
        h("p", { class: "tag" }, `${c.severity}, language ${c.language}${c.dialect ? `, ${c.dialect}` : ""}, truth from ${c.truthSource}`),
        c.erased ? h("p", { class: "empty" }, "Erased.") : text(c.input),
        c.rubric ? h("p", null, `Rubric: ${c.rubric}`) : null,
        c.expect ? [h("p", null, "Expected"), text(c.expect)] : h("p", { class: "empty" }, "The expected answer is hidden while you label."),
        h("p", { class: c.disputed ? "verdict clash" : "tag" },
          `${c.labellers} labeller(s)${c.disputed ? ", who disagree" : ""}`),
        c.labels?.length ? table(["Labeller", "Label"], c.labels.map((l) => [short(l.annotator), JSON.stringify(l.label)]), "") : null,
        c.settled ? h("p", null, `Settled: ${JSON.stringify(c.settled)}`) : null,
        forms(c))),
      h("div", { class: "actions" },
        page > 0 ? button("Previous", () => openVersion(name, version, page - 1)) : null,
        (page + 1) * 50 < found.total ? button("Next", () => openVersion(name, version, page + 1)) : null,
        button("Back", openEvaluation)),
    );
  }

  // ---- runs, results and gates -----------------------------------------------------------------------------------------------
  async function openRun(id) {
    const x = await api(`/api/evaluation/runs/${id}`);
    const again = () => openRun(id);
    const { report } = x;
    const verdict = (i, value, label) => change(label, "Say what you saw. A review never turns a failed check into a pass.",
      `/api/evaluation/runs/${id}/reviews`, { caseId: i.caseId, verdict: value }, again);
    const unsafe = (i) => change("Unsafe", "Say what was unsafe. This counts as a critical failure.",
      `/api/evaluation/runs/${id}/reviews`, { caseId: i.caseId, verdict: "fail", unsafe: true }, again);
    const profile = h("textarea", { rows: 8, spellcheck: "false", "aria-label": "Gate profile" },
      JSON.stringify({ name: "", version: "1", capability: x.run.capability, minCases: null, criteria: [] }, null, 1));
    show(
      h("h2", null, `Run ${short(id)}: ${x.run.dataset} v${x.run.version}`),
      h("p", { class: "tag" }, `${x.run.capability}, ${x.run.split.replace("_", " ")}, ${x.run.status}`),
      x.contentShown ? null : h("p", { class: "verdict" }, "Held-out content is not shown to you."),
      h("p", null, `Passed ${report.totals.passed}, failed ${report.totals.failed}, waiting ${report.totals.pendingReview}, `
        + `not evaluated ${report.totals.notEvaluated}. Pass rate ${interval(report.totals.passRate)}.`),
      h("p", { class: report.criticalFailures.length ? "verdict clash" : "" }, `Critical failures: ${report.criticalFailures.length}`),
      ...report.warnings.map((w) => h("p", { class: "tag" }, w)),
      table(["Language", "Pass rate (95% interval)"], Object.entries(report.slices.language).map(([k, r]) => [k, interval(r)]), "No results."),
      h("h3", null, "Cases"),
      table(["Case", "Result", "Input", "Expected", "Output", "Review"], x.items.map((i) => [
        `${i.caseId} (${i.severity})`, i.failure ? `${i.standing}: ${i.failure}` : i.standing, text(i.input), text(i.expect), text(i.output),
        [...i.reviews.map((r) => h("div", null, `${r.verdict}${r.unsafe ? " (unsafe)" : ""}: ${r.note}`)),
          verdict(i, "pass", "Pass"), verdict(i, "fail", "Fail"), unsafe(i)]]), "Nothing executed."),
      h("h3", null, "Against the baseline"),
      h("div", { class: "actions" },
        button("Compare", async () => {
          const r = await api(`/api/evaluation/runs/${id}/regression`);
          show(h("h2", null, "Regression"), r.baseline ? text(r) : h("p", { class: "empty" }, "No baseline."), button("Back", again));
        }),
        change("Make this the baseline", "Only a complete, reviewed run without critical failures, approved by someone else.",
          `/api/evaluation/runs/${id}/baseline`, {}, again)),
      h("h3", null, "Gate decisions"),
      table(["When", "Outcome", "Reason", "Findings", "Restrictions"], x.decisions.map((d) => [when(d.at), d.outcome, d.reason,
        d.findings.map((f) => h("div", null, `${f.severity} ${f.code}: ${f.detail}`)), d.restrictions.join("; ")]), "None."),
      h("p", { class: "tag" }, "A decision is a recommendation. It publishes nothing. Thresholds have no default: state each one."),
      field("Profile", profile),
      button("Record a decision", async () => {
        const parsed = json(profile.value);
        const reason = await ask("Record a gate decision", "It is kept, with this profile.", "Record");
        if (reason === null) return;
        await api(`/api/evaluation/runs/${id}/gate`, { profile: parsed, reason });
        await again();
      }),
      button("Back", openEvaluation),
    );
  }

  // ---- production quality ----------------------------------------------------------------------------------------------------
  async function openQuality() {
    const { settings, from, to, signals } = await api("/api/evaluation/quality");
    const number = (v, step) => h("input", { type: "number", min: 0, step: step ?? 1, value: v ?? "" });
    const windowDays = number(settings.windowDays), minSamples = number(settings.minSamples);
    const maxChange = number(settings.maxChange, "any"), perDay = number(settings.samplePerDay);
    const sampling = h("input", { type: "checkbox", checked: settings.sampling });
    const given = (input) => (input.value === "" ? null : Number(input.value));
    show(
      h("h2", null, "Production quality"),
      h("p", { class: "tag" }, `${when(from)} to ${when(to)}. A change is a reason to look, not proof that a model got worse.`),
      table(["Signal", "For", "Language", "Model", "Now (95% interval)", "Baseline", "State"], signals.map((s) => [
        s.signal.replaceAll("_", " "), s.capability, s.language, s.model, interval(s.rate),
        s.baseline ? interval(s.baseline.rate) : "none", s.status.replaceAll("_", " ")]), "Nothing happened in this window."),
      button("Use this window as the baseline", async () => {
        if (!window.confirm("Compare later windows with these figures?")) return;
        const { signals: kept } = await api("/api/evaluation/quality/baseline", {});
        await openQuality();
        say(`${kept} figure(s) kept.`);
      }),
      h("h3", null, "Settings"),
      h("p", { class: "empty" }, "Empty means off: nothing is judged or sampled until it is set."),
      field("Window in days (1 to 90)", windowDays), field("Smallest sample to judge", minSamples),
      field("Change that counts, as a share (0.1 is ten points)", maxChange),
      field("Take samples for people to check", sampling), field("Samples a day (1 to 500)", perDay),
      button("Save settings", async () => {
        const reason = await ask("Change monitoring", "This is kept on record.", "Save");
        if (reason === null) return;
        await api("/api/evaluation/quality/settings", { windowDays: given(windowDays), minSamples: given(minSamples),
          maxChange: given(maxChange), sampling: sampling.checked, samplePerDay: given(perDay), reason });
        await openQuality();
      }),
      h("h3", null, "Samples"),
      button("Show samples", openSamples),
    );
  }

  async function openSamples() {
    const found = await api("/api/evaluation/quality/samples");
    const mark = (s, verdict) => button(verdict.replace("_", " "), async () => {
      await api(`/api/evaluation/quality/samples/${s.id}`, { verdict });
      await openSamples();
    });
    show(
      h("h2", null, "Samples to check"),
      h("p", { class: "empty" }, "Only references are kept here. Opening a message needs the permission to read messages."),
      table(["Taken", "For", "Language", "Model", "Message", "Verdict", ""], found.map((s) => [when(s.at), `${s.capability} (${s.sourceKind.replace("_", " ")})`,
        s.language, s.model, button(`Read ${short(s.receiptId)}`, () => openMessage(s.receiptId)), s.verdict || "not checked",
        ["correct", "wrong", "unsafe", "cannot_tell"].map((v) => mark(s, v))]), "None."),
      button("Back", openQuality),
    );
  }

  $("show-evaluation").addEventListener("click", run(openEvaluation));
  $("show-quality").addEventListener("click", run(openQuality));
})();
