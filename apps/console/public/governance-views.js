"use strict";
// Governance screens. Server text is written as text, never markup. Nothing here shows a pass or a green light: it shows
// what was recorded, by whom, and what is outstanding.
(() => {
  const base = "/api/governance";
  const button = (label, work) => h("button", { type: "button", onclick: run(work) }, label);
  const field = (label, control) => h("label", null, `${label} `, control);
  const input = (attrs = {}) => h("input", { maxlength: 1000, ...attrs });
  const select = (values) => h("select", null, ...values.map((v) => h("option", { value: v }, v)));
  const back = () => h("div", { class: "actions" }, button("Back to governance", open));
  const save = (name, data) => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/octet-stream" }));
    h("a", { href: url, download: name }).click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  };
  // a form of named controls, sent as an object
  const form = (fields, label, send) => {
    const controls = Object.entries(fields);
    return h("div", { class: "actions" }, ...controls.map(([name, c]) => field(name, c)),
      button(label, async () => send(Object.fromEntries(controls.map(([name, c]) => [name, c.type === "checkbox" ? c.checked : c.value])))));
  };

  async function open() {
    const found = await api(base);
    const requireSupplier = h("input", { type: "checkbox" }), regions = input({ value: found.setting.allowedRegions.join(",") });
    requireSupplier.checked = found.setting.requireApprovedSupplier;
    const out = h("div", { "aria-live": "polite" });
    show(
      h("h2", null, "Governance"),
      h("p", { class: "tag" }, "Records and controls. Nothing on this screen says that the workspace complies with any law."),
      h("div", { class: "actions" }, button("Registers", () => registers("purpose")), button("Privacy requests", requests),
        button("Consent and restrictions", permissions), button("Legal holds", holds), button("Incidents", incidents),
        button("Evidence", evidence), button("Access reviews", reviews)),
      h("h3", null, "Needs attention"),
      table(["What", "Count"], found.findings.map((f) => [f.finding, String(f.count)]), "Nothing."),
      h("h3", null, "Enforcement"),
      h("div", { class: "actions" }, field("AI calls and connectors need an approved supplier", requireSupplier),
        field("Allowed regions (empty: any)", regions),
        button("Preview", async () => {
          const s = await api(`${base}/simulate`, { allowedRegions: regions.value });
          out.replaceChildren(h("p", null, `Providers used in the last 30 days that would be refused: ${s.providersStopped.map((p) => p.name).join(", ") || "none"}.`),
            h("p", null, `Connectors with no covering record: ${s.connectorsUncovered.map((c) => c.name).join(", ") || "none"}. ${s.note}`));
        }),
        button("Save", async () => {
          await api(`${base}/setting`, { requireApprovedSupplier: requireSupplier.checked, allowedRegions: regions.value });
          await open();
        })),
      out,
      h("h3", null, "Data inventory"),
      table(["Table", "Class", "Removal"], found.inventory.map((t) => [t.table, t.dataClass, t.removal]), "None."),
      table(["Other store", "Covered", "Note"], found.stores.map((s) => [s.store, s.covered, s.note]), "None."));
  }

  const REGISTERS = ["purpose", "activity", "supplier", "transfer", "assessment", "retention_policy", "obligation", "control"];
  const TEMPLATE = {
    purpose: "description, dataCategories, owner", activity: "description, purpose, dataCategories, subjects, systems, recipients, processorRole, legalAssessment",
    supplier: "legalEntity, service, dataCategories, regions, agreement, trainingUse, retentionTerms, incidentTerms, aiProviders, connectors",
    transfer: "origin, destination, dataCategories, recipient, mechanism, legalAssessment",
    assessment: "processing, necessity, risks, controls, residualRisk, riskAcceptedBy",
    retention_policy: "dataCategory, trigger, days, action, enforcedBy, basis",
    obligation: "jurisdiction, source, requirement, applicability, legalValidation, controls",
    control: "objective, implementation, owner, testMethod, frequency, gap",
  };
  async function registers(register) {
    const found = await api(`${base}/registers/${register}`);
    const move = (r, state) => button(state === "submitted" ? "Submit" : state === "approved" ? "Approve" : state === "retired" ? "Retire" : "Suspend",
      async () => { await api(`${base}/records/${r.id}/state`, { state }); await registers(register); });
    const values = Object.fromEntries(TEMPLATE[register].split(", ").map((name) => [name, input()]));
    const key = input({ maxlength: 60 }), due = input({ type: "date" }), reason = input();
    show(
      h("h2", null, `Register: ${register}`),
      h("div", { class: "actions" }, ...REGISTERS.map((r) => button(r, () => registers(r)))),
      table(["Key", "Version", "State", "Review by", "Entry", ""], found.records.map((r) => [r.key, String(r.version), r.state, r.reviewDue ?? "-",
        Object.entries(r.body).map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(", ") : v}`).join("; "),
        h("span", null, r.state === "draft" ? move(r, "submitted") : "", r.state === "submitted" || r.state === "suspended" ? move(r, "approved") : "",
          r.state === "approved" ? move(r, "suspended") : "", r.state === "retired" ? "" : move(r, "retired"))]), "Nothing recorded."),
      h("h3", null, "Record an entry or a new version (lists separated by commas)"),
      h("div", { class: "actions" }, field("key", key), ...Object.entries(values).map(([name, c]) => field(name, c)),
        field("review by", due), field("why (10+ characters)", reason), button("Save draft", async () => {
          await api(`${base}/registers/${register}`, { key: key.value, reviewDue: due.value || null, reason: reason.value,
            body: Object.fromEntries(Object.entries(values).map(([name, c]) => [name, c.value])) });
          await registers(register);
        })),
      back());
  }

  async function requests() {
    const found = await api(`${base}/requests`);
    const act = (r, state) => button(state, async () => {
      const body = { state };
      if (state === "verified") {
        body.customerId = r.customerId ?? await ask("Whose data", "Customer identifier", "Continue");
        body.verification = await ask("Verification", "How were identity and authority checked?", "Record");
        if (!body.customerId || !body.verification) return;
      }
      if (state === "rejected") {
        body.note = await ask("Reject", "Why?", "Reject");
        if (!body.note) return;
      }
      await api(`${base}/requests/${r.id}/state`, body);
      await requests();
    });
    const NEXT = { received: ["verified", "rejected", "withdrawn"], verified: ["in_review"], in_review: ["approved", "rejected"],
      approved: ["executing"], executing: ["closed", "partially_fulfilled"], partially_fulfilled: ["closed"] };
    const step = (r, s) => h("span", null, ...["verified", "attested", "blocked_hold", "awaiting_external", "not_applicable"].map((status) =>
      button(status, async () => {
        const evidence = status === "verified" ? null : await ask(status, "What was done, and where can it be checked?", "Record");
        if (status !== "verified" && !evidence) return;
        await api(`${base}/requests/${r.id}/steps/${s.system}`, { status, evidence });
        await requests();
      })));
    const out = h("div", { "aria-live": "polite" });
    show(
      h("h2", null, "Privacy requests"),
      ...found.requests.map((r) => h("section", null,
        h("h3", null, `${r.kind} (${r.state}), due ${r.dueOn}`),
        h("p", { class: "tag" }, `From ${r.requester} in ${r.jurisdiction}. Customer ${r.customerId ?? "not yet established"}.`),
        h("div", { class: "actions" }, ...(NEXT[r.state] ?? []).map((s) => act(r, s)),
          r.customerId ? button("Look for their data", async () => {
            const d = await api(`${base}/customers/${r.customerId}/discovery`);
            out.replaceChildren(table(["System", "Found", "On hold"], d.found.map((x) => [x.system, String(x.found), x.held ? "yes" : "no"]), "None."));
          }) : "",
          r.kind === "erasure" && r.state === "executing" ? button("Erase customer record", async () => {
            await api(`${base}/requests/${r.id}/erase-record`, {});
            await requests();
          }) : "",
          ["access", "portability"].includes(r.kind) && r.state === "executing" ? button("Download their data", async () =>
            save(`request-${r.id}.json`, await api(`${base}/requests/${r.id}/package`, {}))) : ""),
        r.steps.length === 0 ? "" : table(["System", "Status", "Evidence", "Set to"], r.steps.map((s) => [s.system, s.status, s.evidence ?? "", step(r, s)]), ""),
        r.deletions.length === 0 ? "" : table(["Asked to erase", "Action", "Evidence", "Refused because", "When"], r.deletions.map((d) =>
          [d.targetSystem, d.state ?? "unreadable", d.evidence ?? "-", (d.refusals ?? []).join(", "), when(d.at)]), ""),
        r.kind === "erasure" && ["executing", "partially_fulfilled"].includes(r.state)
          ? form({ targetSystem: input({ maxlength: 60 }), subjectReference: input({ maxlength: 200 }), note: input({ maxlength: 500 }) },
            "Ask that system to erase", async (v) => {
              await api(`${base}/requests/${r.id}/deletions`, v);
              await requests();
            })
          : "")),
      out,
      h("h3", null, "Take in a request"),
      form({ kind: select(["access", "rectification", "erasure", "restriction", "objection", "portability", "consent_withdrawal", "information"]),
        customerId: input({ maxlength: 36 }), receivedVia: input(), requester: select(["subject", "representative"]),
        jurisdiction: input({ maxlength: 10 }), dueOn: input({ type: "date" }), dueBasis: input() }, "Open", async (v) => {
        await api(`${base}/requests`, v);
        await requests();
      }),
      back());
  }

  async function permissions() {
    const customer = input({ maxlength: 36 });
    const out = h("div", { "aria-live": "polite" });
    show(
      h("h2", null, "Consent and restrictions"),
      h("div", { class: "actions" }, field("Customer identifier", customer), button("Show", async () => {
        const found = await api(`${base}/customers/${encodeURIComponent(customer.value)}`);
        out.replaceChildren(
          table(["Purpose", "Status", "Wording", "How", "Where", "When"], found.consents.map((c) => [c.purpose, c.status, c.wordingVersion, c.collectedVia, c.jurisdiction, when(c.at)]), "No consent recorded."),
          table(["Processing", "Restricted", "Basis", "When"], found.restrictions.map((r) => [r.processing, r.restricted ? "yes" : "lifted", r.basis, when(r.at)]), "No restriction."));
      })),
      out,
      h("h3", null, "Record consent or its withdrawal"),
      form({ customerId: input({ maxlength: 36 }), purpose: input(), status: select(["given", "withdrawn"]), wordingVersion: input(),
        collectedVia: input(), jurisdiction: input(), evidence: input(), expiresOn: input({ type: "date" }) }, "Record", async (v) => {
        await api(`${base}/consents`, v);
        await permissions();
      }),
      h("h3", null, "Restrict or lift processing"),
      form({ customerId: input({ maxlength: 36 }), processing: select(["ai_processing", "reply_send"]), restricted: h("input", { type: "checkbox" }),
        basis: input() }, "Record", async (v) => {
        await api(`${base}/restrictions`, v);
        await permissions();
      }),
      back());
  }

  async function holds() {
    const found = await api(`${base}/holds`);
    show(
      h("h2", null, "Legal holds"),
      table(["Matter", "Scope", "Subject", "Review by", "State", ""], found.holds.map((x) => [x.matter, x.scope, x.subjectId ?? "everything", x.reviewDue,
        x.releasedAt ? "released" : x.releaseReason ? "release asked" : "in force",
        x.releasedAt ? "" : h("span", null, button("Ask release", async () => {
          const reason = await ask("Release", "Why may this hold end? (20+ characters)", "Ask");
          if (!reason) return;
          await api(`${base}/holds/${x.id}/ask-release`, { reason });
          await holds();
        }), x.releaseReason ? button("Approve release", async () => { await api(`${base}/holds/${x.id}/release`, {}); await holds(); }) : "")]), "No holds."),
      h("h3", null, "Place a hold (in force at once)"),
      form({ scope: select(["workspace", "customer", "message"]), subjectId: input({ maxlength: 36 }), matter: input(), authority: input(),
        reason: input(), reviewDue: input({ type: "date" }) }, "Place", async (v) => {
        await api(`${base}/holds`, v);
        await holds();
      }),
      back());
  }

  async function incidents() {
    const found = await api(`${base}/incidents`);
    show(
      h("h2", null, "Incidents"),
      ...found.incidents.map((x) => h("section", null,
        h("h3", null, `${x.title} (${x.class}, ${x.severity}, ${x.state})`),
        h("p", { class: "tag" }, `Discovered ${when(x.discoveredAt)}. Notify by ${x.notifyBy ? when(x.notifyBy) : "not set"}.`),
        table(["#", "Kind", "Confirmed", "Note", "When"], x.entries.map((e) => [String(e.seq), e.kind, e.confirmed ? "confirmed" : "suspected", e.note, when(e.at)]), "No entries."),
        form({ kind: select(["fact", "assessment", "containment", "notification_proposed", "notification_approved", "notification_declined", "remediation", "lesson", "state"]),
          confirmed: h("input", { type: "checkbox" }), note: input({ maxlength: 4000 }) }, "Add entry", async (v) => {
          await api(`${base}/incidents/${x.id}/entries`, v);
          await incidents();
        }),
        form({ state: select(["", "triaged", "investigating", "contained", "remediating", "recovered", "closed"]),
          class: select(["", "security_event", "suspected_privacy", "confirmed_breach", "tenant_isolation", "ai_disclosure", "retention_failure", "supplier", "availability"]),
          notifyBy: input({ type: "datetime-local" }) }, "Update", async (v) => {
          await api(`${base}/incidents/${x.id}`, v);
          await incidents();
        }))),
      h("h3", null, "Record an incident"),
      form({ class: select(["security_event", "suspected_privacy", "tenant_isolation", "ai_disclosure", "retention_failure", "supplier", "availability"]),
        severity: select(["low", "medium", "high", "critical"]), title: input(), discoveredAt: input({ type: "datetime-local" }) }, "Open", async (v) => {
        await api(`${base}/incidents`, v);
        await incidents();
      }),
      back());
  }

  async function evidence() {
    const found = await api(`${base}/evidence`);
    show(
      h("h2", null, "Control evidence"),
      h("div", { class: "actions" }, button("Download evidence package", async () => save("evidence-package.json", await api(`${base}/evidence-package`, {})))),
      table(["Control", "Period", "Result", "Source", "Reviewed", ""], found.evidence.map((e) => [e.controlKey, `${e.periodStart} to ${e.periodEnd}`, e.result, e.source,
        e.reviewedBy ? "yes" : "no", e.reviewedBy ? "" : button("Mark reviewed", async () => { await api(`${base}/evidence/${e.id}/review`, {}); await evidence(); })]), "None."),
      h("h3", null, "Add evidence for an approved control"),
      form({ controlKey: input(), periodStart: input({ type: "date" }), periodEnd: input({ type: "date" }), result: select(["passed", "failed"]),
        source: input(), sha256: input({ maxlength: 64 }), note: input() }, "Add", async (v) => {
        await api(`${base}/evidence`, v);
        await evidence();
      }),
      back());
  }

  async function reviews() {
    const found = await api(`${base}/access-reviews`);
    const decide = (i, decision) => button(decision, async () => {
      await api(`${base}/access-reviews/${i.reviewId}/${i.assignmentId}`, { decision });
      await reviews();
    });
    show(
      h("h2", null, "Access reviews"),
      h("p", { class: "tag" }, "Deciding to revoke does not remove access: remove it on the access screen. It stays listed until it is gone."),
      h("div", { class: "actions" }, button("Start a review of current access", async () => { await api(`${base}/access-reviews`, {}); await reviews(); })),
      table(["Opened", "Person", "Role", "Decision", "Access now", ""], found.items.map((i) => [when(i.openedAt), who(i.principalId), i.role,
        i.decision ?? "-", i.now ?? "gone", i.decision ? "" : h("span", null, decide(i, "keep"), decide(i, "revoke"))]), "No reviews."),
      back());
  }

  document.getElementById("show-governance")?.addEventListener("click", run(open));
})();
