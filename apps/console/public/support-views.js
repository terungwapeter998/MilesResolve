"use strict";
// The support workspace. Loaded after app.js and uses its helpers (h, show, api, run, ask, table, when, short).
// Everything from the server is written as text, never as markup. The server decides what may be done; a refusal is shown.
(() => {
  const button = (label, work) => h("button", { type: "button", onclick: run(work) }, label);
  const field = (label, input) => h("label", null, `${label} `, input);
  const select = (options, value) => h("select", null, options.map(([v, text]) => h("option", { value: v, selected: v === value }, text)));
  const plain = (values, value) => select(values.map((v) => [v, v.replaceAll("_", " ")]), value);
  const input = (attrs) => h("input", { autocomplete: "off", ...attrs });
  const box = (checked) => h("input", { type: "checkbox", checked });
  const due = (d) => (d ? when(d) : "no target");
  const VIEWS = ["open", "mine", "unassigned", "at_risk", "escalated", "waiting", "resolved", "reopened"];
  let setup = null;

  const loadSetup = async () => (setup = await api("/api/support/setup"));
  const named = (items, id) => items.find((x) => x.id === id)?.name ?? (id ? short(id) : "none");
  const options = (items) => [["", "none"], ...items.map((x) => [x.id, x.name])];

  async function openInbox(view = "open", page = 0) {
    await loadSetup();
    const [x, notes] = [await api(`/api/support/cases?view=${view}&page=${page}`), await api("/api/support/notifications")];
    const chooser = plain(VIEWS, view);
    chooser.addEventListener("change", run(() => openInbox(chooser.value)));
    const reference = input({ placeholder: "CS-000001", size: 12 });
    const subject = input({ maxlength: 200, size: 40 });
    show(
      h("h2", null, "Support cases"),
      field("View", chooser), field("Reference", reference),
      button("Find", async () => {
        const found = await api(`/api/support/cases?view=open&reference=${encodeURIComponent(reference.value.trim())}`);
        if (found.cases[0]) await openCase(found.cases[0].id); else say("No open case of that reference.", true);
      }),
      notes.length ? h("h3", null, "New for you") : null,
      notes.length ? table(["When", "Case", "What", ""], notes.map((n) => [when(n.at), n.reference, n.kind.replaceAll("_", " "),
        button("Open", async () => { await api(`/api/support/notifications/${n.id}`, {}); await openCase(n.caseId); })])) : null,
      table(["Case", "Priority", "State", "Subject", "Queue", "Owner", "Service level", "Resolve by", ""], x.cases.map((c) => [
        c.reference, `P${c.priority}`, c.state.replaceAll("_", " "), c.subject || "(no subject yet)", c.queue || "none",
        c.assignedTo ? who(c.assignedTo) : "unassigned", c.slaState.replaceAll("_", " "), due(c.resolutionDue),
        button("Open", () => openCase(c.id))]), "No cases here."),
      page > 0 ? button("Previous", () => openInbox(view, page - 1)) : null,
      x.more ? button("Next", () => openInbox(view, page + 1)) : null,
      h("h3", null, "New case"), field("Subject", subject),
      button("Create", async () => openCase((await api("/api/support/cases", { subject: subject.value })).id)),
      button("Figures", openFigures), button("Setup", openSetup),
    );
  }

  async function openCase(id) {
    if (!setup) await loadSetup();
    await window.workspace.loadMe(); // names, before anything is drawn
    const x = await api(`/api/support/cases/${id}`);
    const c = x.case;
    const post = async (path, body) => { await api(path, body); await openCase(id); };
    const update = (body) => post(`/api/support/cases/${id}`, { version: c.version, ...body });
    const why = (title, text, action) => ask(title, text, action);

    const subject = input({ value: c.subject ?? "", maxlength: 200, size: 50 });
    const category = select(options(setup.categories.filter((g) => g.active)), c.categoryId ?? "");
    const queue = select(options(setup.queues), c.queueId ?? "");
    const owner = select([["", "unassigned"], ...setup.members.filter((m) => m.queueId === c.queueId)
      .map((m) => [m.principalId, who(m.principalId)])], c.assignedTo ?? "");
    const urgency = plain(["1", "2", "3", "4"], String(c.urgency));
    const state = plain(["open", "in_progress", "waiting_customer", "waiting_internal", "waiting_external"], c.state);
    const flag = plain(["security", "safety", "payment_dispute", "fraud", "data_exposure", "legal", "account_compromise"], "security");

    const template = select([["", "no template"], ...setup.templates.map((t) => [t.id, `${t.name} (${t.language})`])], "");
    const reply = h("textarea", { rows: 5, cols: 70, maxlength: 4000 });
    template.addEventListener("change", () => { const t = setup.templates.find((y) => y.id === template.value); if (t) reply.value = t.body; });
    const requestKey = crypto.randomUUID(); // one press or five, one message
    const note = h("textarea", { rows: 3, cols: 70, maxlength: 4000 });
    const restricted = box(false);
    const knowledge = input({ size: 40, maxlength: 500 });
    const found = h("div");

    const summary = h("textarea", { rows: 3, cols: 70, maxlength: 2000 });
    const kind = plain(["information", "technical_fix", "account_fix", "order_addressed", "replacement", "refund", "service_restored",
      "complaint_investigated", "education", "referred", "provider_resolution", "other"], "information");
    const carried = select([["", "no external action"], ...x.actions.filter((a) => a.kind === "action")
      .map((a) => [a.operationId, `${a.operation} ${a.state}`])], "");
    const actionId = input({ size: 38 }), receiptId = input({ size: 38 }), otherId = input({ size: 38 });
    const linkKind = plain(["related", "duplicate_of", "child_of", "follow_up_of"], "related");

    // conversation, assistance and colleague requests; a failure there leaves the case itself usable
    const parts = await window.workspace.caseParts(x, reply)
      .catch((error) => h("p", { class: "verdict clash" }, `Conversation, assistance and requests are unavailable: ${error.message}`));
    show(
      h("h2", null, `${c.reference} ${c.subject ?? ""}`),
      h("p", { class: c.slaState === "breached" ? "verdict clash" : "tag" },
        `${c.state.replaceAll("_", " ")}, P${c.priority}${c.priorityOverride ? " (set by a manager)" : ""}; service level: ${c.slaState.replaceAll("_", " ")}; `
        + `first response ${c.firstRespondedAt ? `given ${when(c.firstRespondedAt)}` : `due ${due(c.firstResponseDue)}`}; `
        + `resolve ${c.slaState === "paused" ? `paused with ${c.remainingMinutes} minutes left` : `by ${due(c.resolutionDue)}`}`),
      c.riskFlags.length ? h("p", { class: "verdict clash" }, `Risk: ${c.riskFlags.join(", ")}`) : null,
      h("p", null, c.customerId ? `Customer ${short(c.customerId)}` : "Customer not identified. Do not disclose account details."),
      c.customerId ? button("Customer context", async () => {
        const data = await api(`/api/customers/${c.customerId}/context`);
        show(h("h2", null, "Customer context"), h("pre", { class: "document" }, JSON.stringify(data, null, 2)), button("Back to case", () => openCase(id)));
      }) : null,

      h("h3", null, "Triage"),
      field("Subject", subject), button("Save", () => update({ subject: subject.value })),
      field("Category", category), button("Classify", () => post(`/api/support/cases/${id}/classify`, { version: c.version, categoryId: category.value })),
      field("Queue", queue), button("Move", () => update({ queueId: queue.value || null })),
      field("Owner", owner), button("Assign", () => update({ assignedTo: owner.value || null })),
      field("Urgency", urgency), button("Set", () => update({ urgency: Number(urgency.value) })),
      field("State", state), button("Change", () => update({ state: state.value })),
      field("Risk", flag), button("Raise flag", () => update({ riskFlags: [...new Set([...c.riskFlags, flag.value])] })),

      h("h3", null, "Messages"),
      table(["Received", "Message", ""], x.messages.map((m) => [when(m.receivedAt), m.how, [
        button("Read", async () => {
          const y = await api(`/api/messages/${m.receiptId}`);
          show(h("h2", null, "Message"), h("pre", { class: "document" }, y.text ?? "(no longer held)"), button("Back to case", () => openCase(id)));
        }),
        button("Draft with AI", async () => { await api("/api/ai/tasks", { task: "cited_reply", receiptId: m.receiptId }); say("Asked. The draft appears under AI for review."); }),
        button("What it seems to be", async () => {
          const y = await api(`/api/receipts/${m.receiptId}/interpretations`);
          show(h("h2", null, "Suggestion, not a finding"), h("pre", { class: "document" }, JSON.stringify(y, null, 2)), button("Back to case", () => openCase(id)));
        })]]), "No messages."),
      table(["Asked", "What", "State", "Confirmed", "Text"], x.actions.map((a) => [when(a.createdAt),
        a.kind === "message" ? "message to customer" : a.kind === "ai_reply" ? "approved AI reply" : a.operation,
        a.state.replaceAll("_", " "), a.evidence || "no", a.message || ""]), "Nothing sent."),
      h("h3", null, "Reply"),
      h("p", { class: "tag" }, "Visible to the customer. It is sent only after approval, under Actions."),
      field("Template", template), reply,
      button("Ask to send", () => post(`/api/support/cases/${id}/reply`, { message: reply.value, requestKey })),

      h("h3", null, "Internal notes"),
      h("p", { class: "tag" }, "Never sent to the customer."),
      table(["When", "By", "Note"], x.notes.map((n) => [when(n.at), who(n.author), `${n.restricted ? "[restricted] " : ""}${n.body ?? "(erased)"}`]), "None."),
      note, field("Restricted", restricted), button("Add note", () => post(`/api/support/cases/${id}/notes`, { body: note.value, restricted: restricted.checked })),

      parts,

      h("h3", null, "Knowledge"),
      field("Search", knowledge), button("Search", async () => {
        const y = await api("/api/knowledge/search", { query: knowledge.value, purpose: "support" });
        found.replaceChildren(h("pre", { class: "document" }, JSON.stringify(y, null, 2)));
      }), found,

      h("h3", null, "Escalations"),
      table(["Raised", "Why", "State", ""], x.escalations.map((e) => [when(e.raisedAt), e.trigger.replaceAll("_", " "), e.state, [
        e.state === "triggered" ? button("Acknowledge", () => post(`/api/support/escalations/${e.id}`, { state: "acknowledged" })) : null,
        e.state === "acknowledged" ? button("Resolve", async () => {
          const text = await why("Resolve escalation", "Say what was done.", "Resolve");
          if (text !== null) await post(`/api/support/escalations/${e.id}`, { state: "resolved", note: text });
        }) : null]]), "None."),
      button("Escalate to a specialist", async () => {
        const text = await why("Escalate", "Say why a specialist is needed.", "Escalate");
        if (text !== null) await post(`/api/support/cases/${id}/escalations`, { trigger: "specialist", note: text });
      }),

      h("h3", null, "Resolution"),
      table(["Kind", "Summary", "State", "Still needed to close", ""], x.resolutions.map((r) => [r.category.replaceAll("_", " "), r.summary, r.state,
        r.unmet.join(", ").replaceAll("_", " "), r.state === "proposed" ? [
          button("Accept", () => post(`/api/support/resolutions/${r.id}/decide`, { version: c.version, accept: true })),
          button("Reject", () => post(`/api/support/resolutions/${r.id}/decide`, { version: c.version, accept: false }))]
          : r.state === "accepted" ? [
            button("Customer informed by latest sent message", () => {
              const sent = [...x.actions].reverse().find((a) => a.kind === "message" && a.state === "succeeded");
              if (!sent) throw new Error("No message has been sent on this case.");
              return post(`/api/support/resolutions/${r.id}/evidence`, { informedOperationId: sent.operationId });
            }),
            button("Confirmed by latest reply", () => {
              const last = x.messages.at(-1);
              if (!last) throw new Error("There is no message from the customer.");
              return post(`/api/support/resolutions/${r.id}/evidence`, { confirmationReceiptId: last.receiptId });
            })] : null]), "None."),
      field("Kind", kind), field("External action", carried), summary,
      button("Propose resolution", () => post(`/api/support/cases/${id}/resolutions`,
        { version: c.version, category: kind.value, summary: summary.value, operationId: carried.value || null })),
      c.state === "resolved" ? button("Close case", () => update({ state: "closed" })) : null,
      c.state === "resolved" || c.state === "closed" ? button("Reopen", () => update({ state: "open" })) : null,
      !["resolved", "closed", "cancelled"].includes(c.state) ? button("Cancel as invalid", () => update({ state: "cancelled", outcome: "invalid" })) : null,

      h("h3", null, "Related"),
      table(["Kind", "Case", "Reason", ""], x.links.map((l) => [`${l.outgoing ? "" : "is target of "}${l.kind.replaceAll("_", " ")}`, l.other, l.reason,
        [button("Open", () => openCase(l.otherId)), button("Remove", () => post(`/api/support/links/${l.id}/remove`, {}))]]), "None."),
      field("Other case ID", otherId), field("Kind", linkKind),
      button("Link", async () => {
        const text = await why("Link cases", "Say how they are related.", "Link");
        if (text !== null) await post(`/api/support/cases/${id}/links`, { otherId: otherId.value.trim(), kind: linkKind.value, reason: text });
      }),
      button("Merge into it", async () => {
        const text = await why("Merge", "This case is cancelled and points at the other. Nothing is erased.", "Merge");
        if (text !== null) await post(`/api/support/cases/${id}/merge`, { version: c.version, intoId: otherId.value.trim(), reason: text });
      }),
      button("Split off a second problem", async () => {
        const text = await why("Split", "Describe the second problem. It becomes its own case.", "Split");
        if (text !== null) await openCase((await api(`/api/support/cases/${id}/split`, { subject: text.slice(0, 200), reason: text.slice(0, 500) })).id);
      }),
      field("Action ID", actionId), button("Attach action", () => post(`/api/support/cases/${id}/actions`, { operationId: actionId.value.trim() })),
      field("Message ID", receiptId), button("Attach message", () => post(`/api/support/cases/${id}/messages`, { receiptId: receiptId.value.trim() })),

      h("h3", null, "History"),
      table(["When", "What", "Detail", "By"], x.history.map((e) => [when(e.at), e.kind.replaceAll("_", " "), JSON.stringify(e.detail),
        e.actor ? who(e.actor) : "system"]), "None."),
      h("p", { class: "tag" }, `Case ID ${c.id}. Under Evidence, choose "correlation" and this ID for the signed record.`),
      button("Back to cases", () => openInbox()),
    );
  }

  async function openFigures() {
    const x = await api("/api/support/metrics?days=30");
    const problems = await api("/api/support/quality").catch(() => null);
    const shown = (v) => (v === null ? "not measured" : String(v));
    show(
      h("h2", null, "Figures, cases opened in the last 30 days"),
      table(["Figure", "Value"], Object.entries(x.totals).map(([k, v]) => [k.replace(/([A-Z])/g, " $1").toLowerCase(), shown(v)])),
      h("p", { class: "tag" }, "Times are elapsed time, not business time. Resolution means accepted, not proposed."),
      h("h3", null, "Open cases by owner"),
      table(["Owner", "Open"], x.workload.map((w) => [who(w.principalId), String(w.open)]), "None."),
      problems ? h("h3", null, "To check") : null,
      problems ? table(["Problem", "Where", ""], problems.map((p) => [p.problem.replaceAll("_", " "), p.reference,
        p.problem === "intake_failed" ? button("Retry", async () => { await api(`/api/support/intake/${p.reference}/retry`, {}); await openFigures(); }) : null]),
        "Nothing found.") : null,
      button("Back to cases", () => openInbox()),
    );
  }

  async function openSetup() {
    await loadSetup();
    const save = async (path, body) => { await api(`/api/support/setup/${path}`, body); await openSetup(); };
    const s = setup.settings ?? { autoIntake: false, reopenDays: 14, defaultQueueId: null };
    const auto = box(s.autoIntake), reopen = input({ type: "number", value: s.reopenDays, min: 0, max: 365 });
    const fallback = select(options(setup.queues), s.defaultQueueId ?? "");
    const q = { name: input({ maxlength: 80 }), assignment: plain(["manual", "least_loaded"], "manual"), capacity: input({ type: "number", value: 20 }),
      restricted: box(false), skill: input({ maxlength: 40 }), calendar: select(options(setup.calendars), ""), escalation: select(options(setup.queues), "") };
    const m = { queue: select(options(setup.queues), ""), person: input({ size: 38 }), skills: input({ placeholder: "billing, lang:fr" }) };
    const g = { code: input({ maxlength: 60 }), name: input({ maxlength: 80 }), queue: select(options(setup.queues), ""), impact: plain(["1", "2", "3", "4"], "2"),
      verified: box(false), approval: box(false), informed: box(true), confirmation: box(false) };
    const t = { priority: plain(["1", "2", "3", "4"], "3"), first: input({ type: "number" }), resolution: input({ type: "number" }),
      customer: box(true), external: box(false) };
    const k = { name: input({ maxlength: 80 }), zone: input({ value: "Europe/London" }), open: input({ type: "time", value: "09:00" }),
      close: input({ type: "time", value: "17:00" }), holidays: input({ placeholder: "2026-12-25, 2027-01-01", size: 40 }) };
    const p = { name: input({ maxlength: 80 }), language: input({ value: "en", size: 3 }), body: h("textarea", { rows: 3, cols: 70 }) };
    const split = (v) => v.split(",").map((y) => y.trim()).filter(Boolean);

    show(
      h("h2", null, "Support setup"),
      h("h3", null, "Intake"),
      field("Turn new messages into cases", auto), field("Reopen on reply within days", reopen), field("Default queue", fallback),
      button("Save", () => save("settings", { autoIntake: auto.checked, reopenDays: Number(reopen.value), defaultQueueId: fallback.value || null })),
      h("h3", null, "Queues"),
      table(["Name", "Assignment", "Capacity", "Restricted", "Calendar", "Escalates to", "Members"], setup.queues.map((y) => [y.name,
        y.assignment.replaceAll("_", " "), String(y.capacity), y.restricted ? "yes" : "no", named(setup.calendars, y.calendarId),
        named(setup.queues, y.escalationQueueId), setup.members.filter((z) => z.queueId === y.id).map((z) => who(z.principalId)).join(", ")]), "None."),
      field("Name", q.name), field("Assignment", q.assignment), field("Capacity", q.capacity), field("Restricted", q.restricted),
      field("Required skill", q.skill), field("Calendar", q.calendar), field("Escalates to", q.escalation),
      button("Add queue", () => save("queues", { name: q.name.value, assignment: q.assignment.value, capacity: Number(q.capacity.value),
        restricted: q.restricted.checked, requiredSkill: q.skill.value || null, calendarId: q.calendar.value || null,
        escalationQueueId: q.escalation.value || null })),
      field("Queue", m.queue), field("Member ID", m.person), field("Skills", m.skills),
      button("Save member", () => save("members", { queueId: m.queue.value, principalId: m.person.value.trim(), skills: split(m.skills.value) })),
      button("Remove member", () => save("members", { queueId: m.queue.value, principalId: m.person.value.trim(), remove: true })),
      h("h3", null, "Categories"),
      table(["Code", "Name", "Queue", "Impact", "Before it is finished"], setup.categories.map((y) => [y.code, y.name, named(setup.queues, y.queueId),
        String(y.impact), [y.needsVerifiedAction && "confirmed action", y.needsApproval && "approval", y.needsCustomerInformed && "customer told",
          y.needsCustomerConfirmation && "customer confirms"].filter(Boolean).join(", ")]), "None."),
      field("Code", g.code), field("Name", g.name), field("Queue", g.queue), field("Impact", g.impact), field("Needs confirmed action", g.verified),
      field("Needs approval", g.approval), field("Customer must be told", g.informed), field("Customer must confirm", g.confirmation),
      button("Save category", () => save("categories", { code: g.code.value, name: g.name.value, queueId: g.queue.value || null,
        impact: Number(g.impact.value), needsVerifiedAction: g.verified.checked, needsApproval: g.approval.checked,
        needsCustomerInformed: g.informed.checked, needsCustomerConfirmation: g.confirmation.checked })),
      h("h3", null, "Service levels (business minutes)"),
      table(["Priority", "First response", "Resolution", "Pauses"], setup.sla.map((y) => [`P${y.priority}`, String(y.firstResponseMinutes),
        String(y.resolutionMinutes), [y.pauseOnCustomer && "waiting for customer", y.pauseOnExternal && "waiting for provider"].filter(Boolean).join(", ")]),
        "None set: cases have no target."),
      field("Priority", t.priority), field("First response", t.first), field("Resolution", t.resolution),
      field("Pause on customer", t.customer), field("Pause on provider", t.external),
      button("Save level", () => save("sla", { priority: Number(t.priority.value), firstResponseMinutes: Number(t.first.value),
        resolutionMinutes: Number(t.resolution.value), pauseOnCustomer: t.customer.checked, pauseOnExternal: t.external.checked })),
      h("h3", null, "Calendars"),
      table(["Name", "Time zone", "Hours", "Holidays"], setup.calendars.map((y) => [y.name, y.timezone, JSON.stringify(y.hours), y.holidays.join(", ")]),
        "None: targets run round the clock."),
      field("Name", k.name), field("Time zone", k.zone), field("Weekdays from", k.open), field("to", k.close), field("Holidays", k.holidays),
      button("Add calendar", () => save("calendars", { name: k.name.value, timezone: k.zone.value, holidays: split(k.holidays.value),
        hours: Object.fromEntries(["1", "2", "3", "4", "5"].map((d) => [d, [[k.open.value, k.close.value]]])) })),
      h("h3", null, "Reply templates"),
      table(["Name", "Language", "Text"], setup.templates.map((y) => [y.name, y.language, y.body]), "None."),
      field("Name", p.name), field("Language", p.language), p.body,
      button("Add template", () => save("templates", { name: p.name.value, language: p.language.value, body: p.body.value })),
      button("Back to cases", () => openInbox()),
    );
  }

  window.supportWorkspace = { openCase, openInbox };
  $("show-support").addEventListener("click", run(() => openInbox()));
})();
