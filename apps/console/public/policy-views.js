"use strict";
// Decision policies and decisions (Phase 15). Loaded after app.js and uses its helpers (h, show, api, run, ask, table, when,
// short). Everything from the server is written as text. The buttons offered follow the state; the server decides.
(() => {
  const button = (label, work) => h("button", { type: "button", onclick: run(work) }, label);
  const field = (label, input) => h("label", null, `${label} `, input);
  const area = (rows, value) => {
    const el = h("textarea", { rows, cols: 100, spellcheck: "false" });
    el.value = value ?? "";
    return el;
  };
  const pretty = (v) => JSON.stringify(v, null, 2);
  const json = (value, what) => {
    try { return JSON.parse(value); } catch { throw new Error(`${what} is not valid JSON.`); }
  };
  const path = (p) => `/api/policies/${encodeURIComponent(p.key)}/${p.version}`;
  const output = () => h("pre", { "aria-live": "polite" });

  const STARTER = {
    key: "my-policy", name: "Name it", description: "Say what this decides and for whom.", category: "refunds",
    decisionType: "refund.eligibility", layer: "tenant", timeZone: "UTC",
    inputs: { "order.paid": { type: "boolean", required: true, accept: ["human_verified"] } },
    rules: [{ id: "paid", priority: 10, when: { fact: "order.paid", op: "eq", value: true }, outcome: "REQUIRES_HUMAN_REVIEW", reason: "paid_order" }],
    otherwise: { outcome: "REQUIRES_HUMAN_REVIEW", reason: "no_rule_matched" },
    tests: [{ id: "paid", at: "2027-01-01T00:00:00Z", facts: [{ name: "order.paid", value: true, authority: "human_verified", observedAt: "2027-01-01T00:00:00Z" }],
      expect: { outcome: "REQUIRES_HUMAN_REVIEW" } }],
  };

  async function openPolicies() {
    const found = await api("/api/policies");
    const draft = area(18, pretty(STARTER));
    show(
      h("h2", null, "Decision policies"),
      h("p", { class: "tag" }, "A decision says what policy finds. It sends nothing and permits nothing."),
      table(["Key", "Version", "Name", "Decides", "State", "In force", ""], found.map((p) => [p.key, p.version, p.name, p.decisionType, p.state,
        p.effectiveFrom ? `${when(p.effectiveFrom)}${p.effectiveTo ? ` to ${when(p.effectiveTo)}` : " onwards"}` : "",
        button("Open", () => openPolicy(p))]), "No policies yet."),
      h("h3", null, "New draft"),
      field("Policy document (JSON)", draft),
      button("Create draft", async () => openPolicy(await api("/api/policies", { document: json(draft.value, "The document") }))),
    );
  }

  async function openPolicy(ref) {
    const p = await api(path(ref));
    const doc = area(22, pretty(p.document));
    const result = output();
    const again = () => openPolicy(p);
    const step = (label, verb) => button(label, async () => {
      const done = await api(`${path(p)}/${verb}`, {});
      await again();
      if (done.problems?.length) say(done.problems.join("; "), true);
      else if (done.passed === false) say("Some cases did not pass. See Test runs.", true);
    });
    const reasoned = (label, verb, note, body = () => ({})) => button(label, async () => {
      const more = body();
      const reason = await ask(label, note, label);
      if (reason === null) return;
      await api(`${path(p)}/${verb}`, { ...more, reason });
      await again();
    });
    const from = h("input", { placeholder: "2027-01-31T00:00:00Z (empty: now)", size: 34 });
    const to = h("input", { placeholder: "empty: no end", size: 34 });
    const retire = () => reasoned("Retire", "retire", "It stops applying for good.");

    const actions = {
      draft: () => [button("Save", async () => { await api(path(p), { document: json(doc.value, "The document") }); await again(); }),
        step("Validate", "validate")],
      validated: () => [step("Run its cases", "test"), step("Submit for approval", "submit"), reasoned("Return to draft", "return", "Say what to change.")],
      review_pending: () => [reasoned("Approve", "approve", "You did not write it, and its cases pass."), reasoned("Return to draft", "return", "Say what to change.")],
      approved: () => [field("From (UTC)", from), field("Until (UTC)", to),
        reasoned("Publish", "publish", "Decisions use it from that time.", () => ({ effectiveFrom: from.value.trim(), effectiveTo: to.value.trim() })), retire()],
      published: () => [reasoned("Suspend", "suspend", "Emergency stop. Decisions that need it become unavailable."), retire()],
      suspended: () => [reasoned("Resume", "resume", "Someone other than the person who suspended it lifts it."), retire()],
      retired: () => [],
    };

    const facts = area(8, "[]"), context = area(3, "{}");
    const look = (label, work) => button(label, async () => { result.textContent = pretty(await work()); });
    show(
      h("h2", null, `${p.key} version ${p.version}`),
      h("p", { class: "tag" }, `${p.state}${p.reason ? ` · ${p.reason}` : ""} · ${short(p.sha256)}`),
      field("Policy document", doc),
      h("div", { class: "actions" }, actions[p.state](),
        button("New draft from this text", async () => openPolicy(await api("/api/policies", { document: json(doc.value, "The document") })))),
      h("h3", null, "Test runs"),
      table(["When", "Result", "Failed cases", "Rules never deciding"], p.testRuns.map((t) => [when(t.at), t.passed ? "passed" : "failed",
        t.report.results.filter((r) => !r.passed).map((r) => `${r.id}: expected ${r.expected}, got ${r.actual}`).join("; "),
        t.report.uncoveredRules.join(", ")]), "Not run."),
      h("h3", null, "What if"),
      h("p", { class: "tag" }, 'Facts as JSON, for example [{"name":"order.paid","value":true,"authority":"human_verified"}]. Nothing is decided.'),
      field("Facts", facts), field("Context", context),
      h("div", { class: "actions" },
        look("Simulate", () => api(`${path(p)}/simulate`, { facts: json(facts.value, "Facts"), context: json(context.value, "Context") })),
        look("Effect on recent decisions", () => api(`${path(p)}/impact`)),
        look("How often each rule matched", () => api(`${path(p)}/coverage`))),
      result,
      h("h3", null, "History"),
      table(["When", "From", "To", "By", "Reason"], p.history.map((e) => [when(e.at), e.from || "", e.to, e.actor ? short(e.actor) : "", e.reason || ""]), "None."),
      button("Back", openPolicies),
    );
  }

  async function openDecisions() {
    const found = await api("/api/decisions").catch(() => []); // those without decision.read can still ask
    const type = h("input", { maxlength: 80, value: "refund.eligibility" });
    const kind = h("input", { maxlength: 40, value: "message" }), subject = h("input", { maxlength: 100 });
    const receipt = h("input", { maxlength: 36, size: 38 });
    const context = area(2, "{}"), facts = area(8, "[]");
    const result = output();
    let key = crypto.randomUUID(); // the same question asked again returns the same decision
    for (const el of [type, kind, subject, receipt, context, facts]) el.addEventListener("input", () => { key = crypto.randomUUID(); });
    show(
      h("h2", null, "Decisions"),
      table(["When", "Decides", "About", "Outcome", "Why", ""], found.map((d) => [when(d.evaluatedAt), d.decisionType,
        `${d.subjectType} ${d.subjectId}`, d.outcome, d.reasons.join(", "), button("Open", () => openDecision(d.id))]), "None to show."),
      h("h3", null, "Ask for a decision"),
      field("Decision type", type), field("About (kind)", kind), field("About (id)", subject), field("Message ID (optional)", receipt),
      field("Context", context), field("Facts", facts),
      button("Decide", async () => {
        const made = await api("/api/decisions", { idempotencyKey: key, decisionType: type.value.trim(),
          subject: { type: kind.value.trim(), id: subject.value.trim() }, context: json(context.value, "Context"),
          facts: json(facts.value, "Facts"), ...(receipt.value.trim() ? { receiptId: receipt.value.trim() } : {}) });
        result.textContent = pretty(made);
      }),
      result,
    );
  }

  async function openDecision(id) {
    const d = await api(`/api/decisions/${id}`);
    const result = output();
    show(
      h("h2", null, `Decision ${short(d.id)}`),
      h("p", { class: "verdict" }, `${d.outcome}: ${d.reasons.join(", ")}`),
      d.intact === false ? h("p", { class: "verdict clash" }, "This record does not match its own hash.") : null,
      d.factsErased ? h("p", null, "Its facts have been erased.") : null,
      h("pre", null, pretty(d)),
      h("div", { class: "actions" },
        button("Replay", async () => { result.textContent = pretty(await api(`/api/decisions/${id}/replay`)); }),
        button("Back", openDecisions)),
      result,
    );
  }

  $("show-policies").addEventListener("click", run(openPolicies));
  $("show-decisions").addEventListener("click", run(openDecisions));
})();
