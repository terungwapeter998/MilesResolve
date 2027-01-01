"use strict";
// The evidence screen. Loaded after app.js and uses its helpers (h, show, api, run, ask, table, when, short).
// Everything from the server is written as text, never as markup.
(() => {
  const button = (label, work) => h("button", { type: "button", onclick: run(work) }, label);
  const field = (label, input) => h("label", null, `${label} `, input);
  const select = (values) => h("select", null, values.map((v) => h("option", { value: v }, v || "(all)")));
  const at = (micros) => when(new Date(Number(BigInt(micros) / 1000n)).toISOString());

  async function openEvidence() {
    const x = await api("/api/evidence");
    const kind = select(["execution", "workflow", "correlation"]);
    const id = h("input", { size: 40, autocomplete: "off", spellcheck: false });
    const state = x.verification === null ? "never verified"
      : x.verification.ok ? `verified ${when(x.verification.at)}` : `VERIFICATION FAILED ${when(x.verification.at)}`;
    const move = (c, to, label, extra) => button(label, async () => {
      const text = await ask(label, extra ?? "Say what you established and how.", label);
      if (text === null) return;
      const method = to === "proposed" ? window.prompt("How was it established? For example: provider's records") : null;
      if (to === "proposed" && !method) return;
      await api(`/api/evidence/cases/${c.id}`, { state: to, method, resolution: to === "proposed" || to === "unresolved" ? text : null });
      await openEvidence();
    });
    const moves = (c) => ({
      detected: [move(c, "investigating", "Investigate"), move(c, "escalated", "Escalate")],
      investigating: [move(c, "proposed", "Propose"), move(c, "unresolved", "Cannot resolve"), move(c, "escalated", "Escalate")],
      escalated: [move(c, "investigating", "Investigate"), move(c, "unresolved", "Cannot resolve")],
      proposed: [move(c, "resolved", "Approve", "Someone other than the proposer approves."), move(c, "investigating", "Send back")],
      resolved: [move(c, "closed", "Close")],
      unresolved: [move(c, "investigating", "Reopen"), move(c, "closed", "Close")],
    })[c.state] ?? [];
    show(
      h("h2", null, "Evidence"),
      h("p", { class: x.verification && !x.verification.ok ? "verdict clash" : "tag" },
        `${x.sealing.records} record(s), ${x.sealing.waiting} waiting to be sealed; ${state}`),
      h("h3", null, "Reconstruct"),
      field("By", kind), field("ID", id),
      button("Show history", async () => {
        const purpose = await ask("Why are you reading this?", "Your reading is recorded with this reason.", "Read");
        if (purpose !== null) await openHistory(kind.value, id.value.trim(), purpose);
      }),
      h("h3", null, "Open discrepancies"),
      table(["Found", "Kind", "About", "State", "Finding", ""], x.cases.map((c) => [when(c.detectedAt), c.kind.replaceAll("_", " "),
        c.subjectRef, c.state, c.resolution || "", moves(c)]), "None."),
      h("h3", null, "Holds"),
      table(["Since", "Scope", "Imposed by", "Reason", ""], x.holds.map((d) => [when(d.placedAt),
        d.executionId ? `action ${short(d.executionId)}` : d.class || "everything", d.authority, d.reason,
        button("Release", async () => {
          const reason = await ask("Release the hold", "Erasure may resume once it is released.", "Release");
          if (reason === null) return;
          await api(`/api/evidence/holds/${d.id}/release`, { reason });
          await openEvidence();
        })]), "None."),
      button("Place a hold", () => openHold()),
      h("h3", null, "Retention"),
      table(["Class", "Days", "Reason", "Set"], x.retention.map((r) => [r.class, r.days ?? "kept", r.reason, when(r.at)]),
        "Nothing set: everything is kept."),
      button("Set retention", () => openRetention()),
      h("h3", null, "Recent reading"),
      table(["When", "What", "Why", "By"], x.access.map((a) => [when(a.at), a.subjectRef, a.purpose, short(a.principalId)]), "None."),
    );
  }

  async function openHistory(kind, id, purpose) {
    const x = await api("/api/evidence/reconstruct", { kind, id, purpose });
    const a = x.assessment;
    const annotate = (r) => button("Annotate", async () => {
      const statement = await ask("Add to the record", "The original stays as it is; this is recorded beside it.", "Add");
      if (statement === null) return;
      await api("/api/evidence/annotations", { targetId: r.id, kind: "note", statement });
    });
    const redact = (r) => button("Erase content", async () => {
      const reason = await ask("Erase this record's content", "The digest stays. This cannot be undone.", "Erase");
      if (reason === null) return;
      await api(`/api/evidence/records/${r.id}/redact`, { reason });
    });
    show(
      h("h2", null, `History of ${kind} ${short(id)}`),
      a ? h("p", { class: a.completeness === "complete" ? "tag" : "verdict clash" }, a.completeness.replaceAll("_", " ")) : null,
      a && a.missing.length ? h("p", null, `Missing: ${a.missing.join("; ")}`) : null,
      a && a.gaps.length ? h("p", null, `Limits: ${a.gaps.join("; ")}`) : null,
      a && a.contradictions.length ? h("p", { class: "verdict clash" }, a.contradictions.join("; ")) : null,
      x.findings.length ? h("p", { class: "verdict clash" }, `Integrity: ${x.findings.map((f) => `${f.kind} at ${f.seq}`).join(", ")}`) : null,
      h("p", { class: "tag" }, "In the order records were sealed, which is not a global order of events."),
      table(["#", "Happened", "What", "How it is known", "By", "Content", ""], x.records.map((r) => [r.seq, at(r.occurredAt),
        `${r.producer}${r.subjectState ? `: ${r.subjectState}` : ""}`, r.authority.replaceAll("_", " "),
        r.actor ? short(r.actor) : r.dbUser, r.erased ? "(erased)" : r.payload, [annotate(r), r.erased ? null : redact(r)]]), "No records."),
      button("Export", async () => {
        const why = await ask("Export this history", "The export is recorded.", "Export");
        if (why === null) return;
        const out = await api("/api/evidence/export", { kind, id, purpose: why });
        const link = h("a", { href: URL.createObjectURL(new Blob([JSON.stringify(out)], { type: "application/json" })),
          download: `evidence-${out.exportId}.json` });
        link.click();
        URL.revokeObjectURL(link.href);
      }),
      button("Back", openEvidence),
    );
  }

  const CLASSES = ["execution", "authorization", "approval", "policy", "workflow", "ai", "access", "security", "governance"];
  function openHold() {
    const scope = select(["", ...CLASSES]);
    const execution = h("input", { size: 40 });
    const authority = h("input", { maxlength: 200 });
    show(
      h("h2", null, "Place a hold"),
      field("Class", scope), field("Or one action ID", execution), field("Imposed by", authority),
      button("Place", async () => {
        const reason = await ask("Place the hold", "Nothing it covers can be erased until it is released.", "Place");
        if (reason === null) return;
        await api("/api/evidence/holds", { class: scope.value || null, executionId: execution.value.trim() || null,
          authority: authority.value, reason });
        await openEvidence();
      }),
      button("Back", openEvidence),
    );
  }
  function openRetention() {
    const scope = select(CLASSES);
    const days = h("input", { type: "number", min: 30, max: 36500 });
    show(
      h("h2", null, "Retention"),
      h("p", { class: "tag" }, "Content is erased after this many days unless held. Leave empty to keep. Choose periods with legal advice."),
      field("Class", scope), field("Days", days),
      button("Save", async () => {
        const reason = await ask("Set retention", "This is kept on record.", "Save");
        if (reason === null) return;
        await api("/api/evidence/retention", { class: scope.value, days: days.value === "" ? null : Number(days.value), reason });
        await openEvidence();
      }),
      button("Back", openEvidence),
    );
  }

  $("show-evidence").addEventListener("click", run(openEvidence));
})();
