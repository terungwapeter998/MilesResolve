"use strict";
// The people's workspace: home, the extra parts of a case, supervision, the command centre and reviews.
// Loaded after app.js and support-views.js. Server text is written as text, never markup; the server decides what may be done.
(() => {
  const button = (label, work) => h("button", { type: "button", onclick: run(work) }, label);
  const field = (label, input) => h("label", null, `${label} `, input);
  const select = (options, value) => h("select", null, options.map(([v, text]) => h("option", { value: v, selected: v === value }, text)));
  const plain = (values, value) => select(values.map((v) => [v, v.replaceAll("_", " ")]), value);
  const input = (attrs) => h("input", { autocomplete: "off", ...attrs });
  const box = (checked) => h("input", { type: "checkbox", checked });
  const words = (v) => v.replaceAll("_", " ");
  const openCase = (id) => window.supportWorkspace.openCase(id);
  let me = null;

  async function loadMe() {
    me = await api("/api/workspace/me");
    names.clear();
    for (const p of me.people) names.set(p.principalId, p.name);
    $("show-team").hidden = !me.manage;
    $("show-command").hidden = !me.manage;
    return me;
  }
  const colleagues = () => select([["", "choose a colleague"], ...me.people.filter((p) => p.principalId !== me.principalId)
    .map((p) => [p.principalId, `${p.name} (${short(p.principalId)})`])], "");

  // ---- staying current: the browser asks whether anything changed and says so; it never overwrites what is being typed ---
  let lastInput = Date.now();
  for (const type of ["pointerdown", "keydown"]) addEventListener(type, () => { lastInput = Date.now(); }, { passive: true });
  function watch(caseId, reload) {
    const line = h("p", { class: "tag", role: "status" }, "Checking for changes.");
    let baseline = null, failures = 0;
    const tick = async () => {
      if (!line.isConnected) return; // another screen is showing
      // somebody must be there: asking for ever would keep an unattended sign-in alive
      if (Date.now() - lastInput > 10 * 60000) {
        line.replaceChildren("Paused while you are away. ", button("Reload", reload));
        return;
      }
      if (document.visibilityState === "visible") {
        try {
          const now = await api(`/api/workspace/changes${caseId ? `?case=${caseId}` : ""}`);
          const mark = caseId ? now.case : now.mine;
          failures = 0;
          if (baseline === null) baseline = mark;
          const swept = now.sweptAt ? `service levels checked ${when(now.sweptAt)}` : "service levels not yet checked";
          if (mark !== baseline) line.replaceChildren(h("strong", null, "This has changed. "), button("Reload", reload));
          else line.textContent = `Up to date at ${when(now.at)}; ${swept}.`;
        } catch {
          failures += 1;
          line.textContent = "Not connected. What is shown may be out of date.";
        }
      }
      setTimeout(tick, (me?.preference.refreshSeconds ?? 30) * 1000 * Math.min(4, failures + 1));
    };
    setTimeout(tick, 0);
    return line;
  }

  // ---- home -----------------------------------------------------------------------------------------------------------------
  async function openHome() {
    await loadMe();
    const x = await api("/api/workspace/home");
    const cases = (rows, empty) => table(["Case", "Priority", "State", "Subject", "Resolve by", ""], rows.map((c) => [c.reference,
      `P${c.priority}`, words(c.state), c.subject || "(no subject)", c.resolutionDue ? when(c.resolutionDue) : "no target",
      button("Open", () => openCase(c.id))]), empty);
    const name = input({ maxlength: 60, value: names.get(me.principalId) ?? "" });
    const pref = me.preference;
    const mutes = ["assigned", "customer_reply", "reopened", "mention", "request_answered"].map((k) => [k, box(pref.muted.includes(k))]);
    const refresh = input({ type: "number", min: 15, max: 600, value: pref.refreshSeconds });

    show(
      h("h2", null, "Home"),
      watch(null, openHome),
      h("p", null, `${x.counts.assigned} open case(s) of yours: ${x.counts.atRisk} at risk, ${x.counts.waitingCustomer} waiting for the customer, `
        + `${x.counts.waitingOther} waiting elsewhere.`),
      x.availability.queues ? h("p", null, x.availability.available ? "You are taking new work. " : "You are not taking new work. ",
        button(x.availability.available ? "Stop taking new work" : "Take new work", async () => {
          await api("/api/workspace/availability", { available: !x.availability.available });
          await openHome();
        })) : null,
      h("div", { class: "actions" }, button("All cases", () => window.supportWorkspace.openInbox("open")),
        button("Unassigned", () => window.supportWorkspace.openInbox("unassigned")),
        ...pref.savedViews.map((v) => button(v.name, () => window.supportWorkspace.openInbox(v.view))),
        button("Reviews", openReviews)),
      h("h3", null, "Needs attention"), cases(x.urgent, "Nothing of yours needs attention now."),
      h("h3", null, "Escalated"), cases(x.escalated, "None."),
      h("h3", null, "Asked of you"),
      table(["Case", "What", "From", "Detail", "Due", ""], x.requests.map((r) => [r.reference, words(r.kind), who(r.from), r.detail,
        r.dueAt ? when(r.dueAt) : "", [button("Open", () => openCase(r.caseId)), ...answers(r, openHome)]]), "Nothing."),
      x.approvals.length ? h("h3", null, "Awaiting an approval you may give") : null,
      x.approvals.length ? table(["Case", "Action", "Asked", ""], x.approvals.map((a) => [a.reference, a.operation, when(a.createdAt),
        [button("Open case", () => openCase(a.caseId)), button("Go to Actions", () => $("show-actions").click())]])) : null,
      x.reviews.length ? h("h3", null, "Reviews of your work") : null,
      x.reviews.length ? table(["Case", "Accuracy", "Process", "Tone", "Coaching", "By", ""], x.reviews.map((v) => [v.reference,
        words(v.accuracy), words(v.process), words(v.tone), v.coaching, who(v.reviewer), button("Acknowledge", async () => {
          const response = await ask("Acknowledge review", "You may answer it. Your answer is kept with the review.", "Acknowledge");
          if (response === null) return;
          await api(`/api/workspace/reviews/${v.id}`, { state: "acknowledged", response });
          await openHome();
        })])) : null,
      h("h3", null, "Notifications"),
      table(["When", "Case", "What", ""], x.notifications.map((n) => [when(n.at), n.reference, `${words(n.kind)}${n.readAt ? "" : " (new)"}`, [
        button("Open", async () => { await api(`/api/support/notifications/${n.id}`, {}); await openCase(n.caseId); }),
        button("Dismiss", async () => { await api(`/api/workspace/notifications/${n.id}/dismiss`, {}); await openHome(); })]]), "None."),
      h("h3", null, "Your settings"),
      field("Name colleagues see", name), button("Save name", async () => { await api("/api/workspace/name", { name: name.value }); await openHome(); }),
      h("p", null, "Hide these notifications (escalations and breaches always show):"),
      ...mutes.map(([k, b]) => h("label", { class: "choice" }, b, ` ${words(k)}`)),
      field("Check for changes every (seconds)", refresh),
      button("Save preferences", async () => {
        await api("/api/workspace/preference", { muted: mutes.filter(([, b]) => b.checked).map(([k]) => k),
          refreshSeconds: Number(refresh.value), savedViews: pref.savedViews });
        await openHome();
      }),
    );
  }

  function answers(r, done) {
    const answer = async (state, title) => {
      const text = title ? await ask(title, "Say why. It is kept with the request.", title) : null;
      if (title && text === null) return;
      await api(`/api/workspace/requests/${r.id}`, { state, answer: text });
      await done();
    };
    if (r.state === "open") return [button(r.kind === "handover" ? "Accept and take the case" : "Accept", () => answer("accepted")),
      button("Decline", () => answer("declined", "Decline"))];
    return r.state === "accepted" ? [button("Mark done", () => answer("done", "Mark done"))] : [];
  }

  // ---- what a case page gains -------------------------------------------------------------------------------------------------
  async function caseParts(x, replyBox) {
    if (!me) await loadMe();
    const id = x.case.id;
    const extra = await api(`/api/workspace/cases/${id}`);
    const reload = () => openCase(id);

    // drafts: kept on the server, the writer's alone
    if (extra.draft && !replyBox.value) replyBox.value = extra.draft.body;
    const saved = h("span", { class: "tag" }, extra.draft ? `Draft saved ${when(extra.draft.updatedAt)}` : "");
    let pending = null;
    replyBox.addEventListener("input", () => {
      clearTimeout(pending);
      saved.textContent = "Not yet saved";
      pending = setTimeout(async () => {
        try {
          await api(`/api/workspace/cases/${id}/draft`, { body: replyBox.value });
          saved.textContent = "Draft saved";
        } catch { saved.textContent = "Draft not saved"; }
      }, 1500);
    });

    const timeline = h("div");
    const showConversation = async () => {
      const y = await api(`/api/workspace/cases/${id}/conversation`);
      timeline.replaceChildren(h("p", { class: "tag" }, `Language on the case: ${y.language ?? "not set"}. `
        + (y.earlier ? `${y.earlier} earlier message(s) are listed under Messages.` : "")),
        ...y.entries.map((e) => h("article", { class: e.direction === "from_customer" ? "said customer" : "said ours" },
          h("p", { class: "tag" }, e.direction === "from_customer"
            ? `Customer, ${e.channel ?? "channel unknown"}, ${when(e.at)}. Their words, as received.`
            : `To customer, ${when(e.at)}: ${words(e.state)}${e.evidence ? `, ${words(e.evidence)}` : ""}. Delivery and reading are not confirmed.`),
          h("p", null, e.text ?? "(text not shown)"))));
    };

    const rate = (subjectKind, subjectId) => ["useful", "not_useful", "wrong", "unsafe"].map((verdict) => button(words(verdict), async () => {
      const reason = verdict === "useful" ? null : await ask("Feedback", "What was wrong with it?", "Send");
      if (verdict !== "useful" && reason === null) return;
      await api(`/api/workspace/cases/${id}/feedback`, { subjectKind, subjectId, verdict, reason });
      say("Recorded.");
    }));

    const a = extra.assist;
    const assistance = !a.enabled ? [h("h3", null, "Assistance"), h("p", { class: "empty" }, "Not available to you, or turned off.")] : [
      h("h3", null, "Assistance"),
      h("p", { class: "tag" }, "Nothing here has been done. You decide, and the usual approvals still apply."),
      h("h4", null, "From the case's records"),
      table(["Suggestion", "Because"], a.suggestions.map((s) => [s.text, s.because]), "Nothing stands out."),
      h("div", { class: "actions" }, ...rate("from_records", null)),
      h("h4", null, "Related cases to look at"),
      table(["Case", "Why", "State", "Subject", ""], a.related.map((r) => [r.reference, r.why, words(r.state), r.subject ?? "",
        button("Open", () => openCase(r.id))]), "None found."),
      h("h4", null, "Written by a model: check before use"),
      a.latestReceiptId ? h("div", { class: "actions" },
        ...[["interpret", "Ask: what is this about"], ["cited_reply", "Ask: draft from knowledge"], ["triage", "Ask: triage"]]
          .map(([task, label]) => button(label, async () => {
            await api("/api/ai/tasks", { task, receiptId: a.latestReceiptId });
            say("Asked. Reload in a moment.");
          })),
        button("Show what it understood", async () => {
          const y = await api(`/api/receipts/${a.latestReceiptId}/interpretations`);
          const current = y.find((i) => i.current);
          timeline.replaceChildren(current ? h("div", null, h("p", { class: "tag" }, `Model reading, ${current.status.replaceAll("_", " ")}.`),
            h("pre", { class: "document" }, JSON.stringify(current.correction?.result ?? current.result, null, 2)),
            h("div", { class: "actions" }, ...rate("interpretation", current.id))) : h("p", { class: "empty" }, "Nothing yet."));
        })) : h("p", { class: "empty" }, "There is no customer message to ask about."),
      ...a.proposals.map((p) => h("article", { class: "said model" },
        h("p", { class: "tag" }, `${words(p.kind)} by a model, ${when(p.createdAt)}, ${p.state === "pending" ? "awaiting human review" : p.state}`
          + (p.risk === "high" ? `. High risk: ${p.riskReasons.join(", ")}` : "")),
        h("pre", { class: "document" }, JSON.stringify(p.payload, null, 2)),
        h("div", { class: "actions" },
          typeof (p.payload.reply ?? p.payload.body) === "string"
            ? button("Copy into reply for editing", () => { replyBox.value = p.payload.reply ?? p.payload.body; replyBox.dispatchEvent(new Event("input")); replyBox.focus(); })
            : null,
          p.state === "pending" ? button("Accept or reject (AI screen)", () => $("show-ai").click()) : null,
          ...rate("proposal", p.id)))),
    ];

    const note = h("textarea", { rows: 3, cols: 70, maxlength: 4000 });
    const restricted = box(false);
    const named = me.people.filter((p) => p.principalId !== me.principalId).map((p) => [p.principalId, p.name, box(false)]);
    const kind = plain(["assistance", "handover", "follow_up"], "assistance");
    const colleague = colleagues();
    const detail = h("textarea", { rows: 4, cols: 70, maxlength: 2000 });
    const dueAt = input({ type: "datetime-local" });

    return h("div", null,
      watch(id, reload),
      saved,
      h("h3", null, "Conversation"), button("Show conversation", showConversation), timeline,
      ...assistance,
      h("h3", null, "Work with colleagues"),
      table(["Asked", "What", "From", "To", "Detail", "State", ""], extra.requests.map((r) => [when(r.createdAt), words(r.kind), who(r.createdBy),
        who(r.assignee), `${r.detail}${r.answer ? ` | ${r.answer}` : ""}`, r.state,
        r.assignee === me.principalId ? answers(r, reload)
          : r.createdBy === me.principalId && r.state === "open" ? button("Withdraw", async () => {
            await api(`/api/workspace/requests/${r.id}`, { state: "withdrawn" });
            await reload();
          }) : null]), "No requests."),
      field("Kind", kind), field("Colleague", colleague), field("Due", dueAt),
      field("Why, where things stand, what is outstanding", detail),
      button("Fill in from records", async () => { detail.value = (await api(`/api/workspace/cases/${id}/summary`)).text; }),
      button("Send request", async () => {
        await api(`/api/workspace/cases/${id}/requests`, { kind: kind.value, assignee: colleague.value, detail: detail.value,
          dueAt: dueAt.value ? new Date(dueAt.value).toISOString() : null });
        await reload();
      }),
      h("p", { class: "tag" }, "Note naming colleagues: internal, never sent to the customer."),
      note, field("Restricted", restricted),
      ...named.map(([, name, b]) => h("label", { class: "choice" }, b, ` ${name}`)),
      button("Add note and notify", async () => {
        await api(`/api/workspace/cases/${id}/notes`, { body: note.value, restricted: restricted.checked,
          mentions: named.filter(([, , b]) => b.checked).map(([p]) => p) });
        await reload();
      }),
      me.review ? reviewForm(x) : null,
    );
  }

  function reviewForm(x) {
    const did = [...new Set(x.history.map((e) => e.actor).filter((a) => a && a !== me.principalId))];
    if (!did.length) return null;
    const person = select(did.map((p) => [p, who(p)]), did[0]);
    const rating = () => plain(["met", "partly", "not_met", "not_applicable"], "met");
    const accuracy = rating(), process = rating(), tone = rating();
    const coaching = h("textarea", { rows: 3, cols: 70, maxlength: 4000 });
    return h("div", null, h("h3", null, "Quality review"),
      h("p", { class: "tag" }, "Saved as a draft only you see until you share it from Reviews."),
      field("Person", person), field("Accuracy", accuracy), field("Process", process), field("Tone", tone), field("Coaching", coaching),
      button("Save draft review", async () => {
        await api("/api/workspace/reviews", { caseId: x.case.id, reviewed: person.value, accuracy: accuracy.value, process: process.value,
          tone: tone.value, coaching: coaching.value });
        say("Saved.");
      }));
  }

  async function openReviews() {
    if (!me) await loadMe();
    const x = await api("/api/workspace/reviews");
    show(h("h2", null, "Quality reviews"), h("p", { class: "tag" }, "Ones you wrote, and ones about you that were shared."),
      table(["Case", "About", "By", "Accuracy", "Process", "Tone", "Coaching", "State", ""], x.map((v) => [v.reference, who(v.reviewed),
        who(v.reviewer), words(v.accuracy), words(v.process), words(v.tone), `${v.coaching}${v.response ? ` | ${v.response}` : ""}`, v.state,
        [button("Open case", () => openCase(v.caseId)), v.state === "draft" && v.reviewer === me.principalId ? button("Share", async () => {
          await api(`/api/workspace/reviews/${v.id}`, { state: "shared" });
          await openReviews();
        }) : null]]), "No reviews."),
      button("Home", openHome));
  }

  // ---- supervision ------------------------------------------------------------------------------------------------------------
  async function openTeam() {
    await loadMe();
    const x = await api("/api/workspace/team");
    const chosen = h("div");

    const preview = async (person) => {
      const cases = await api(`/api/workspace/team/${person}/cases`);
      const picks = cases.map((c) => [c, box(false)]);
      const to = select([["", "nobody (release)"], ...x.people.filter((p) => p.principalId !== person).map((p) => [p.principalId, who(p.principalId)])], "");
      chosen.replaceChildren(h("h3", null, `Reassign from ${who(person)}`),
        table(["", "Case", "Priority", "State", "Subject"], picks.map(([c, b]) => [
          h("label", null, b, h("span", { class: "hidden-label" }, `Select ${c.reference}`)), c.reference, `P${c.priority}`, words(c.state), c.subject ?? ""]),
          "They have no open cases."),
        field("To", to),
        button("Reassign selected", async () => {
          const selected = picks.filter(([, b]) => b.checked).map(([c]) => ({ id: c.id, version: c.version, reference: c.reference }));
          if (!selected.length) throw new Error("Choose at least one case.");
          const reason = await ask("Reassign", `${selected.length} case(s) to ${to.value ? who(to.value) : "nobody"}. The reason goes on each case.`, "Reassign");
          if (reason === null) return;
          const { results } = await api("/api/workspace/team/reassign", { to: to.value || null, reason, cases: selected });
          chosen.replaceChildren(h("h3", null, "Result"), table(["Case", "Outcome"], results.map((r) => [
            selected.find((s) => s.id === r.id).reference, r.done ? "reassigned" : `not reassigned: ${r.why}`])));
        }));
      chosen.querySelector("input")?.focus();
    };

    show(
      h("h2", null, "Team"),
      h("p", { class: "tag" }, "Members of queues. Availability is what each person has said, not whether they are signed in."),
      table(["Person", "Taking work", "Queues", "Open", "P1 and P2", "At risk", "Waiting", ""], x.people.map((p) => [who(p.principalId),
        p.available ? "yes" : "no", String(p.queues), String(p.open), String(p.urgent), String(p.atRisk), String(p.waiting),
        button("Reassign", () => preview(p.principalId))]), "No queue members."),
      chosen,
      h("h3", null, "Queues"),
      table(["Queue", "Open", "Unassigned", "P1", "P2", "Past target", "Oldest (hours)", "Members taking work"], x.queues.map((q) => [q.name,
        String(q.open), String(q.unassigned), String(q.p1), String(q.p2), String(q.breached), q.oldestHours === null ? "none open" : String(q.oldestHours),
        String(q.availableMembers)]), "No queues."),
      h("h3", null, "Live escalations"),
      table(["Case", "Priority", "Why", "State", "Owner", "Raised", "Resolve by", ""], x.escalations.map((e) => [e.reference, `P${e.priority}`,
        words(e.trigger), e.state, who(e.assignedTo) || "unassigned", when(e.raisedAt), e.resolutionDue ? when(e.resolutionDue) : "no target",
        button("Open", () => openCase(e.caseId))]), "None."),
      h("h3", null, "Cases with no recent customer activity"),
      table(["Case", "Owner", "Last activity", ""], x.stale.map((c) => [c.reference, who(c.assignedTo) || "unassigned", when(c.lastActivityAt),
        button("Open", () => openCase(c.id))]), "None."),
      button("Refresh", openTeam),
    );
  }

  // ---- command centre ---------------------------------------------------------------------------------------------------------
  async function openCommand(days = 7) {
    await loadMe();
    const x = await api(`/api/workspace/command?days=${days}`);
    const s = await api("/api/workspace/settings");
    const range = select([["1", "1 day"], ["7", "7 days"], ["30", "30 days"], ["90", "90 days"]], String(days));
    range.addEventListener("change", run(() => openCommand(Number(range.value))));
    const value = (f) => (f.value === null ? "not measured" : `${f.value}${f.unit === "percent" ? "%" : f.unit === "minutes" ? " min" : ""}`);
    const assistOn = box(s.assistEnabled), stale = input({ type: "number", value: s.staleHours }),
      unassigned = input({ type: "number", value: s.unassignedAlert }), approval = input({ type: "number", value: s.approvalAgeHours });
    const rows = (window_) => table(["Figure", "Value", "Meaning"], x.figures.filter((f) => f.window === window_).map((f) => [f.name, value(f),
      `${f.definition}${f.limitation ? ` Limit: ${f.limitation}` : ""} (${f.owner})`]), "None.");

    show(
      h("h2", null, "Command centre"),
      h("p", { class: "tag" }, `As of ${when(x.asOf)}. Service levels checked ${x.sweptAt ? when(x.sweptAt) : "never"}. Over the cases you may see.`),
      field("Period", range), button("Refresh", () => openCommand(days)),
      h("h3", null, "Where to look"),
      x.attention.length ? h("ul", null, x.attention.map((t) => h("li", null, t)))
        : h("p", { class: "empty" }, "None of the fixed checks is triggered. That is not a claim that all is well."),
      h("div", { class: "actions" }, button("Team and queues", openTeam), button("Actions", () => $("show-actions").click()),
        button("Workflows", () => $("show-workflows").click()), button("Intake and data checks", () => window.supportWorkspace.openInbox("open"))),
      h("h3", null, "Now"), rows("now"),
      h("h3", null, `Last ${x.days} day(s)`), rows("period"),
      h("h3", null, "Cases by channel"),
      table(["Channel", "Cases"], x.channels.map((c) => [c.channel, String(c.cases)]), "No cases in the period."),
      h("h3", null, "By day opened"),
      table(["Day", "Opened", "Of those, now resolved"], x.daily.map((d) => [d.day, String(d.opened), String(d.sinceResolved)]), "No cases in the period."),
      me.configure ? h("h3", null, "Workspace settings") : null,
      me.configure ? h("div", null, field("Assistance panel", assistOn), field("Stale after (hours)", stale),
        field("Flag unassigned from", unassigned), field("Flag approvals older than (hours)", approval),
        button("Save settings", async () => {
          await api("/api/workspace/settings", { assistEnabled: assistOn.checked, staleHours: Number(stale.value),
            unassignedAlert: Number(unassigned.value), approvalAgeHours: Number(approval.value) });
          await openCommand(days);
        })) : null,
    );
  }

  window.workspace = { caseParts, loadMe };
  $("show-home").addEventListener("click", run(openHome));
  $("show-team").addEventListener("click", run(openTeam));
  $("show-command").addEventListener("click", run(() => openCommand()));
  $("workspace").addEventListener("submit", () => { me = null; names.clear(); }); // another workspace, other people
})();
