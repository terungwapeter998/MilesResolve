"use strict";
// Further actions and workflows. Loaded after app.js and uses its helpers (h, show, api, run, ask, table, when, short).
// Everything from the server is written as text, never as markup.
(() => {
  const button = (label, work) => h("button", { type: "button", onclick: run(work) }, label);
  const text = (v) => (v == null ? "(erased)" : JSON.stringify(v));
  /** A change confirmed with a written reason, then the page again. */
  const change = (label, note, path, body, again) => button(label, async () => {
    const reason = await ask(label, note, label);
    if (reason === null) return;
    await api(path, { ...body, reason });
    await again();
  });
  const plain = (label, path, again) => button(label, async () => { await api(path, {}); await again(); });
  const json = (value) => {
    try { return JSON.parse(value); } catch { throw new Error("That is not valid JSON."); }
  };

  async function openActions() {
    const { types, operations, suggestions } = await api("/api/operations");
    const work = await api("/api/operations/work");
    const checks = new Map(work.open.map((w) => [w.id, w]));
    // Made once per screen, so pressing Ask twice after a lost answer asks once.
    const requestKey = `ui:${crypto.randomUUID()}`;
    const act = (o, verb, label, note, body) => change(label, note, `/api/operations/${o.id}/${verb}`, body, openActions);
    const buttons = (o) => {
      const found = [button("History", () => openHistory(o.id))];
      if (o.state === "awaiting_approval") {
        found.push(act(o, "approve", "Approve", `${o.operation} goes to ${o.url} with exactly:\n\n${text(o.args)}`, { payloadSha256: o.payloadSha256 }),
          act(o, "reject", "Reject", "Say why it should not be done.", {}));
      }
      if (["awaiting_approval", "approved"].includes(o.state)) found.push(act(o, "revoke", "Revoke", "Withdraw it before it is sent.", {}));
      if (["awaiting_approval", "approved", "retrying"].includes(o.state)) found.push(plain("Cancel", `/api/operations/${o.id}/cancel`, openActions));
      if (o.state === "accepted") {
        found.push(plain("Check now", `/api/operations/${o.id}/check`, openActions),
          plain("Stop checking", `/api/operations/${o.id}/stop-checking`, openActions));
      }
      if (o.state === "unknown") {
        found.push(act(o, "reconcile", "It happened", "Say how you checked with the receiving system.", { happened: true }),
          act(o, "reconcile", "It did not happen", "Say how you checked with the receiving system.", { happened: false }));
      }
      if (["succeeded", "failed", "unknown"].includes(o.state)) {
        found.push(act(o, "verify", "Verified", "Say what you found in the receiving system.", { confirmed: true }),
          act(o, "verify", "Not found", "Say what you found in the receiving system.", { confirmed: false }));
      }
      if (o.args && ["denied", "rejected", "cancelled", "expired", "succeeded", "failed"].includes(o.state)) {
        found.push(plain("Erase details", `/api/operations/${o.id}/erase`, openActions));
      }
      return found;
    };
    show(
      h("h2", null, "Actions"),
      h("h3", null, "Types and this workspace's rules"),
      table(["Type", "Platform", "Rule", ""], types.map((t) => [t.operation, t.state === "ACTIVE" ? "on" : "off",
        t.rule ? `v${t.rule.version} ${t.rule.enabled ? "on" : "off"}, ${t.rule.approvalsRequired} approval(s), ${t.rule.maxPerDay} a day`
          + (t.rule.currency ? `, up to ${t.rule.maxAmountMinor} ${t.rule.currency} (minor units)` : "") : "none: denied",
        [button("Set rule", () => openRule(t)), button("Ask", () => openRequest(t, requestKey))]]), "No types."),
      h("h3", null, "Suggestions"),
      table(["Type", "Details", "Note", ""], suggestions.map((s) => [s.operation, text(s.args), s.note || "",
        [change("Ask for this", "You become the requester; another person must approve.", `/api/suggestions/${s.id}/request`, {}, openActions),
          plain("Dismiss", `/api/suggestions/${s.id}/dismiss`, openActions)]]), "None."),
      h("h3", null, "Requests"),
      table(["Asked", "Type", "State", "Why", "Details", ""], operations.map((o) => {
        const w = checks.get(o.id);
        const known = [o.state, o.evidence, w?.contradicted ? "DISPUTED" : ""].filter(Boolean).join(", ");
        return [when(o.createdAt), o.operation, known, o.refusals.join(", ") || o.outcomeCode || "", text(o.args), buttons(o)];
      }), "None."),
      h("p", { class: "empty" }, "“acknowledged” means the receiving system accepted it, not that it was done. “verified” means it said what became of it. “accepted” is still being checked."),
      h("h3", null, "Destinations with failures"),
      table(["Type", "Failures in a row", "Paused until", ""], work.destinations.map((d) => [d.operation, d.failures, d.pausedUntil ? when(d.pausedUntil) : "",
        button("Reset", async () => {
          await api("/api/operations/destinations/reset", { operation: d.operation });
          await openActions();
        })]), "None."),
      h("h3", null, "Adapters"),
      table(["Name", "Version", "Verified against", "Limitations"], work.adapters.map((a) => [a.name, a.version, a.verifiedAgainst, a.limitations]), "None."),
    );
  }

  async function openHistory(id) {
    const x = await api(`/api/operations/${id}`);
    show(
      h("h2", null, `Action ${short(id)}`),
      table(["When", "Check", "Effect", "Why"], x.decisions.map((d) => [when(d.createdAt), d.stage, d.effect, d.refusals.join(", ")]), "None."),
      table(["When", "Decision", "By", "Reason"], x.approvals.map((a) => [when(a.createdAt), a.decision, short(a.decidedBy), a.reason]), "No approvals."),
      table(["Attempt", "Started", "Result", "Code"], x.attempts.map((a) => [a.attempt, when(a.startedAt), a.state || "running", a.outcomeCode || ""]), "Never sent."),
      table(["When", "Verified", "By", "Evidence"], x.verifications.map((v) => [when(v.createdAt), v.verdict, short(v.verifiedBy), v.evidence]), "Not verified."),
      button("Back", openActions),
    );
  }

  const field = (label, input) => h("label", null, `${label} `, input);
  function openRule(t) {
    const money = Object.values(t.fields).some((f) => f.kind === "money");
    const number = (value) => h("input", { type: "number", min: 0, value: value ?? "" });
    const enabled = h("input", { type: "checkbox", checked: t.rule?.enabled ?? false });
    const approvals = number(t.rule?.approvalsRequired), minutes = number(t.rule?.approvalTtlMinutes), perDay = number(t.rule?.maxPerDay);
    const max = number(t.rule?.maxAmountMinor), currency = h("input", { maxlength: 3, value: t.rule?.currency ?? "" });
    const given = (input) => (input.value === "" ? null : Number(input.value));
    show(
      h("h2", null, `Rule for ${t.operation}`),
      h("p", { class: "tag" }, "A new version replaces the old one. Anything approved under the old one is refused."),
      field("Allow", enabled), field("Approvals needed (1 to 5)", approvals), field("Minutes to approve and send (5 to 10080)", minutes),
      field("Most in a day", perDay),
      money ? [field("Largest amount, in minor units", max), field("Currency (three letters)", currency)] : [],
      button("Save", async () => {
        const reason = await ask("Change the rule", "This is kept on record.", "Save");
        if (reason === null) return;
        await api("/api/operations/rules", { operation: t.operation, enabled: enabled.checked, maxAmountMinor: money ? given(max) : null,
          currency: money ? currency.value.trim().toUpperCase() : null, approvalsRequired: given(approvals),
          approvalTtlMinutes: given(minutes), maxPerDay: given(perDay), reason });
        await openActions();
      }),
      button("Back", openActions),
    );
  }

  function openRequest(t, requestKey) {
    const inputs = Object.entries(t.fields).map(([key, f]) => [key, f, f.kind === "enum"
      ? h("select", null, f.values.map((v) => h("option", { value: v }, v)))
      : h("input", { type: f.kind === "money" ? "number" : "text", maxlength: f.max })]);
    show(
      h("h2", null, `Ask for ${t.operation}`),
      inputs.map(([key, f, input]) => field(`${key}${f.required ? "" : " (optional)"}${f.kind === "money" ? " in minor units" : ""}`, input)),
      button("Ask", async () => {
        const args = {};
        for (const [key, f, input] of inputs) {
          if (input.value !== "") args[key] = f.kind === "money" ? Number(input.value) : input.value;
        }
        const reason = await ask("Ask for this action", "Another person must approve before anything is sent.", "Ask");
        if (reason === null) return;
        await api("/api/operations", { operation: t.operation, args, reason, requestKey });
        await openActions();
      }),
      button("Back", openActions),
    );
  }

  async function openWorkflows() {
    const { platform, definitions, runs } = await api("/api/workflows");
    const work = await api("/api/workflows/work");
    const extra = new Map(work.runs.map((r) => [r.id, r]));
    const draftBox = h("input", { type: "checkbox" });
    const deadline = h("input", { type: "datetime-local" });
    // Made once per screen, so pressing Start twice after a lost answer gives one run.
    const startKey = `ui:${crypto.randomUUID()}`;
    const nameInput = h("input", { maxlength: 60 });
    const steps = h("textarea", { rows: 6, spellcheck: "false" });
    const input = h("textarea", { rows: 4, spellcheck: "false" });
    const subject = h("input", { maxlength: 36, spellcheck: "false" });
    const which = h("select", null, definitions.map((d) => h("option", { value: d.name }, `${d.name} v${d.version}`)));
    const live = (r) => !["succeeded", "failed", "cancelled"].includes(r.state);
    const buttons = (r) => {
      const found = [button("History", () => openRun(r.id))];
      if (r.state === "waiting_approval") {
        for (const [verb, label] of [["approve", "Approve step"], ["reject", "Reject step"]]) {
          found.push(change(label, `Step ${r.step} of ${r.name}. All arguments of the run:\n\n${text(r.input)}`,
            `/api/workflows/runs/${r.id}/${verb}`, { step: r.step }, openWorkflows));
        }
      }
      const more = extra.get(r.id) || {};
      if (live(r)) {
        found.push(plain("Cancel", `/api/workflows/runs/${r.id}/cancel`, openWorkflows));
        found.push(more.suspendedAt ? plain("Resume", `/api/workflows/runs/${r.id}/resume`, openWorkflows)
          : plain("Suspend", `/api/workflows/runs/${r.id}/suspend`, openWorkflows));
        found.push(plain("Terminate", `/api/workflows/runs/${r.id}/terminate`, openWorkflows));
        if (more.failures > 0) found.push(plain("Try again", `/api/workflows/runs/${r.id}/retry`, openWorkflows));
        const waiting = (more.steps || [])[r.step];
        const signals = !waiting ? []
          : r.state === "waiting_signal" ? [waiting.signal] : r.state === "waiting_parallel" ? waiting.signals || [] : [];
        for (const signal of signals) {
          found.push(button(`Send ${signal}`, async () => {
            const note = await ask("Send this signal", `The run is waiting for "${signal}". Add a note.`, "Send");
            if (note === null) return;
            await api(`/api/workflows/runs/${r.id}/signal`, { signal, key: `ui:${r.id}:${r.step}:${signal}`, note });
            await openWorkflows();
          }));
        }
        const newest = work.versions.find((v) => v.name === r.name && v.state === "active" && v.version > r.version);
        if (more.suspendedAt && newest && !more.compensates) {
          found.push(button(`Move to v${newest.version}`, async () => {
            await api(`/api/workflows/runs/${r.id}/move`, { version: newest.version });
            await openWorkflows();
          }));
        }
      } else {
        if (r.input) found.push(plain("Erase details", `/api/workflows/runs/${r.id}/erase`, openWorkflows));
        if (["failed", "cancelled"].includes(r.state) && !more.compensates && (more.steps || []).some((s) => s.compensate)
            && [null, undefined, "failed", "cancelled"].includes(more.undo)) {
          found.push(button("Undo", async () => {
            const given = window.prompt('Arguments of each undo action, by step number from 0 (newest action first), as JSON', "{}");
            if (given === null) return;
            const reason = await ask("Undo what this run did", "This starts a new run. Its actions need approval like any others.", "Start undo");
            if (reason === null) return;
            await api(`/api/workflows/runs/${r.id}/compensate`, { input: json(given), reason });
            await openWorkflows();
          }));
        }
      }
      return found;
    };
    show(
      h("h2", null, "Workflows"),
      h("p", null, platform?.state === "ACTIVE" ? "Workflows are available on this platform." : "Workflows are switched off on this platform."),
      table(["Name", "Version", "Steps"], definitions.map((d) => [d.name, d.version, JSON.stringify(d.steps)]), "None defined."),
      h("h3", null, "Define a new version"),
      h("p", { class: "tag" }, 'Steps as JSON, for example [{"kind":"approval","approvals":1,"expiresMinutes":1440},{"kind":"action","operation":"refund.request"},{"kind":"wait","minutes":60}]'),
      h("p", { class: "tag" }, 'Also: {"kind":"decision","decisionType":"…","timeoutMinutes":60}, {"kind":"signal","signal":"reply_received","timeoutMinutes":1440,"onTimeout":"fail"}, {"kind":"task","title":"…","timeoutMinutes":1440,"onTimeout":"fail"}. An action may name an operation that undoes it in "compensate".'),
      h("p", { class: "tag" }, 'Also: {"kind":"event","eventType":"knowledge.published","timeoutMinutes":1440,"onTimeout":"fail"}, {"kind":"parallel","tasks":["Check the order","Check the photos"],"signals":["parcel_returned"],"timeoutMinutes":1440,"onTimeout":"fail"}, {"kind":"branch","decisionType":"…","when":"rejected","to":4,"timeoutMinutes":60} and {"kind":"end"}. "to", and "onDeclined" on a task, jump forward to a step number counted from 0.'),
      field("Name", nameInput), field("Steps", steps), field("Draft, for someone else to release", draftBox),
      button("Save version", async () => {
        const parsed = json(steps.value);
        const reason = await ask("Save this workflow version", "Runs already started keep their version.", "Save");
        if (reason === null) return;
        await api("/api/workflows", { name: nameInput.value.trim(), steps: parsed, reason, draft: draftBox.checked });
        await openWorkflows();
      }),
      h("h3", null, "Start"),
      h("p", { class: "tag" }, 'Arguments of each action step by step number from 0, for example {"1":{"orderReference":"A1","amountMinor":500,"currency":"EUR","reasonCode":"damaged"}}'),
      field("Workflow", which), field("Arguments", input), field("Deadline (optional)", deadline),
      field("Id of what the run is about (needed for event steps)", subject),
      button("Start", async () => {
        const parsed = json(input.value || "{}");
        const reason = await ask("Start this workflow", "Its actions are asked for in your name, so others must approve them.", "Start");
        if (reason === null) return;
        await api("/api/workflows/runs", { name: which.value, input: parsed, reason, startKey,
          ...(deadline.value ? { deadlineAt: new Date(deadline.value).toISOString() } : {}),
          ...(subject.value.trim() ? { subjectId: subject.value.trim() } : {}) });
        await openWorkflows();
      }),
      h("h3", null, "Versions"),
      table(["Name", "Version", "State", ""], work.versions.map((v) => [v.name, v.version, v.state,
        [["draft", "active", "Release"], ["active", "retired", "Retire"]].filter(([from]) => from === v.state).map(([, to, label]) =>
          button(label, async () => {
            await api("/api/workflows/versions", { name: v.name, version: v.version, state: to });
            await openWorkflows();
          }))]), "None."),
      h("h3", null, "Tasks"),
      h("p", { class: "tag" }, "Completing a task is not an approval and permits nothing."),
      table(["Due", "Task", "State", "Run", ""], work.tasks.map((t) => [when(t.dueAt), t.title, t.state, short(t.runId), [
        t.state === "open" ? plain("Claim", `/api/workflows/tasks/${t.id}/claim`, openWorkflows)
          : plain("Release", `/api/workflows/tasks/${t.id}/release`, openWorkflows),
        change("Done", t.title, `/api/workflows/tasks/${t.id}/done`, {}, openWorkflows),
        change("Declined", t.title, `/api/workflows/tasks/${t.id}/declined`, {}, openWorkflows)]]), "None."),
      h("h3", null, "Runs"),
      table(["Started", "Workflow", "State", "Step", "Why", ""], runs.map((r) => {
        const more = extra.get(r.id) || {};
        const state = more.suspendedAt ? `${r.state} (suspended)` : more.quarantined ? `${r.state} (set aside)` : r.state;
        const why = [r.outcomeCode, more.faultCode && more.failures ? `failed to move: ${more.faultCode}` : "",
          more.undo ? `undo: ${more.undo}` : ""].filter(Boolean).join("; ");
        return [when(r.createdAt), `${r.name} v${r.version}`, `${state}  ${short(r.id)}`, r.step, why, buttons(r)];
      }), "None."),
    );
  }

  async function openRun(id) {
    const x = await api(`/api/workflows/runs/${id}`);
    show(
      h("h2", null, `Run ${short(id)}`),
      table(["When", "Step", "State", "Code"], x.history.map((e) => [when(e.at), e.step, e.state, e.code || ""]), "None."),
      table(["When", "Step", "Decision", "By", "Reason"], x.approvals.map((a) => [when(a.createdAt), a.step, a.decision, short(a.decidedBy), a.reason]), "No step approvals."),
      button("Back", openWorkflows),
    );
  }

  $("show-actions").addEventListener("click", run(openActions));
  $("show-workflows").addEventListener("click", run(openWorkflows));
})();
