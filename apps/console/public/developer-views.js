"use strict";
// API keys and webhooks. Server text is written as text, never markup. A key or secret is shown once, when it is made.
(() => {
  const base = "/api/developer";
  const button = (label, work) => h("button", { type: "button", onclick: run(work) }, label);
  const when = (v) => v ? new Date(v).toLocaleString() : "";
  const once = (title, value) => open(h("div", null, h("h3", null, title),
    h("p", null, "Copy it now. It is not shown again."), h("p", null, h("code", null, value))));
  const ticked = (name, values) => values.map((v) => h("label", null, h("input", { type: "checkbox", name, value: v }), ` ${v}`));
  const chosen = (form, name) => [...form.querySelectorAll(`input[name="${name}"]:checked`)].map((x) => x.value);

  const act = async (path, body, question) => {
    if (question && !window.confirm(question)) return;
    await api(`${base}/${path}`, body);
    await open();
  };

  async function open(secret) {
    const found = await api(base);
    const name = h("input", { type: "text", maxlength: "80", placeholder: "Name of the program" });
    const clientForm = h("div", { class: "actions" }, name, ...ticked("scope", found.scopes), button("Create key", async () => {
      const made = await api(`${base}/clients`, { name: name.value, scopes: chosen(clientForm, "scope"), days: 90 });
      once("New API key", made.key);
    }));
    const url = h("input", { type: "url", maxlength: "400", placeholder: "https://example.org/webhooks" });
    const hookForm = h("div", { class: "actions" }, url, ...ticked("event", found.eventTypes), button("Add address", async () => {
      const made = await api(`${base}/webhooks`, { url: url.value, events: chosen(hookForm, "event") });
      once("Webhook signing secret", made.secret);
    }));
    const address = new Map(found.endpoints.map((e) => [e.id, e.url]));
    show(
      h("h2", null, "Developers"),
      secret && secret.nodeType ? secret : null,
      found.residency ? h("p", { class: "tag" }, `Region ${found.residency.region}, residency profile ${found.residency.profile}.`
        + (found.residency.externalDelivery ? "" : " This profile does not allow webhooks.")) : null,
      h("h3", null, "API keys"),
      h("p", { class: "tag" }, "A key can do only what its scopes allow. Keys made here last 90 days."),
      clientForm,
      table(["Name", "Can", "Made", "State", ""], found.clients.map((c) => [c.name, c.scopes.join(", "), when(c.createdAt),
        c.revokedAt ? "revoked" : "live", c.revokedAt ? "" : h("span", null,
          button("New key", async () => {
            const made = await api(`${base}/clients/${c.id}/rotate`, { days: 90, retireOld: false });
            once(`Second key for ${c.name}`, made.key);
          }),
          button("Replace all keys", async () => {
            if (!window.confirm("End the current keys now?")) return;
            const made = await api(`${base}/clients/${c.id}/rotate`, { days: 90, retireOld: true });
            once(`New key for ${c.name}`, made.key);
          }),
          button("Revoke", () => act(`clients/${c.id}/revoke`, {}, `Revoke ${c.name}? This cannot be undone.`)))]), "None."),
      h("h3", null, "Webhooks"),
      hookForm,
      table(["Address", "Events", "State", "Failures", ""], found.endpoints.map((e) => [e.url, e.events.join(", "), e.state,
        String(e.failures), h("span", null,
          button(e.state === "active" ? "Pause" : "Resume", () => act(`webhooks/${e.id}/state`, { state: e.state === "active" ? "paused" : "active" })),
          button("New secret", async () => {
            const made = await api(`${base}/webhooks/${e.id}/secret`, {});
            once("New signing secret (the old one also signs for 24 hours)", made.secret);
          }),
          button("Remove", () => act(`webhooks/${e.id}/state`, { state: "removed" }, "Remove this address?")))]), "None."),
      h("h3", null, "Deliveries"),
      table(["When", "Event", "Address", "State", "Tries", "Answer", ""], found.deliveries.map((d) => [when(d.createdAt), d.type,
        address.get(d.endpointId) || "removed", d.state, String(d.attempts), String(d.lastStatus || d.lastCode || ""),
        d.state === "pending" ? "" : d.state === "cancelled" ? "" : button("Send again", () => act(`deliveries/${d.id}/replay`, {}))]), "None."),
      h("div", { class: "actions" }, button("Refresh", () => open())),
    );
  }

  document.getElementById("show-developer").addEventListener("click", run(() => open()));
})();
