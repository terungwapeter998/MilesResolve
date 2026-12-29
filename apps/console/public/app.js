"use strict";
// Everything from the server is written with textContent: names and addresses come from outside and are never treated as markup.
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
const show = (...nodes) => { $("view").replaceChildren(...nodes.filter(Boolean)); $("view").focus(); };
const say = (text, problem) => { $("notice").textContent = text; $("notice").classList.toggle("problem", !!problem); };
const when = (d) => new Date(d).toLocaleString();
const short = (id) => id.slice(0, 8);

// ---- access: a tenant token lasts one minute, so a fresh one is fetched as needed ------------------------------------------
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
// Keeps the sign-in session from going idle while somebody is using the page. An open tab on its own is not somebody.
let used = false;
for (const type of ["pointerdown", "keydown"]) addEventListener(type, () => { used = true; }, { passive: true });
setInterval(() => {
  const somebody = used;
  used = false;
  if (somebody && document.visibilityState === "visible" && token) {
    fetch("/auth/refresh", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
  }
}, 5 * 60000);

const run = (work) => async (event) => {
  event?.preventDefault();
  say("");
  try { await work(event); } catch (error) { say(error.message, true); }
};

/** Every change is confirmed with a written reason. Resolves to the reason, or null when cancelled. */
function ask(title, text, action) {
  $("confirm-title").textContent = title; $("confirm-text").textContent = text; $("confirm-ok").textContent = action;
  $("confirm-reason").value = ""; $("confirm").returnValue = "";
  $("confirm").showModal();
  return new Promise((done) => $("confirm").addEventListener("close",
    () => done($("confirm").returnValue === "ok" ? $("confirm-reason").value : null), { once: true }));
}

// ---- lists ------------------------------------------------------------------------------------------------------------------
const item = (title, detail, open) => h("li", null, h("button", { type: "button", onclick: run(open) }, title, h("span", null, detail)));
const nothing = (text) => h("li", { class: "empty" }, text);

async function listRecords() {
  const found = await api(`/api/customers?q=${encodeURIComponent($("q").value)}`);
  $("list").replaceChildren(...found.map((c) => item(c.name || c.identifier || `Record ${short(c.id)}`,
    `${c.kind}${c.state === "merged" ? ", merged" : ""} · ${c.identifier || short(c.id)}`, () => openRecord(c.id))),
    ...(found.length ? [] : [nothing("No record matches. Search needs the whole address, number or ID.")]));
}
async function listDuplicates() {
  const found = await api("/api/duplicates");
  $("list").replaceChildren(...found.map((d) => item(`${short(d.customerA)} and ${short(d.customerB)}`,
    d.classification === "conflicting_verified" ? "Verified details contradict" : "Share an unverified detail",
    () => openComparison(d.customerA, d.customerB))), ...(found.length ? [] : [nothing("No pairs are waiting for review.")]));
}

// ---- one record: the context view -------------------------------------------------------------------------------------------
const table = (heads, rows, empty) => rows.length
  ? h("table", null, h("thead", null, h("tr", null, heads.map((t) => h("th", { scope: "col" }, t)))),
      h("tbody", null, rows.map((r) => h("tr", null, r.map((c) => h("td", null, c))))))
  : h("p", { class: "empty" }, empty);

async function openRecord(id, sensitive = false) {
  const c = await api(`/api/customers/${id}/context${sensitive ? "?sensitive=1" : ""}`);
  const current = c.customer.id;
  const merges = await api(`/api/customers/${current}/merges`).catch(() => []); // only reviewers may see them
  const name = [...new Set(c.facts.filter((f) => f.attribute === "display_name").map((f) => f.value))].sort().join(" / ");
  show(
    h("h2", null, name || `Record ${short(current)}`),
    h("p", { class: "tag" }, `${c.customer.kind} · ${current}${current !== id ? " · you opened a record that was merged into this one" : ""}`),
    c.conflicts.length ? h("p", { class: "verdict clash" }, `Sources disagree about: ${c.conflicts.join(", ")}`) : null,
    c.missing.length ? h("p", null, `Not known: ${c.missing.join(", ")}`) : null,
    c.restricted.length ? h("p", null, `Withheld: ${c.restricted.join(", ")}`) : null,
    h("div", { class: "actions" },
      h("button", { type: "button", onclick: run(() => openRecord(id, !sensitive)) }, sensitive ? "Hide full details" : "Show full details"),
      h("button", { type: "button", class: "danger", onclick: run(() => erase(current)) }, "Erase customer")),
    h("h3", null, "Identifiers"),
    table(["Type", "Value", "Status", "Last seen", ""], c.identifiers.map((i) => [i.kind, i.value,
      i.verification === "verified" ? "Verified" : "Not verified", `${when(i.lastSeenAt)}${i.stale ? " (old)" : ""}`,
      [i.verification === "verified" ? null
        : h("button", { type: "button", onclick: run(() => verify(i, id)) }, "Verify"),
      h("button", { type: "button", onclick: run(() => unlink(i, id)) }, "Unlink")]]), "No identifiers."),
    h("h3", null, "Facts"),
    table(["Attribute", "Value", "Status", "Recorded"], c.facts.map((f) => [f.attribute.replaceAll("_", " "), f.value,
      f.verification === "verified" ? "Verified" : "Not verified", `${when(f.recordedAt)}${f.stale ? " (old)" : ""}`]), "No facts recorded."),
    h("h3", null, "Relationships"),
    table(["Relation", "Person", "Organisation", "Status"], c.relationships.map((r) => [r.relation.replaceAll("_", " "),
      short(r.personId), short(r.organisationId), r.verification]), "No relationships."),
    h("h3", null, "Recent messages"),
    table(["Message", "Linked", "Ask AI"], c.interactions.map((x) => [x.receiptId, when(x.linkedAt),
      [["triage", "Triage"], ["reply_draft", "Draft reply"]].map(([task, label]) => h("button", { type: "button", onclick: run(async () => {
        const { id } = await api("/api/ai/tasks", { task, receiptId: x.receiptId });
        say(id ? "Queued. The result appears under AI." : "Already asked for this message.");
      }) }, label))]), "No messages are linked."),
    merges.length ? h("h3", null, "Merge history") : null,
    merges.length ? table(["When", "What", "Reason", ""], merges.map((m) => [when(m.at),
      `${short(m.sourceId)} into ${short(m.survivorId)}${m.reversedAt ? ", reversed" : ""}`, m.reason,
      m.reversedAt
        ? h("button", { type: "button", onclick: run(() => openArrivals(m)) }, "Sort later data")
        : h("button", { type: "button", onclick: run(() => reverse(m, current)) }, "Reverse merge")]), "") : null,
  );
}

async function verify(identifier, id) {
  const method = window.prompt(`How was ${identifier.value} checked? (kept on record)`);
  if (method === null) return;
  await api(`/api/identifiers/${identifier.id}/verify`, { method });
  await openRecord(id);
  say("Identifier verified");
}

async function unlink(identifier, id) {
  if (!window.confirm(`Unlink ${identifier.value} from this customer? It cannot be linked again from here, and this cannot be undone.`)) return;
  await api(`/api/identifiers/${identifier.id}/unlink`, {});
  await openRecord(id);
  say("Identifier unlinked");
}

async function erase(id) {
  const reason = await ask("Erase this customer?",
    "Identifiers, facts and linked message content are removed and cannot be recovered. Messages under a legal hold are kept.", "Erase customer");
  if (reason === null) return;
  await api(`/api/customers/${id}/erase`, { reason });
  show(h("p", { class: "empty" }, "Customer erased. Message content is removed by the next background sweep."));
  say("Customer erased");
  await listRecords();
}

async function reverse(m, id) {
  const reason = await ask("Reverse this merge?",
    "Each record gets back what it had. Anything that arrived afterwards stays put until you sort it.", "Reverse merge");
  if (reason === null) return;
  await api(`/api/merges/${m.id}/reverse`, { reason });
  say("Merge reversed");
  await listRecords();
  await openArrivals(m);
}

// ---- data that arrived while two records were one ----------------------------------------------------------------------------
async function openArrivals(m) {
  const found = await api(`/api/merges/${m.id}/arrivals`);
  const boxes = found.map((a) => ({ a, box: h("input", { type: "checkbox", "aria-label": `Move ${a.summary}` }) }));
  const move = async () => {
    const picked = boxes.filter((b) => b.box.checked);
    if (!picked.length) throw new Error("Tick what belongs to the other record.");
    const reason = await ask("Move these back?", `${picked.length} item(s) move to record ${short(m.sourceId)}.`, "Move items");
    if (reason === null) return;
    const body = { reason };
    for (const { a } of picked) (body[a.what] ||= []).push(a.id);
    await api(`/api/merges/${m.id}/reassign`, body);
    say("Items moved");
    await listRecords();
    await openArrivals(m);
  };
  show(
    h("h2", null, "Sort what arrived while the records were merged"),
    h("p", null, `It is all on record ${short(m.survivorId)}. Tick what belongs to record ${short(m.sourceId)}.`),
    table(["Move", "Type", "Detail", "Arrived"], boxes.map(({ a, box }) => [box, a.what, a.summary, when(a.at)]),
      "Nothing is left to sort."),
    h("div", { class: "actions" },
      found.length ? h("button", { type: "button", class: "primary", onclick: run(move) }, "Move items") : null,
      h("button", { type: "button", onclick: run(() => openRecord(m.survivorId)) }, "Back to the record")),
  );
}

// ---- two records side by side -----------------------------------------------------------------------------------------------
async function openComparison(a, b) {
  const c = await api(`/api/compare?a=${a}&b=${b}`);
  const values = (side, pick) => pick(side).join("\n");
  // Identifiers arrive masked, so two different ones can look alike: only the server's comparison of the real values counts.
  const row = (label, pick, mustMatch, agrees) => {
    const left = values(c.a, pick), right = values(c.b, pick);
    const same = agrees ?? (left && left === right);
    const alike = agrees === false && left && left === right; // masked values can look the same while the real ones differ
    return h("tr", { class: same ? "agree" : mustMatch && left && right ? "clash" : null },
      h("th", { scope: "row" }, label, alike ? h("span", { class: "tag" }, "not the same") : null),
      h("td", null, left || "—"), h("td", null, right || "—"));
  };
  const ids = (kind) => (s) => s.identifiers.filter((i) => i.kind === kind)
    .map((i) => `${i.value}${i.verification === "verified" ? " (verified)" : ""}`);
  const fact = (name) => (s) => s.facts.filter((f) => f.attribute === name).map((f) => f.value);
  const names = [...new Set([...c.a.facts, ...c.b.facts].map((f) => f.attribute))];
  const blocked = c.blocking.length > 0;
  const combine = async (from, into) => {
    const reason = await ask("Merge these records?",
      `Record ${short(from)} becomes part of ${short(into)}. You can reverse this, but data that arrives afterwards must be sorted by hand.`,
      "Merge records");
    if (reason === null) return;
    await api("/api/merge", { sourceId: from, survivorId: into, reason });
    say("Records merged");
    await listDuplicates();
    await openRecord(into);
  };
  const differ = async () => {
    const reason = await ask("Mark as different people?", "The pair leaves the queue. Neither record changes.", "Keep separate");
    if (reason === null) return;
    await api("/api/duplicates/reject", { a, b, reason });
    say("Kept separate");
    show(h("p", { class: "empty" }, "Choose the next pair."));
    await listDuplicates();
  };
  show(
    h("h2", null, "Are these the same customer?"),
    h("p", { class: blocked ? "verdict clash" : "verdict" }, blocked
      ? "They cannot be merged: one provider knows them as two different customers."
      : c.matching.length ? `They share: ${c.matching.join(", ")}. Sharing a detail does not prove they are one person.`
      : "No identifier is shared."),
    h("table", { class: "compare" },
      h("thead", null, h("tr", null, h("td"), h("th", { scope: "col" }, short(c.a.customer.id)), h("th", { scope: "col" }, short(c.b.customer.id)))),
      h("tbody", null,
        names.map((n) => row(n.replaceAll("_", " "), fact(n))),
        row("email", ids("email"), false, c.matching.includes("email")), row("phone", ids("phone"), false, c.matching.includes("phone")),
        row("provider ID", ids("external"), blocked, c.matching.includes("external")),
        row("messages", (s) => [String(s.interactions.length)], false, ""),
        row("relationships", (s) => [String(s.relationships.length)], false, ""))),
    h("div", { class: "actions" },
      h("button", { type: "button", disabled: blocked, onclick: run(() => combine(b, a)) }, `Merge into ${short(a)}`),
      h("button", { type: "button", disabled: blocked, onclick: run(() => combine(a, b)) }, `Merge into ${short(b)}`),
      h("button", { type: "button", onclick: run(differ) }, "Keep separate")),
  );
}

// ---- AI: policy, spend, proposals ----------------------------------------------------------------------------------------------
const dollars = (micros) => `$${(micros / 1e6).toFixed(4)}`;
const PROVIDERS = [["openai", "OpenAI"], ["anthropic", "Anthropic"], ["gemini", "Google Gemini"]];
async function openAi() {
  const a = await api("/api/ai");
  const p = a.policy || { enabled: false, providers: [], maxClassification: "personal", maxRetentionDays: null,
    monthlyBudgetMicros: 0, maxRequestMicros: 100000, automaticTriage: false };
  const box = (label, checked) => {
    const input = h("input", { type: "checkbox", checked });
    return [h("label", { class: "choice" }, input, ` ${label}`), input];
  };
  const [onRow, on] = box("Use AI in this workspace", p.enabled);
  const [autoRow, auto] = box("Triage new messages automatically", p.automaticTriage);
  const providers = PROVIDERS.map(([id, label]) => [id, ...box(label, p.providers.includes(id))]);
  const budget = h("input", { id: "budget", type: "number", min: "0", step: "0.01", value: p.monthlyBudgetMicros / 1e6 });
  const perRequest = h("input", { id: "per-request", type: "number", min: "0", step: "0.01", value: p.maxRequestMicros / 1e6 });
  const retention = h("input", { id: "keep", type: "number", min: "0", value: p.maxRetentionDays ?? "" });
  const data = h("select", { id: "data" }, ["public", "personal", "sensitive"].map((v) =>
    h("option", { value: v, selected: v === p.maxClassification }, v)));
  const decide = (proposal, approve) => async () => {
    const reason = await ask(approve ? "Approve this proposal" : "Reject this proposal",
      "This records your judgement. Nothing is sent to the customer.", approve ? "Approve" : "Reject");
    if (reason === null) return;
    await api(`/api/ai/proposals/${proposal.id}`, { approve, reason });
    say(approve ? "Proposal approved" : "Proposal rejected");
    await openAi();
  };
  show(
    h("h2", null, "AI assistance"),
    h("p", null, a.policy?.enabled ? "On. Models propose; people decide." : "Off. No message leaves the platform."),
    h("h3", null, "Waiting for a decision"),
    a.proposals.length ? a.proposals.map((x) => h("section", null,
      h("h4", null, x.kind === "triage" ? "Triage" : "Draft reply", h("span", { class: "tag" }, `message ${short(x.receiptId)}`)),
      x.risk === "high" ? h("p", { class: "verdict clash" }, `Needs an administrator: ${x.riskReasons.join(", ")}`) : null,
      table(["Field", "Proposed"], Object.entries(x.payload).map(([k, v]) => [k, String(v)]), ""),
      h("button", { type: "button", onclick: run(decide(x, true)) }, "Approve"), " ",
      h("button", { type: "button", onclick: run(decide(x, false)) }, "Reject"))) : h("p", { class: "empty" }, "Nothing is waiting."),
    h("h3", null, "Spend this month"),
    table(["Model", "Requests", "Failed", "Calculated cost", "Estimated", "Average ms"],
      a.usage.map((u) => [u.model, u.requests, u.failed, dollars(u.costMicros), u.estimated, u.averageMs ?? ""]), "No requests this month."),
    h("h3", null, "Recent work"),
    table(["Task", "Status", "Result", "When"], a.tasks.map((t) => [t.task, t.status, t.outcome ?? "", when(t.createdAt)]), "No AI work yet."),
    h("p", { class: a.ledger.intact ? "empty" : "verdict clash" },
      a.ledger.intact ? "The AI record is intact." : `The AI record was altered at entry ${a.ledger.brokenAt}.`),
    h("h3", null, "Settings"),
    h("form", { onsubmit: run(async () => {
      await api("/api/ai/policy", { enabled: on.checked, automaticTriage: auto.checked,
        providers: providers.filter(([, , input]) => input.checked).map(([id]) => id), maxClassification: data.value,
        maxRetentionDays: retention.value === "" ? null : Number(retention.value),
        monthlyBudgetMicros: Math.round(Number(budget.value) * 1e6), maxRequestMicros: Math.round(Number(perRequest.value) * 1e6) });
      say("AI settings saved");
      await openAi();
    }) },
      onRow, autoRow, providers.map(([, row]) => row),
      h("label", { for: "budget" }, "Monthly budget (US dollars)"), budget,
      h("label", { for: "per-request" }, "Most one request may cost (US dollars)"), perRequest,
      h("label", { for: "data" }, "Most sensitive data a model may receive"), data,
      h("label", { for: "keep" }, "Longest a provider may keep content, in days (empty for no limit)"), retention,
      h("p", null, h("button", null, "Save AI settings"))),
  );
}

// ---- identity sources ---------------------------------------------------------------------------------------------------------
async function openSources() {
  const found = await api("/api/sources");
  const system = h("select", { id: "system" }, [["connection", "Inbound connection"], ["provider", "Provider"], ["manual", "Manual entry"]]
    .map(([v, label]) => h("option", { value: v }, label)));
  const account = h("input", { id: "account", required: true, maxlength: "200", autocomplete: "off", spellcheck: "false", size: "42" });
  const label = h("input", { id: "label", required: true, maxlength: "100", autocomplete: "off" });
  const authoritative = h("input", { type: "checkbox" });
  show(
    h("h2", null, "Where customer details come from"),
    h("p", null, "Messages from a source that is not registered are not linked to any customer."),
    table(["Name", "Type", "Account", "Trust"], found.map((s) => [s.label, s.system, s.account,
      s.revokedAt ? "Revoked" : s.authoritative ? "Authoritative" : "Not authoritative"]), "No sources are registered."),
    h("h3", null, "Register a source"),
    h("form", { onsubmit: run(async () => {
      if (authoritative.checked && !window.confirm("Believe this source's own identifiers, and let it create customers?")) return;
      await api("/api/sources", { system: system.value, account: account.value, label: label.value, authoritative: authoritative.checked });
      await openSources();
      say("Source registered. It applies to messages that arrive from now on.");
    }) },
      h("label", { for: "system" }, "Type"), system,
      h("label", { for: "account" }, "Account (for an inbound connection, its connection ID)"), account,
      h("label", { for: "label" }, "Name"), label,
      h("label", { class: "choice" }, authoritative, " Authoritative: its own identifiers can be believed"),
      h("p", null, h("button", null, "Register source"))),
  );
}

// ---- retention ----------------------------------------------------------------------------------------------------------------
async function openRetention() {
  const { days } = await api("/api/retention");
  const input = h("input", { id: "days", type: "number", min: "30", max: "3650", value: days ?? "" });
  show(
    h("h2", null, "How long inactive customers are kept"),
    h("p", null, days ? `Customers with no activity for ${days} days are erased automatically.` : "Nothing is erased automatically."),
    h("p", { class: "empty" }, "Erasure cannot be undone. A customer with a message under legal hold is kept."),
    h("form", { onsubmit: run(async () => {
      const next = input.value === "" ? null : Number(input.value);
      if (next !== null && !window.confirm(`Erase customers inactive for ${next} days, starting with the next sweep?`)) return;
      await api("/api/retention", { days: next });
      say("Retention saved");
      await openRetention();
    }) }, h("label", { for: "days" }, "Days without activity (leave empty to keep everything)"), input, " ", h("button", null, "Save retention")),
  );
}

$("tenant").value = localStorage.getItem("mr-tenant") || "";
$("workspace").addEventListener("submit", run(async () => {
  token = null;
  await listRecords();
  localStorage.setItem("mr-tenant", $("tenant").value.trim());
}));
$("search").addEventListener("submit", run(listRecords));
$("signout").addEventListener("click", run(async () => {
  await fetch("/auth/logout", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
  token = null;
  $("list").replaceChildren();
  show(h("p", { class: "empty" }, "You are signed out."));
}));
$("show-records").addEventListener("click", run(listRecords));
$("show-duplicates").addEventListener("click", run(listDuplicates));
$("show-retention").addEventListener("click", run(openRetention));
$("show-ai").addEventListener("click", run(openAi));
$("show-sources").addEventListener("click", run(openSources));
if ($("tenant").value) run(listRecords)();
