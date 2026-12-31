"use strict";
// Authorization (Phase 16): decisions, approval requests, grants and workspace rules. Loaded after app.js and uses its
// helpers (h, show, api, run, ask, table, when, short). Everything from the server is written as text; the server decides.
(() => {
  const button = (label, work) => h("button", { type: "button", onclick: run(work) }, label);
  const field = (label, input) => h("label", null, `${label} `, input);
  const RISK = ["informational", "low", "moderate", "high", "critical"];
  const select = (values) => h("select", null, values.map((v) => h("option", { value: v }, v)));

  async function openAuthorization() {
    const [operations, decisions] = [await api("/api/authorization/operations"), await api("/api/authorization/decisions")];
    const operation = select(operations.map((o) => o.operation));
    const resource = h("input", { size: 40, placeholder: "the record's id" });
    const business = h("input", { size: 40, placeholder: "business decision id, if the rule needs one" });
    show(
      h("h2", null, "Authorization"),
      h("p", { class: "tag" }, "Whether you may do something to one record. Asking performs nothing."),
      h("div", { class: "actions" }, button("Approval requests", openRequests), button("Grants", openGrants), button("Rules", openRules)),
      h("h3", null, "Ask"),
      field("Operation", operation), field("Record", resource), field("Business decision", business),
      button("Ask", async () => {
        const chosen = operations.find((o) => o.operation === operation.value);
        const made = await api("/api/authorization/decisions", {
          idempotencyKey: crypto.randomUUID(), operation: chosen.operation, resourceType: chosen.resourceType,
          resourceId: resource.value.trim(), businessDecisionId: business.value.trim() || undefined,
        });
        if (made.id) await openDecision(made.id);
        else say(`${made.outcome}: ${made.reasons.join(", ")}`, true);
      }),
      h("h3", null, "Recent decisions"),
      table(["When", "Operation", "Record", "Outcome", "Risk", ""], decisions.map((d) => [when(d.evaluatedAt), d.operation,
        short(d.resourceId), d.outcome, RISK[d.riskLevel], button("Open", () => openDecision(d.id))]), "None yet."),
    );
  }

  async function openDecision(id) {
    const found = await api(`/api/authorization/decisions/${id}`);
    if (!found) throw new Error("No such decision, or it is not yours to see.");
    const d = found.record;
    const actions = [];
    if (["REQUIRES_HUMAN_APPROVAL", "REQUIRES_SECOND_APPROVER"].includes(d.outcome) && d.resourceType !== "action") {
      actions.push(button("Ask for approval", async () => {
        const reason = await ask("Ask for approval", "Say what it is for.", "Ask");
        if (reason === null) return;
        await api(`/api/authorization/decisions/${id}/approval`, { reason });
        await openRequests();
      }));
    }
    if (d.resourceType === "action" && found.blockedBy.length === 0) {
      actions.push(button("Release for sending", async () => {
        await api(`/api/authorization/decisions/${id}/grant`, { audience: "worker.operation" });
        await openDecision(id);
        say("Released for five minutes.");
      }));
    }
    show(
      h("h2", null, `${d.operation}: ${d.outcome}`),
      h("p", null, d.reasons.join(", ")),
      table(["", ""], [
        ["Record", `${d.resourceType} ${d.resourceId}`], ["Risk", `${RISK[d.riskLevel]} (${d.riskFactors.join(", ")})`],
        ["Approvals needed", d.requiredApprovals], ["Second factor", d.requireMfa ? (d.mfa ? "needed, given" : "needed") : "not needed"],
        ["Rule version", d.ruleVersion ?? "no workspace rule"], ["Fingerprint", short(d.fingerprint)],
        ["Asked", when(d.evaluatedAt)], ["Expires", when(d.expiresAt)],
        ["Standing in the way now", found.blockedBy.join(", ") || "nothing"],
      ], ""),
      h("div", { class: "actions" }, actions, button("Back", openAuthorization)),
    );
  }

  async function openRequests() {
    const found = await api("/api/authorization/requests");
    const act = (r, label, verb) => button(label, async () => {
      const reason = await ask(label, "Your reason is kept with your name.", label);
      if (reason === null) return;
      await api(`/api/authorization/requests/${r.id}/${verb}`, { reason });
      await openRequests();
    });
    const buttons = (r) => {
      if (r.state === "pending") {
        return [button("Claim", async () => { await api(`/api/authorization/requests/${r.id}/claim`, {}); await openRequests(); }),
          act(r, "Approve", "approved"), act(r, "Reject", "rejected"),
          button("Cancel", async () => { await api(`/api/authorization/requests/${r.id}/cancel`, {}); await openRequests(); })];
      }
      return r.state === "approved" ? [act(r, "Revoke", "revoked")] : [];
    };
    show(
      h("h2", null, "Approval requests"),
      h("p", { class: "tag" }, "Approving needs a second factor, and someone other than the person who asked."),
      table(["Operation", "Record", "Risk", "Why", "Approvals", "State", "Until", ""], found.map((r) => [r.operation,
        short(r.resourceId), RISK[r.riskLevel], r.reason, `${r.approvals} of ${r.required}`, r.state, when(r.expiresAt), buttons(r)]),
        "None."),
      button("Back", openAuthorization),
    );
  }

  async function openGrants() {
    const found = await api("/api/authorization/grants");
    const state = (g) => (g.revokedAt ? "revoked" : g.consumedAt ? "used" : new Date(g.expiresAt) <= new Date() ? "expired" : "live");
    show(
      h("h2", null, "Grants"),
      h("p", { class: "tag" }, "One operation on one record, once, for five minutes."),
      table(["Issued", "Operation", "Record", "For", "State", ""], found.map((g) => [when(g.issuedAt), g.operation,
        short(g.resourceId), g.audience, state(g), g.revokedAt ? "" : button("Revoke", async () => {
          const reason = await ask("Revoke", "Say why.", "Revoke");
          if (reason === null) return;
          await api(`/api/authorization/grants/${g.id}/revoke`, { reason });
          await openGrants();
        })]), "None."),
      button("Back", openAuthorization),
    );
  }

  async function openRules() {
    const [operations, found] = [await api("/api/authorization/operations"), await api("/api/authorization/rules")];
    const operation = select(operations.map((o) => o.operation));
    const check = (checked) => h("input", { type: "checkbox", checked });
    const number = (value, max) => h("input", { type: "number", min: 0, ...(max === undefined ? {} : { max }), value });
    const enabled = check(true), mfa = check(false), enforce = check(false);
    const minRisk = number(0, 4), approvals = number(0, 5), high = number(""), critical = number("");
    const business = h("input", { size: 30, placeholder: "for example refund.eligibility" });
    const why = h("input", { size: 60, placeholder: "why, at least 20 characters" });
    const optional = (input) => (input.value === "" ? null : Number(input.value));
    show(
      h("h2", null, "Authorization rules"),
      h("p", { class: "tag" }, "A rule can only make things stricter. Enforce works for action.execute only: no action is then sent without a release."),
      table(["Operation", "Version", "Enabled", "Lowest risk", "Approvals", "Second factor", "Enforced", "Why"], found.map((r) =>
        [r.operation, r.version, r.enabled ? "yes" : "no", RISK[r.minRisk], r.minApprovals, r.requireMfa ? "yes" : "no",
          r.enforce ? "yes" : "no", r.reason]), "No rules: the platform's minimums apply."),
      h("h3", null, "New version"),
      field("Operation", operation), field("Enabled", enabled), field("Lowest risk (0-4)", minRisk), field("Approvals", approvals),
      field("Second factor", mfa), field("High from (minor units)", high), field("Critical from (minor units)", critical),
      field("Business decision type", business), field("Enforce", enforce), field("Reason", why),
      button("Save", async () => {
        await api("/api/authorization/rules", {
          operation: operation.value, enabled: enabled.checked, minRisk: Number(minRisk.value), minApprovals: Number(approvals.value),
          requireMfa: mfa.checked, highAmountMinor: optional(high), criticalAmountMinor: optional(critical),
          businessDecisionType: business.value.trim() || null, enforce: enforce.checked, reason: why.value,
        });
        await openRules();
      }),
      button("Back", openAuthorization),
    );
  }

  document.getElementById("show-authorization").addEventListener("click", run(openAuthorization));
})();
