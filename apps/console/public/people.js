"use strict";
// Everything from the server is written with textContent: it is never treated as markup.
const $ = (id) => document.getElementById(id);
function h(tag, attrs, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) el.setAttribute(k, v === true ? "" : v);
  }
  el.append(...children.flat().filter((c) => c != null && c !== false));
  return el;
}
const say = (text, problem) => { $("notice").textContent = text; $("notice").classList.toggle("problem", !!problem); };

// A tenant token lasts one minute, so a fresh one is fetched as needed.
let token = null, tokenAt = 0;
async function accessToken() {
  if (token && Date.now() - tokenAt < 40000) return token;
  const res = await fetch("/auth/tenant", { method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ tenantId: $("tenant").value.trim() }) });
  if (!res.ok) throw new Error("Sign in, then check the workspace ID.");
  token = (await res.json()).token; tokenAt = Date.now();
  return token;
}
async function api(path, body) {
  const headers = { authorization: `Bearer ${await accessToken()}` };
  if (body !== undefined) headers["content-type"] = "application/json";
  const res = await fetch(path, body === undefined ? { headers } : { method: "POST", headers, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401) token = null;
  if (!res.ok) throw new Error(data.error || "The request failed.");
  return data;
}
const run = (work) => async (event) => {
  event?.preventDefault();
  say("");
  try { await work(); } catch (error) { say(error.message, true); }
};
const table = (heads, rows, empty) => rows.length
  ? h("table", null, h("thead", null, h("tr", null, heads.map((t) => h("th", { scope: "col" }, t)))),
      h("tbody", null, rows.map((r) => h("tr", null, r.map((c) => h("td", null, c))))))
  : h("p", { class: "empty" }, empty);
const change = (label, question, path, body) => h("button", { type: "button", onclick: run(async () => {
  if (!confirm(question)) return;
  await api(path, body);
  await load();
}) }, label);

const NEXT = { invited: ["active", "revoked"], active: ["suspended", "revoked"], suspended: ["active", "revoked"], revoked: [] };
const VERB = { active: "Activate", suspended: "Suspend", revoked: "Remove" };

async function load() {
  const [members, roles] = await Promise.all([api("/api/people/members"), api("/api/people/roles")]);
  $("members").replaceChildren(table(["Person", "Status", "Roles", "Change"], members.map((m) => {
    const who = m.subject || `${m.kind} ${m.principalId}`;
    const choose = h("select", { "aria-label": `Role to give ${who}` }, roles.map((r) => h("option", { value: r }, r)));
    return [
      who,
      m.principalState === "active" ? m.status : `${m.status}, ${m.principalState}`,
      h("div", null, m.roles.map((r) => h("div", null, r.role, " ",
        change("Revoke", `Revoke ${r.role} from ${who}?`, `/api/people/roles/${r.id}/revoke`, {})))),
      h("div", { class: "actions" },
        (NEXT[m.status] || []).map((s) => change(VERB[s], `${VERB[s]} ${who}?`, `/api/people/members/${m.id}/status`, { status: s })),
        m.status === "active" && choose,
        m.status === "active" && h("button", { type: "button", onclick: run(async () => {
          await api(`/api/people/members/${m.id}/roles`, { role: choose.value });
          await load();
        }) }, "Give role")),
    ];
  }), "Nobody yet."));
}

async function loadEvents() {
  const found = await api("/api/people/security-events");
  const at = (e) => new Date(e.at).toLocaleString();
  $("events").replaceChildren(
    table(["When", "Event", "By", "Detail"], found.events.map((e) => [at(e), e.type, e.actor, e.detail || ""]), "No events."),
    h("h3", null, "Operator access to this workspace"),
    table(["When", "Event", "Operator", "Detail"], found.platform.map((e) => [at(e), e.type, e.principal || "", e.detail || ""]), "None."));
}

$("tenant").value = localStorage.getItem("mr-tenant") || "";
$("workspace").addEventListener("submit", run(async () => {
  localStorage.setItem("mr-tenant", $("tenant").value.trim());
  token = null;
  await load();
}));
$("invite").addEventListener("submit", run(async () => {
  await api("/api/people/members", { subject: $("subject").value.trim() });
  $("subject").value = "";
  await load();
}));
$("show-events").addEventListener("click", run(loadEvents));
if ($("tenant").value) run(load)();
