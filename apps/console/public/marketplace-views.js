"use strict";
// Marketplace, consent and sandboxes. An application sends a person here with ?authorize=<app>&redirect_uri=..&scope=..
// &state=..&code_challenge=..; nothing happens until they press Allow. Server text is written as text, never markup.
(() => {
  // Signing in returns to the bare address, so what the application asked for is kept for this tab until it is answered.
  if (new URLSearchParams(window.location.search).has("authorize")) sessionStorage.setItem("mr-consent", window.location.search);
  const asked = new URLSearchParams(sessionStorage.getItem("mr-consent") || "");
  const answered = () => sessionStorage.removeItem("mr-consent");
  const button = (label, work) => h("button", { type: "button", onclick: run(work) }, label);
  const once = (title, value) => h("div", null, h("h3", null, title), h("p", null, "Copy it now. It is not shown again."),
    h("p", null, h("code", null, value)));

  function consent(apps) {
    const app = apps.find((a) => a.id === asked.get("authorize"));
    if (!app) return h("p", null, "This application is not available to this workspace.");
    const scopes = (asked.get("scope") || "").split(" ").filter(Boolean);
    const redirect = asked.get("redirect_uri") || "";
    return h("div", null, h("h3", null, `Allow ${app.name}?`),
      h("p", null, app.description),
      h("p", null, `It asks to: ${scopes.join(", ") || "nothing"}.`),
      h("p", null, `You will be sent to ${redirect.slice(0, 300)}.`),
      h("p", { class: "tag" }, app.state === "listed" ? "Reviewed and listed." : "Not reviewed: your own application under test."),
      h("div", { class: "actions" }, button("Allow", async () => {
        const done = await api(`/api/marketplace/apps/${app.id}/authorize`,
          { redirectUri: redirect, scopes, challenge: asked.get("code_challenge") || "", state: asked.get("state") || "" });
        answered();
        window.location.assign(done.redirect);
      }), button("Refuse", async () => { answered(); window.location.assign("/"); })));
  }

  async function open(notice) {
    const found = await api("/api/marketplace");
    const name = h("input", { type: "text", maxlength: "60", placeholder: "Application name" });
    const description = h("input", { type: "text", maxlength: "500", placeholder: "What it does (at least 20 characters)" });
    const redirect = h("input", { type: "url", maxlength: "300", placeholder: "https://your-app.example/callback" });
    const write = h("input", { type: "checkbox" });
    const sandbox = h("input", { type: "text", maxlength: "60", placeholder: "Name of the sandbox" });
    const own = found.apps.filter((a) => a.own);
    show(
      h("h2", null, "Marketplace"),
      notice || null,
      asked.get("authorize") ? consent(found.apps) : null,
      h("h3", null, "Applications"),
      table(["Name", "What it does", "Can", ""], found.apps.filter((a) => a.state === "listed").map((a) => [a.name, a.description,
        a.scopes.join(", "), a.installedClient ? button("Remove", async () => {
          if (!window.confirm(`Remove ${a.name}? Its access ends now.`)) return;
          await api(`/api/developer/clients/${a.installedClient}/revoke`, {});
          await open();
        }) : "Install it from the application"]), "None listed."),
      h("h3", null, "Your applications"),
      h("div", { class: "actions" }, name, description, redirect, h("label", null, write, " may create and add notes"),
        button("Register", async () => {
          const made = await api("/api/marketplace/apps", { name: name.value, description: description.value,
            redirectUris: [redirect.value], scopes: write.checked ? ["cases.read", "cases.write"] : ["cases.read"] });
          await open(once(`Client secret for ${made.id}`, made.secret));
        })),
      table(["Name", "Client ID", "State", "Review note", ""], own.map((a) => [a.name, a.id, a.state, a.reviewNote || "",
        h("span", null,
          a.state === "draft" || a.state === "rejected" ? button("Submit for review", async () => {
            await api(`/api/marketplace/apps/${a.id}/submit`, {});
            await open();
          }) : null,
          button("New secret", async () => {
            const made = await api(`/api/marketplace/apps/${a.id}/secret`, {});
            await open(once("New client secret (the old one has stopped working)", made.secret));
          }))]), "None."),
      h("h3", null, "Sandboxes"),
      h("p", { class: "tag" }, "A test workspace you administer for 30 days. It sends no messages or actions and uses no AI."),
      h("div", { class: "actions" }, sandbox, button("Create sandbox", async () => {
        const made = await api("/api/sandboxes", { name: sandbox.value });
        await open(h("p", null, "Sandbox workspace ID: ", h("code", null, made.id)));
      })),
      table(["Name", "Workspace ID", "Ends", ""], found.sandboxes.map((s) => [s.name, s.id,
        s.closedAt ? "closed" : new Date(s.expiresAt).toLocaleString(),
        s.closedAt ? "" : button("Close", async () => {
          if (!window.confirm(`Close ${s.name}?`)) return;
          await api(`/api/sandboxes/${s.id}/close`, {});
          await open();
        })]), "None."),
    );
  }

  document.getElementById("show-marketplace").addEventListener("click", run(() => open()));
  if (asked.get("authorize") && document.getElementById("tenant").value) run(() => open())();
})();
