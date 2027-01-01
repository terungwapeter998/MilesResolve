"use strict";
// Connectors: what can be installed, what is installed, how it is doing and what it brought in. Server text is written as
// text, never markup; secrets are never typed here, only the names of files an operator has put in place.
(() => {
  const button = (label, work) => h("button", { type: "button", onclick: run(work) }, label);
  const field = (label, input) => h("label", null, `${label} `, input);
  const input = (attrs) => h("input", { autocomplete: "off", ...attrs });
  const words = (v) => v.replaceAll("_", " ");
  const at = (v) => (v ? when(v) : "never");

  function form(connector, tenant, current) {
    const label = input({ maxlength: 80, value: current?.label ?? connector.provider });
    const account = input({ maxlength: 63, value: current?.account ?? "" });
    const credential = input({ size: 70, value: current?.credentialRef ?? "" });
    const webhook = input({ size: 70, value: current?.webhookSecretRef ?? "" });
    const hours = input({ type: "number", min: 1, max: 168, value: current?.syncEveryHours ?? "" });
    const hint = h("p", { class: "tag" });
    const show_ = () => {
      hint.textContent = `An operator puts each secret in a file named ${tenant}/${connector.id}.${connector.needsAccount ? account.value || "<account>" : "default"}.<name>. `
        + `Access needed: ${connector.requiredScopes.join(", ")}.`;
    };
    account.addEventListener("input", show_);
    show_();
    return {
      node: h("div", null, field("Label", label), connector.needsAccount ? field(`Account (before ${connector.host})`, account) : null,
        hint, field("Credential file", credential), field("Webhook secret file", webhook), field("Read everything every (hours)", hours)),
      values: () => ({ label: label.value, account: connector.needsAccount ? account.value : null, credentialRef: credential.value,
        webhookSecretRef: webhook.value, syncEveryHours: hours.value ? Number(hours.value) : null }),
    };
  }

  async function openIntegrations() {
    const x = await api("/api/integrations");
    const adding = h("div");
    const add = (c) => {
      const f = form(c, x.tenant);
      adding.replaceChildren(h("h3", null, `Install ${c.provider}`), h("p", null, c.limitations), f.node,
        button("Install", async () => {
          const made = await api("/api/integrations", { connector: c.id, ...f.values() });
          await openOne(made.id);
        }));
      adding.querySelector("input")?.focus();
    };
    show(
      h("h2", null, "Connectors"),
      table(["Label", "Provider", "State", "Records", "Last success", "Last problem", ""], x.installations.map((i) => [i.label, i.connector,
        words(i.state), String(i.records), at(i.lastOkAt), i.lastError ? words(i.lastError) : "", button("Open", () => openOne(i.id))]),
        "None installed."),
      h("h3", null, "Available"),
      table(["Provider", "Version", "Tried against", "Documentation checked", "Limits", ""], x.connectors.map((c) => [c.provider,
        `${c.version} (API ${c.apiVersion})`, c.verified === "nothing" ? "nothing yet" : c.verified, c.docsChecked ?? "no", c.limitations,
        c.state === "approved" ? button("Install", () => add(c)) : words(c.state)]), "None."),
      adding,
    );
  }

  async function openOne(id) {
    const x = await api("/api/integrations");
    const i = x.installations.find((y) => y.id === id);
    const connector = x.connectors.find((c) => c.id === i.connector);
    const d = await api(`/api/integrations/${id}`);
    const gone = i.state === "decommissioned";
    const act = (name) => async () => { await api(`/api/integrations/${id}/${name}`, {}); await openOne(id); };
    const f = connector && !gone ? form(connector, x.tenant, i) : null;
    const mapping = h("textarea", { rows: 7, cols: 70, maxlength: 2000 });
    mapping.value = JSON.stringify(d.mappings.find((m) => m.state === "approved")?.rules ?? connector?.mapping ?? {}, null, 2);

    show(
      h("h2", null, i.label),
      h("p", null, `${i.connector}: ${words(i.state)}. Last success ${at(i.lastOkAt)}.`
        + (i.lastError ? ` Last problem: ${words(i.lastError)}.` : "") + (i.blockedUntil ? ` Waiting until ${when(i.blockedUntil)}.` : "")),
      h("p", { class: "tag" }, `Webhook address on the intake host: /ingest/v1/providers/${i.id}`),
      gone ? null : h("div", { class: "actions" }, button("Check again", act("validate")), button("Suspend", act("suspend")),
        i.state === "active" || i.state === "degraded" ? button("Read everything now", act("sync")) : null,
        button("Remove", async () => {
          if (await ask("Remove connector", "It cannot be undone, and what it brought in is deleted. Say why.", "Remove") === null) return;
          await act("decommission")();
        }), button("Reload", () => openOne(id))),
      f ? h("div", null, h("h3", null, "Configuration"), f.node,
        button("Save", async () => { await api(`/api/integrations/${id}`, { revision: i.revision, ...f.values() }); await openOne(id); })) : null,
      h("h3", null, "Reads"),
      table(["Started", "What", "State", "Pages", "Records", "Rejected", "Problem", ""], d.syncs.map((s) => [when(s.createdAt),
        s.mode === "full" ? "everything" : `record ${s.target}`, s.state, String(s.pages), String(s.records), String(s.rejected),
        s.error ? words(s.error) : "", s.state === "queued" || s.state === "running"
          ? button("Cancel", async () => { await api(`/api/integrations/syncs/${s.id}/cancel`, {}); await openOne(id); }) : null]), "None."),
      h("h3", null, "Records, as the provider gave them"),
      h("p", { class: "tag" }, "Another system's account of its customers. It is not the platform's customer record."),
      table(["Their id", "Name", "Email", "Phone", "Seen", "No longer there since", "Fields not taken"], d.records.map((r) => [r.externalId,
        r.name ?? "", r.email ?? "", r.phone ?? "", when(r.lastSeen), r.missingSince ? when(r.missingSince) : "", r.unmapped.join(", ")]), "None."),
      h("h3", null, "Webhooks received"),
      table(["At", "About", "Outcome"], d.webhooks.map((w) => [when(w.receivedAt), w.externalId ?? "nothing followed", w.state]), "None."),
      h("h3", null, "Field mapping"),
      h("p", { class: "tag" }, "A change takes effect after someone else approves it, from the next read."),
      table(["Version", "State", "Proposed by", "Rules", ""], d.mappings.map((m) => [String(m.version), m.state, who(m.proposedBy),
        JSON.stringify(m.rules), m.state === "proposed" ? ["Approve", "Reject"].map((label) => button(label, async () => {
          await api(`/api/integrations/${id}/mappings/${m.version}`, { approve: label === "Approve" });
          await openOne(id);
        })) : null]), "Built-in mapping in use."),
      gone ? null : h("div", null, field("Proposed rules", mapping), button("Propose", async () => {
        let rules;
        try { rules = JSON.parse(mapping.value); } catch { throw new Error("The rules are not valid JSON."); }
        await api(`/api/integrations/${id}/mappings`, { rules });
        await openOne(id);
      })),
      button("All connectors", openIntegrations),
    );
  }

  $("show-integrations").addEventListener("click", run(openIntegrations));
})();
