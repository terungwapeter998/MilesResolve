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
// Names people chose for themselves, loaded by the workspace screens. The short ID always follows, since a name is not proof.
const names = new Map();
const who = (id) => (!id ? "" : names.has(id) ? `${names.get(id)} (${short(id)})` : short(id));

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
  const create = (kind, label) => item(label, "Record by hand", async () => {
    if (!window.confirm(`Create a new ${kind} record?`)) return;
    const { id } = await api("/api/customers", { kind });
    await listRecords();
    await openRecord(id);
  });
  $("list").replaceChildren(create("individual", "New person"), create("organisation", "New organisation"), ...found.map((c) => item(c.name || c.identifier || `Record ${short(c.id)}`,
    `${c.kind}${c.state === "merged" ? ", merged" : ""} · ${c.identifier || short(c.id)}`, () => openRecord(c.id))),
    ...(found.length ? [] : [nothing("No record matches. Search needs the whole address, number or ID.")]));
}
async function listDuplicates() {
  const found = await api("/api/duplicates");
  $("list").replaceChildren(item("Look for duplicates", "Checks existing records for shared addresses and numbers", async () => {
    const { found: added } = await api("/api/duplicates/scan", {});
    await listDuplicates();
    say(`${added} new pair(s) to review.`);
  }), ...found.map((d) => item(`${short(d.customerA)} and ${short(d.customerB)}`,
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
  const moves = await api(`/api/customers/${current}/reassignments`).catch(() => []);
  const sources = await api("/api/manual-sources").catch(() => []);
  const name = [...new Set(c.facts.filter((f) => f.attribute === "display_name").map((f) => f.value))].sort().join(" / ");
  show(
    h("h2", null, name || `Record ${short(current)}`),
    h("p", { class: "tag" }, `${c.customer.kind} · ${current}${current !== id ? " · you opened a record that was merged into this one" : ""}`),
    c.conflicts.length ? h("p", { class: "verdict clash" }, `Sources disagree about: ${c.conflicts.join(", ")}`) : null,
    c.missing.length ? h("p", null, `Not known: ${c.missing.join(", ")}`) : null,
    c.restricted.length ? h("p", null, `Withheld: ${c.restricted.join(", ")}`) : null,
    h("div", { class: "actions" },
      h("button", { type: "button", onclick: run(() => openRecord(id, !sensitive)) }, sensitive ? "Hide full details" : "Show full details"),
      h("button", { type: "button", onclick: run(() => download(current)) }, "Export data"),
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
    table(["Relation", "Person", "Organisation", "Status", ""], c.relationships.map((r) => [r.relation.replaceAll("_", " "),
      short(r.personId), short(r.organisationId), r.verification, h("button", { type: "button", onclick: run(async () => {
        if (!window.confirm("End this relationship?")) return;
        await api(`/api/relationships/${r.id}/end`, {});
        await openRecord(id);
      }) }, "End")]), "No relationships."),
    h("h3", null, "Record by hand"),
    sources.length ? manualForms(c.customer, sources, id)
      : h("p", { class: "empty" }, "Register a source of type Manual entry under Sources first."),
    h("h3", null, "Recent messages"),
    table(["Message", "Linked", "Ask AI"], c.interactions.map((x) => [
      h("button", { type: "button", onclick: run(() => openMessage(x.receiptId)) }, `Read ${short(x.receiptId)}`), when(x.linkedAt),
      askButtons(x.receiptId)]), "No messages are linked."),
    moves.length ? h("h3", null, "Items moved after a reversed merge") : null,
    moves.length ? table(["When", "What", "Reason", ""], moves.map((r) => [when(r.at),
      `${r.items} item(s) from ${short(r.survivorId)} to ${short(r.sourceId)}${r.undone ? ", undone" : ""}`, r.reason,
      r.undone ? "" : h("button", { type: "button", onclick: run(async () => {
        const reason = await ask("Undo this move?", "The items go back to the record they were moved from.", "Undo move");
        if (reason === null) return;
        await api(`/api/reassignments/${r.id}/undo`, { reason });
        await openRecord(id);
        say("Move undone");
      }) }, "Undo")]), "") : null,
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

const askButtons = (receiptId) => [["triage", "Triage"], ["reply_draft", "Draft reply"], ["interpret", "Interpret"],
  ["cited_reply", "Draft from knowledge"], ["agent_reply", "Prepare with agent"]].map(([task, label]) =>
  h("button", { type: "button", onclick: run(async () => {
    const { id } = await api("/api/ai/tasks", { task, receiptId });
    say(id ? "Queued. The result appears when the worker has run." : "Already asked for this message.");
  }) }, label));

// ---- recording by hand ---------------------------------------------------------------------------------------------------------
function manualForms(customer, sources, id) {
  const select = (values) => h("select", null, values.map(([v, label]) => h("option", { value: v }, label ?? v.replaceAll("_", " "))));
  const source = select(sources.map((s) => [s.id, s.label]));
  const input = (label, max) => h("input", { required: true, maxlength: max, autocomplete: "off", "aria-label": label, placeholder: label });
  const save = (send) => run(async () => { await send(); await openRecord(id); say("Recorded, not verified"); });
  const kind = select([["email"], ["phone"], ["external", "provider ID"]]), value = input("Identifier", "320");
  const attribute = select([["display_name"], ["preferred_language"], ["company_name"], ["postal_address"], ["date_of_birth"]]);
  const fact = input("Value", "500"), replace = h("input", { type: "checkbox" });
  const relation = select([["authorised_contact"], ["billing_contact"], ["shipping_contact"], ["representative"], ["owner"]]);
  const organisation = customer.kind === "organisation";
  const other = input(organisation ? "Person's record ID" : "Organisation's record ID", "36");
  return h("div", null,
    h("label", null, "Source ", source),
    h("form", { onsubmit: save(() => api(`/api/customers/${customer.id}/identifiers`,
      { kind: kind.value, value: value.value, sourceId: source.value })) }, kind, " ", value, " ", h("button", null, "Add identifier")),
    h("form", { onsubmit: save(() => api(`/api/customers/${customer.id}/facts`,
      { attribute: attribute.value, value: fact.value, sourceId: source.value, replace: replace.checked })) },
      attribute, " ", fact, " ", h("label", { class: "choice" }, replace, " Replaces what this source said before"),
      " ", h("button", null, "Add fact")),
    h("form", { onsubmit: save(() => api("/api/relationships", { relation: relation.value, sourceId: source.value,
      personId: organisation ? other.value.trim() : customer.id, organisationId: organisation ? customer.id : other.value.trim() })) },
      relation, " ", other, " ", h("button", null, "Add relationship")));
}

async function download(id) {
  if (!window.confirm("Download everything held about this customer, unmasked? The export is recorded.")) return;
  const data = await api(`/api/customers/${id}/export`);
  for (let next = data.nextPage; next !== null;) {
    const more = await api(`/api/customers/${id}/export?page=${next}`);
    for (const key of ["messages", "proposals", "interpretations", "summaries", "suggestions"]) data[key].push(...more[key]);
    next = more.nextPage;
  }
  delete data.nextPage;
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
  h("a", { href: url, download: `customer-${id}.json` }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  say("Exported");
}

// ---- messages ------------------------------------------------------------------------------------------------------------------
async function listMessages(filter = "all", before = null) {
  const found = await api(`/api/messages?filter=${filter}${before ? `&before=${encodeURIComponent(before)}` : ""}`);
  const pick = (value, label) => item(label, value === filter ? "Shown now" : "", () => listMessages(value));
  $("list").replaceChildren(pick("all", "All messages"), pick("unlinked", "Without a customer"), pick("quarantined", "Quarantined"),
    ...found.messages.map((m) => item(`${m.connection} · ${short(m.id)}`,
      `${when(m.receivedAt)} · ${m.status === "quarantined" ? "quarantined" : m.customerId ? "linked" : "no customer"}${m.hasBody ? "" : " · content erased"}`,
      () => openMessage(m.id))),
    ...(found.messages.length ? [] : [nothing("No messages here.")]),
    ...(found.next ? [item("Older messages", "", () => listMessages(filter, found.next))] : []));
}

async function openMessage(id) {
  const { message: m, sender, customerId, text } = await api(`/api/messages/${id}`);
  const readings = m.status === "accepted" ? await api(`/api/receipts/${id}/interpretations`).catch(() => []) : [];
  const customer = h("input", { required: true, maxlength: "36", autocomplete: "off", size: "42", "aria-label": "Customer ID" });
  const linked = async (message) => { await openMessage(id); say(message); };
  const create = (kind, label) => h("button", { type: "button", onclick: run(async () => {
    if (!window.confirm(`Create a new ${kind} and link this message to it? A link changes only by merging records.`)) return;
    await api(`/api/messages/${id}/customer`, { kind });
    await linked("Created and linked");
  }) }, label);
  const shown = (v) => (v !== null && typeof v === "object" ? JSON.stringify(v) : String(v ?? ""));
  show(
    h("h2", null, `Message ${short(id)}`),
    h("p", { class: "tag" }, `${m.connection} (${m.channel}) · ${when(m.receivedAt)} · ${m.status}${m.reason ? `: ${m.reason}` : ""}`),
    sender ? h("p", null, `Says it is from: ${[sender.name, sender.email, sender.phone, sender.externalId].filter(Boolean).join(" · ")}`) : null,
    text === null ? h("p", { class: "empty" }, "There is no readable text: it is erased, quarantined or in a form that is not read.")
      : h("pre", { class: "document" }, text),
    h("div", { class: "actions" },
      customerId ? h("button", { type: "button", onclick: run(() => openRecord(customerId)) }, "Open customer") : null,
      h("button", { type: "button", onclick: run(() => openMessageTrace(m.correlationId)) }, "Trace")),
    m.status === "accepted" ? h("h3", null, "Ask AI") : null,
    m.status === "accepted" ? h("div", { class: "actions" }, askButtons(id)) : null,
    readings.length ? h("h3", null, "Interpretations") : null,
    ...readings.map((r) => h("section", null,
      h("h4", null, `Generation ${r.generation}${r.current ? "" : " (older)"}: ${r.status}`),
      table(["Field", "Value"], Object.entries((r.correction?.result ?? r.result) || {}).map(([k, v]) => [k, shown(v)]), "Nothing."))),
    customerId ? null : h("h3", null, "Who is this?"),
    customerId ? null : h("form", { onsubmit: run(async () => {
      if (!window.confirm("Link this message to that record? A link changes only by merging records.")) return;
      await api(`/api/messages/${id}/link`, { customerId: customer.value.trim() });
      await linked("Linked");
    }) }, h("label", null, "Customer record ID (find it under Records)"), customer, " ", h("button", null, "Link")),
    customerId ? null : h("div", { class: "actions" }, create("individual", "Link to a new person"), create("organisation", "Link to a new organisation")),
  );
}

async function openMessageTrace(correlationId) {
  const found = await api(`/api/trace/${correlationId}`);
  show(
    h("h2", null, "Trace"),
    h("p", { class: "tag" }, `correlation ${correlationId}`),
    table(["When", "Event", "Consumer", "State", "Attempts", "Last error"], found.map((e) => [when(e.recordedAt), e.type,
      e.consumer ?? "", e.state ?? "", e.attempts ?? "", e.lastError ?? ""]), "Nothing was published for this message."),
  );
}

// ---- messages the rules would not link on their own -----------------------------------------------------------------------------
async function listUncertain() {
  const found = await api("/api/identity/uncertain");
  $("list").replaceChildren(...found.map((d) => item(`Message ${short(d.receiptId)}`,
    `${d.outcome.replaceAll("_", " ").toLowerCase()}${d.candidates.length ? ` · ${d.candidates.length} possible record(s)` : ""}`,
    async () => {
      await openMessage(d.receiptId);
      $("view").append(h("h3", null, "Possible records"),
        h("p", null, d.reasons.join(", ").replaceAll("_", " ")),
        ...(d.candidates.length ? d.candidates.map((id) => h("p", null, `${id} `,
          h("button", { type: "button", onclick: run(() => openRecord(id)) }, "Look"), " ",
          h("button", { type: "button", onclick: run(async () => {
            if (!window.confirm(`Link this message to ${short(id)}? A link changes only by merging records.`)) return;
            await api(`/api/messages/${d.receiptId}/link`, { customerId: id });
            await listUncertain();
            await openMessage(d.receiptId);
            say("Linked");
          }) }, "Link"))) : [h("p", { class: "empty" }, "None found.")]));
    })), ...(found.length ? [] : [nothing("No message is waiting for a decision.")]));
}

// ---- inbound connections -----------------------------------------------------------------------------------------------------
async function openConnections() {
  const found = await api("/api/connections");
  const number = (value, max, label) => h("input", { type: "number", required: true, min: "1", max, value, "aria-label": label });
  const channel = h("select", null, h("option", { value: "webhook" }, "Webhook"), h("option", { value: "email" }, "Email"),
    h("option", { value: "webchat" }, "Web chat (the secret name is not used)"), h("option", { value: "sms" }, "SMS gateway"),
    h("option", { value: "voice" }, "Voice (call transcripts)"), h("option", { value: "social" }, "Social gateway"));
  const label = h("input", { id: "conn-label", required: true, maxlength: "80", autocomplete: "off" });
  const secret = h("input", { id: "conn-secret", required: true, maxlength: "64", pattern: "[A-Za-z0-9_\\-]+", autocomplete: "off" });
  const rate = number("", "60000", "Messages per minute"), keep = number("", "3650", "Days content is kept");
  const row = (c) => {
    const name = h("input", { value: c.label, maxlength: "80", "aria-label": "Name" });
    const perMinute = number(c.maxPerMinute, "60000", "Messages per minute"), days = number(c.retentionDays, "3650", "Days content is kept");
    if (c.state !== "active") return [c.label, c.channel, c.id, c.maxPerMinute, c.retentionDays, "Revoked"];
    return [name, c.channel, c.id, perMinute, days, [
      h("button", { type: "button", onclick: run(async () => {
        if (Number(days.value) < c.retentionDays && !window.confirm("Shorter retention erases older message content at the next sweep. Continue?")) return;
        await api(`/api/connections/${c.id}`, { label: name.value, maxPerMinute: Number(perMinute.value), retentionDays: Number(days.value) });
        await openConnections();
        say("Saved");
      }) }, "Save"),
      h("button", { type: "button", class: "danger", onclick: run(async () => {
        if (!window.confirm(`Revoke ${c.label}? What it sends is refused from now on. This cannot be undone.`)) return;
        await api(`/api/connections/${c.id}/revoke`, {});
        await openConnections();
        say("Revoked");
      }) }, "Revoke")]];
  };
  show(
    h("h2", null, "Inbound connections"),
    table(["Name", "Type", "Connection ID", "Per minute", "Days kept", ""], found.map(row), "No connections yet."),
    h("h3", null, "New connection"),
    h("form", { onsubmit: run(async () => {
      const made = await api("/api/connections", { channel: channel.value, label: label.value, secretName: secret.value,
        maxPerMinute: Number(rate.value), retentionDays: Number(keep.value) });
      await openConnections();
      say(`Created. Whoever runs the platform must put its secret in the file connections/${made.secretRef}.`);
    }) },
      h("label", null, "Type"), channel,
      h("label", { for: "conn-label" }, "Name"), label,
      h("label", { for: "conn-secret" }, "Secret name"), secret,
      h("label", null, "Most messages per minute"), rate,
      h("label", null, "Days message content is kept"), keep,
      h("p", null, h("button", null, "Create connection"))),
  );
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
  const runs = await api("/api/agent/runs");
  const handoffs = await api("/api/agent/handoffs");
  const limits = await api("/api/agent/policy");
  const agentOn = h("input", { type: "checkbox" });
  agentOn.checked = limits.enabled;
  const toolBoxes = ["customer.context.read", "case.history.read", "knowledge.search", "reply.propose"].map((id) => {
    const input = h("input", { type: "checkbox" });
    input.checked = limits.disabledTools.includes(id);
    return [id, input];
  });
  const atOnce = h("input", { id: "at-once", type: "number", min: "1", max: "10", value: limits.maxConcurrent });
  const perHour = h("input", { id: "per-hour", type: "number", min: "0", max: "500", value: limits.maxRunsPerHour });
  const dueIn = h("input", { id: "due-in", type: "number", min: "1", value: limits.handoffDueMinutes ?? "" });
  const claim = (id) => run(async () => { await api(`/api/agent/handoffs/${id}/claim`, {}); await openAi(); });
  const resolve = (id) => run(async () => {
    const reason = await ask("Close this handoff", "Say what you did about this message.", "Close");
    if (reason === null) return;
    await api(`/api/agent/handoffs/${id}/resolve`, { reason });
    await openAi();
  });
  const cancel = (id) => run(async () => { await api(`/api/agent/runs/${id}/cancel`, {}); say("Asked to stop"); await openAi(); });
  const going = ["received", "planning", "executing", "composing"];
  const [pauseRow, pauseInput] = (() => {
    const input = h("input", { type: "checkbox", checked: !!limits.pauseAllowed });
    return [h("label", { class: "choice" }, input, " Allow a run to be paused and resumed"), input];
  })();
  const act = (id, what, done) => h("button", { type: "button",
    onclick: run(async () => { await api(`/api/agent/runs/${id}/${what}`, {}); say(done); await openAi(); }) },
    what === "pause" ? "Pause" : what === "resume" ? "Resume" : "Stop");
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
  const perDayInput = h("input", { id: "per-day", type: "number", min: "0", value: p.maxRequestsPerDay ?? "" });
  const citedInput = h("input", { type: "checkbox" });
  const interpretInput = h("input", { type: "checkbox" });
  interpretInput.checked = !!p.automaticInterpretation;
  citedInput.checked = !!p.automaticCitedReply;
  const [mediaRow, mediaInput] = box("Send pictures and recordings (needs sensitive data and a model that takes them)", !!p.mediaInput);
  const [cacheRow, cacheInput] = box("Keep answers and reuse them for identical input", !!p.responseCache);
  const [summaryRow, summaryInput] = box("Allow a model to summarise a conversation", !!p.conversationSummaries);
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
      h("h4", null, x.kind === "triage" ? "Triage" : x.kind === "cited_reply" ? "Reply drafted from knowledge" : x.kind === "agent_reply" ? "Reply prepared by the agent" : "Draft reply", h("span", { class: "tag" }, `message ${short(x.receiptId)}`)),
      x.payload.asksCustomer ? h("p", null, "This asks the customer a question. It does not answer yet.") : null,
      x.risk === "high" ? h("p", { class: "verdict clash" }, `Needs an administrator: ${x.riskReasons.join(", ")}`) : null,
      table(["Field", "Proposed"], Object.entries(x.payload).map(([k, v]) => [k, k === "citations"
        ? v.map((c) => h("div", null, `${c.title}, version ${c.number} (${c.label})`)) : String(v)]), ""),
      h("button", { type: "button", onclick: run(decide(x, true)) }, "Approve"), " ",
      h("button", { type: "button", onclick: run(decide(x, false)) }, "Reject"))) : h("p", { class: "empty" }, "Nothing is waiting."),
    h("h3", null, "Agent runs"),
    table(["Message", "State", "Why", "Tools used", "When", ""], runs.map((r) => [short(r.receiptId), r.state, r.reason,
      r.steps.map((s) => `${s.tool}: ${s.outcome ?? "running"}`).join(", "), when(r.createdAt),
      going.includes(r.state) && !r.cancelRequested ? [h("button", { type: "button", onclick: cancel(r.id) }, "Stop"),
        limits.pauseAllowed && !r.pauseRequested ? [" ", act(r.id, "pause", "Asked to pause")] : null]
        : r.state === "paused" ? [act(r.id, "resume", "Queued again. It reads and drafts afresh."), " ", act(r.id, "cancel", "Stopped")] : ""]),
      "No agent runs yet."),
    h("h3", null, "Handed to a person"),
    table(["Message", "Why", "Run ended as", "Since", "Due", ""], handoffs.map((x) => [short(x.receiptId), x.reason, x.runState, when(x.createdAt),
      x.dueAt ? `${when(x.dueAt)}${x.overdue ? " (overdue)" : ""}${x.assignedToMe ? ", yours" : ""}` : x.assignedToMe ? "Yours" : "",
      x.state === "open" ? h("button", { type: "button", onclick: claim(x.id) }, "Take it")
        : h("button", { type: "button", onclick: resolve(x.id) }, x.mine ? "Close" : "Close (someone else has it)")]), "Nothing is waiting."),
    h("h3", null, "Agent limits"),
    h("form", { onsubmit: run(async () => {
      await api("/api/agent/policy", { enabled: agentOn.checked,
        disabledTools: toolBoxes.filter(([, input]) => input.checked).map(([id]) => id),
        maxConcurrent: Number(atOnce.value), maxRunsPerHour: Number(perHour.value),
        handoffDueMinutes: dueIn.value === "" ? null : Number(dueIn.value), pauseAllowed: pauseInput.checked });
      say("Agent limits saved");
      await openAi();
    }) },
      h("label", { class: "choice" }, agentOn, " Allow agent runs"),
      toolBoxes.map(([id, input]) => h("label", { class: "choice" }, input, ` Switch off ${id}`)),
      h("label", { for: "at-once" }, "Runs at the same time"), atOnce,
      h("label", { for: "per-hour" }, "Runs started per hour"), perHour,
      h("label", { for: "due-in" }, "Minutes to work a handoff (blank: no due time)"), dueIn, pauseRow,
      h("p", null, h("button", null, "Save agent limits"))),
    h("h3", null, "Spend this month"),
    table(["Model", "Requests", "Failed", "Calculated cost", "Estimated", "Average ms"],
      a.usage.map((u) => [u.model, u.requests, u.failed, dollars(u.costMicros), u.estimated, u.averageMs ?? ""]), "No requests this month."),
    h("h3", null, "Recent work"),
    table(["Task", "Status", "Result", "When", ""], a.tasks.map((t) => [t.task, t.status, t.outcome ?? "", when(t.createdAt),
      t.status === "queued" ? h("button", { type: "button", onclick: run(async () => {
        await api(`/api/ai/tasks/${t.id}/cancel`, {}); say("Cancelled"); await openAi(); }) }, "Cancel") : ""]), "No AI work yet."),
    h("p", { class: a.ledger.intact ? "empty" : "verdict clash" },
      a.ledger.intact ? "The AI record is intact." : `The AI record was altered at entry ${a.ledger.brokenAt}.`),
    h("h3", null, "Settings"),
    h("form", { onsubmit: run(async () => {
      await api("/api/ai/policy", { enabled: on.checked, automaticTriage: auto.checked, automaticCitedReply: citedInput.checked,
        automaticInterpretation: interpretInput.checked,
        providers: providers.filter(([, , input]) => input.checked).map(([id]) => id), maxClassification: data.value,
        maxRetentionDays: retention.value === "" ? null : Number(retention.value),
        monthlyBudgetMicros: Math.round(Number(budget.value) * 1e6), maxRequestMicros: Math.round(Number(perRequest.value) * 1e6),
        maxRequestsPerDay: perDayInput.value === "" ? null : Number(perDayInput.value), mediaInput: mediaInput.checked,
        responseCache: cacheInput.checked, conversationSummaries: summaryInput.checked });
      say("AI settings saved");
      await openAi();
    }) },
      h("label", { for: "per-day" }, "Most model requests in a day (blank for no limit)"), perDayInput,
      onRow, autoRow, h("label", { class: "choice" }, interpretInput, " Interpret each new message automatically"), h("label", { class: "choice" }, citedInput, " Draft a reply from published knowledge for each new message"), providers.map(([, row]) => row),
      h("label", { for: "budget" }, "Monthly budget (US dollars)"), budget,
      h("label", { for: "per-request" }, "Most one request may cost (US dollars)"), perRequest,
      h("label", { for: "data" }, "Most sensitive data a model may receive"), data,
      h("label", { for: "keep" }, "Longest a provider may keep content, in days (empty for no limit)"), retention,
      mediaRow, cacheRow, summaryRow,
      h("p", null, h("button", null, "Save AI settings"))),
  );
}

// ---- agents: what is running, what went wrong, and one run's records -------------------------------------------------------
const seconds = (ms) => (ms == null ? "" : `${(ms / 1000).toFixed(1)} s`);
async function openTrace(id) {
  const t = await api(`/api/agent/runs/${id}/trace`);
  show(
    h("h2", null, `Agent run ${short(id)}`),
    h("p", { class: "tag" }, `${t.run.agent} version ${t.run.agentVersion} · message ${short(t.run.receiptId)} · correlation ${t.task.correlationId}`),
    h("p", null, `${t.run.state}${t.run.reason ? `: ${t.run.reason}` : ""}. Task ${t.task.status}${t.task.outcome ? `: ${t.task.outcome}` : ""}.`),
    h("h3", null, "Model requests"),
    table(["When", "Model", "Result", "Tokens in and out", "Cost", "Took"], t.attempts.map((a) => [when(a.startedAt), a.model,
      a.outcome ?? "waiting", `${a.inputTokens ?? "?"} / ${a.outputTokens ?? "?"}${a.estimated ? " (estimated)" : ""}`,
      dollars(a.costMicros), seconds(a.latencyMs)]), "No model was asked."),
    h("h3", null, "Tools"),
    table(["Step", "Tool", "Result", "Why", "Started", "Took"], t.steps.map((s) => [s.step + 1, `${s.tool} v${s.toolVersion}`,
      s.outcome ?? "running", s.reason ?? "", when(s.startedAt),
      s.finishedAt ? seconds(new Date(s.finishedAt) - new Date(s.startedAt)) : ""]), "No tool ran."),
    h("h3", null, "Result"),
    h("p", null, t.draft ? `A draft is ${t.draft.state}. Nothing has been sent.` : "No draft was made."),
    t.sources.length ? h("p", null, `It read ${t.sources.length} published document version(s).`) : null,
    t.handoff ? h("p", null, `Handoff ${t.handoff.state}${t.handoff.resolution ? `: ${t.handoff.resolution}` : ""}.`) : null,
    h("p", null, h("button", { type: "button", onclick: run(openAgents) }, "Back to agents")),
  );
}

async function openAgents() {
  const [o, runs] = [await api("/api/agent/operations"), await api("/api/agent/runs")];
  const look = (id) => h("button", { type: "button", onclick: run(() => openTrace(id)) }, "Look");
  show(
    h("h2", null, "Agents"),
    o.stuck.length ? h("p", { class: "verdict clash" }, `${o.stuck.length} run(s) have not moved for ten minutes.`) : null,
    h("h3", null, "Last 24 hours"),
    table(["State", "Runs", "Average time"], o.byState.map((x) => [x.state, x.runs, seconds(x.averageMs)]), "No runs."),
    h("h3", null, "Why runs did not finish, last 7 days"),
    table(["Ended as", "Why", "Runs"], o.reasons.map((x) => [x.state, x.reason, x.runs]), "Nothing."),
    h("h3", null, "Tools, last 7 days"),
    table(["Tool", "Result", "Calls", "Average time"], o.tools.map((x) => [x.tool, x.outcome, x.calls, seconds(x.averageMs)]), "No tool ran."),
    h("h3", null, "Waiting for a person"),
    table(["State", "Count", "Oldest"], o.handoffs.map((x) => [x.state, x.n, when(x.oldest)]), "Nothing."),
    h("h3", null, "Recent runs"),
    table(["Message", "State", "Why", "When", ""], runs.map((r) => [short(r.receiptId), r.state, r.reason, when(r.createdAt), look(r.id)]), "No runs."),
    h("h3", null, "Agent definitions"),
    h("p", { class: "empty" }, "Definitions apply to every workspace. The platform operator changes them with the admin tool."),
    table(["Agent", "Version", "State", "Tools", "Steps", "Time limit", "Why"], o.agents.map((a) =>
      [a.agent, a.version, a.state, a.tools.join(", "), a.maxSteps, seconds(a.durationMs), a.reason]), "None."),
    h("h3", null, "Earlier versions"),
    table(["Agent", "Version", "Tools", "Steps", "Time limit", "Why", "When"], o.versions.map((v) =>
      [v.agent, v.version, v.tools.join(", "), v.maxSteps, seconds(v.durationMs), v.reason, when(v.createdAt)]), "None."),
    h("h3", null, "Tools blocked on the platform"),
    table(["Tool", "State", "Why"], o.blocked.map((b) => [b.tool, b.retired ? "retired" : "blocked", b.reason]), "None."),
  );
}

// ---- sending: an approved draft goes out only after a second person approves it ---------------------------------------------
async function openSending() {
  const [{ actions, sendable }, policy] = [await api("/api/actions"), await api("/api/actions/policy")];
  const change = (path, title, note, button, body) => async () => {
    const reason = await ask(title, note, button);
    if (reason === null) return;
    await api(path, { ...body, reason });
    await openSending();
  };
  const act = (a, verb, label, note, body) =>
    h("button", { type: "button", onclick: run(change(`/api/actions/${a.id}/${verb}`, label, note, label, body)) }, label);
  const buttons = (a) => {
    if (a.state === "awaiting_approval") {
      return [act(a, "approve", "Approve", `This exact text goes to ${a.url}:\n\n${a.text}`, { contentSha256: a.contentSha256 }),
        act(a, "reject", "Reject", "Say why it should not be sent.", {}),
        h("button", { type: "button", onclick: run(async () => { await api(`/api/actions/${a.id}/cancel`, {}); await openSending(); }) }, "Cancel")];
    }
    if (a.state === "approved") return [act(a, "revoke", "Revoke", "Withdraw the approval before it is sent.", {})];
    if (a.state === "unknown") {
      return [act(a, "reconcile", "It was sent", "Say how you checked with the receiving system.", { wasSent: true }),
        act(a, "reconcile", "It was not sent", "Say how you checked with the receiving system.", { wasSent: false })];
    }
    return [];
  };
  const enabled = h("input", { type: "checkbox", checked: policy.current?.enabled ?? false });
  const highRisk = h("input", { type: "checkbox", checked: policy.current?.allowHighRisk ?? false });
  const perDay = h("input", { type: "number", min: 0, max: 10000, value: policy.current?.maxPerDay ?? 0 });
  show(
    h("h2", null, "Sending"),
    h("p", null, policy.platform?.state === "ACTIVE" ? "Sending is available on this platform." : "Sending is switched off on this platform."),
    h("h3", null, "This workspace's rules"),
    h("p", { class: "tag" }, policy.current ? `Version ${policy.current.version}: ${policy.current.reason}` : "No rules yet, so nothing can be sent."),
    h("label", null, enabled, " Allow sending"),
    h("label", null, highRisk, " Allow drafts marked high risk"),
    h("label", null, "Most sends in a day ", perDay),
    h("button", { type: "button", onclick: run(async () => {
      const reason = await ask("Change the sending rules", "A new version replaces the old one. Approvals made under the old one lapse.", "Save");
      if (reason === null) return;
      await api("/api/actions/policy", { enabled: enabled.checked, allowHighRisk: highRisk.checked, maxPerDay: Number(perDay.value), reason });
      await openSending();
    }) }, "Save rules"),
    h("h3", null, "Approved drafts not yet sent"),
    table(["Message", "Risk", "Text", ""], sendable.map((p) => [short(p.receiptId), p.risk, p.text,
      h("button", { type: "button", onclick: run(change("/api/actions", "Ask to send",
        "Another person must approve before it goes.", "Ask", { proposalId: p.id })) }, "Ask to send")]), "Nothing."),
    h("h3", null, "Sends"),
    table(["Asked", "State", "Why", "Text", ""], actions.map((a) => [when(a.createdAt), a.state,
      a.refusals.join(", ") || a.outcomeCode || "", a.text ?? "(erased)", buttons(a)]), "None."),
    h("p", { class: "empty" }, "“Succeeded” means the receiving system accepted it, not that the customer has read it."),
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
    table(["Name", "Type", "Account", "Trust", ""], found.map((s) => [s.label, s.system, s.account,
      s.revokedAt ? "Revoked" : s.authoritative ? "Authoritative" : "Not authoritative",
      s.revokedAt ? "" : h("button", { type: "button", class: "danger", onclick: run(async () => {
        if (!window.confirm(`Revoke ${s.label}? This cannot be undone, and the same account cannot be registered again.`)) return;
        await api(`/api/sources/${s.id}/revoke`, {});
        await openSources();
        say("Source revoked");
      }) }, "Revoke")]), "No sources are registered."),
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

// ---- knowledge ------------------------------------------------------------------------------------------------------------------
const act = (label, work, kind) => h("button", { type: "button", class: kind || false, onclick: run(work) }, label);
const standing = (v) => v.purged ? `${v.state}, text destroyed` : v.current ? "published, in force"
  : v.state === "published" ? "published, not in force" : v.state === "draft" ? "waiting for review" : v.state;

async function decideVersion(id, action, title, text) {
  const reason = await ask(title, text, title);
  if (reason === null) return;
  await api(`/api/knowledge/versions/${id}/${action}`, { reason });
  await openKnowledge();
  say("Saved");
}

async function openVersion(documentTitle, v) {
  const { content } = await api(`/api/knowledge/versions/${v.id}`);
  show(
    h("h2", null, `${documentTitle}, version ${v.number}`),
    h("p", { class: "tag" }, `${standing(v)}, ${v.audience === "customer" ? "may be used in replies to customers" : "internal only"}, ` +
      `from ${when(v.effectiveFrom)}${v.effectiveUntil ? ` until ${when(v.effectiveUntil)}` : ""}`),
    content === null ? h("p", { class: "empty" }, "The text of this version has been destroyed.") : h("pre", { class: "document" }, content),
    h("div", { class: "actions" },
      v.state === "draft" && !v.mine && act("Publish", async () => {
        if (!window.confirm("Publish this version? Staff will be able to find it.")) return;
        await api(`/api/knowledge/versions/${v.id}/publish`, {});
        await openKnowledge();
        say("Published");
      }, "primary"),
      v.state === "draft" && act("Reject", () => decideVersion(v.id, "reject", "Reject", "This version will never be published.")),
      v.state === "published" && act("Withdraw", () => decideVersion(v.id, "withdraw", "Withdraw",
        "It stops being served at once. No earlier version takes its place."), "danger"),
      (v.state === "withdrawn" || v.state === "rejected") && !v.purged && act("Destroy the text", async () => {
        if (!window.confirm("Destroy this version's text? This cannot be undone.")) return;
        await api(`/api/knowledge/versions/${v.id}/purge`, {});
        await openKnowledge();
        say("Text destroyed");
      }, "danger"),
      act("Back to knowledge", openKnowledge)),
    v.state === "draft" && v.mine && h("p", { class: "empty" }, "You submitted this version, so someone else must publish it."),
  );
}

function newVersion(documentId, title) {
  const content = h("textarea", { id: "content", rows: "16", required: true, maxlength: "200000" });
  const audience = h("select", { id: "audience" }, h("option", { value: "internal" }, "Internal only"),
    h("option", { value: "customer" }, "May be used in replies to customers"));
  const from = h("input", { id: "from", type: "datetime-local" });
  const until = h("input", { id: "until", type: "datetime-local" });
  // A web page, Word or PDF file is sent as it is, and the server reads the words out of it.
  let upload = null;
  const file = h("input", { id: "file", type: "file", accept: ".txt,.md,.html,.htm,.docx,.pdf",
    onchange: run(async () => {
      const chosen = file.files[0], kind = /\.(html?|docx|pdf)$/i.exec(chosen?.name ?? "")?.[1].toLowerCase();
      upload = null; content.disabled = false;
      if (!chosen) return;
      if (!kind) { content.value = await chosen.text(); return; }
      if (chosen.size > 5_900_000) { file.value = ""; throw new Error("Choose a file under 5.9 MB."); }
      const url = await new Promise((done, failed) => {
        const reader = new FileReader();
        reader.onload = () => done(reader.result); reader.onerror = () => failed(new Error("The file could not be read."));
        reader.readAsDataURL(chosen);
      });
      upload = { format: kind === "htm" ? "html" : kind, content: url.slice(url.indexOf(",") + 1) };
      content.value = ""; content.disabled = true;
      say("The text will be read from the file. Check it on the next screen before anyone publishes it.");
    }) });
  show(
    h("h2", null, `New version of ${title}`),
    h("form", { onsubmit: run(async () => {
      await api(`/api/knowledge/documents/${documentId}/versions`, { ...(upload ?? { content: content.value }), audience: audience.value,
        effectiveFrom: (from.value ? new Date(from.value) : new Date()).toISOString(),
        effectiveUntil: until.value ? new Date(until.value).toISOString() : null });
      await openKnowledge();
      say("Submitted. Someone else can now review and publish it.");
    }) },
      h("label", { for: "file" }, "Load a text, Markdown, web page, Word or PDF file (optional)"), file,
      h("label", { for: "content" }, "Text"), content,
      h("label", { for: "audience" }, "Audience"), audience,
      h("label", { for: "from" }, "In force from (empty for now)"), from,
      h("label", { for: "until" }, "In force until (empty for no end)"), until,
      h("p", { class: "actions" }, h("button", { class: "primary" }, "Submit for review"), act("Cancel", openKnowledge))),
  );
}

const CATEGORIES = [["policy", "Policy"], ["procedure", "Procedure"], ["product", "Product information"], ["faq", "Questions and answers"],
  ["other", "Other"]];
const categoryName = (c) => CATEGORIES.find(([v]) => v === c)?.[1] ?? c;
const categoryOptions = () => CATEGORIES.map(([v, label]) => h("option", { value: v }, label));

async function openKnowledge() {
  const { sources, documents } = await api("/api/knowledge");
  const lang = await api("/api/knowledge/languages");
  const chosen = h("select", { id: "languages", multiple: true, size: "6" },
    lang.available.map((name) => h("option", { value: name }, name)));
  for (const option of chosen.options) option.selected = lang.languages.includes(option.value);
  const versions = documents.flatMap((d) => d.versions.map((v) => ({ d, v })));
  const waiting = versions.filter(({ v }) => v.state === "draft");
  const open = ({ d, v }) => act(`Version ${v.number}`, () => openVersion(d.title, v));
  const label = h("input", { id: "source-label", required: true, minlength: "3", maxlength: "120", autocomplete: "off" });
  const title = h("input", { id: "document-title", required: true, maxlength: "200", autocomplete: "off" });
  const from = h("select", { id: "document-source" }, sources.filter((s) => s.state === "active")
    .map((s) => h("option", { value: s.id }, s.label)));
  const query = h("input", { id: "question", required: true, maxlength: "500", autocomplete: "off", size: "42" });
  const purpose = h("select", { id: "purpose" }, h("option", { value: "support" }, "My own work"),
    h("option", { value: "customer_reply" }, "A reply to a customer"));
  const results = h("div", { "aria-live": "polite" });
  const narrow = h("select", { id: "narrow" }, h("option", { value: "" }, "Any kind"), categoryOptions());
  const category = h("select", { id: "category" }, categoryOptions());
  category.value = "other";
  show(
    h("h2", null, "Knowledge"),
    h("form", { onsubmit: run(async () => {
      const found = await api("/api/knowledge/search", { query: query.value, purpose: purpose.value,
        ...(narrow.value ? { category: narrow.value } : {}) });
      const titles = (ids) => ids.map((id) => found.results.find((r) => r.passageId === id)?.title).join(" and ");
      results.replaceChildren(...(found.conflicts ?? []).map((c) => h("p", { class: "verdict clash" },
        `Check before relying on this: ${titles(c.passages)} give different figures (${c.values.join(" and ")} ${c.unit}).`)),
      ...(found.results.length
        ? found.results.map((r) => h("article", null, h("h4", null, r.heading ? `${r.title}: ${r.heading}` : r.title),
          h("p", { class: "tag" }, `${r.sourceLabel}, version ${r.number}`), h("pre", { class: "document" }, r.text)))
        : [h("p", { class: "empty" }, "Nothing published matches those words.")]));
    }) }, h("label", { for: "question" }, "Search published knowledge"), query,
      h("label", { for: "purpose" }, "What it is for"), purpose, h("label", { for: "narrow" }, "Kind of document"), narrow, h("p", null, h("button", null, "Search"))),
    results,
    h("h3", null, "Waiting for review"),
    table(["Document", "Submitted by", "Open"], waiting.map((x) => [x.d.title, x.v.mine ? "You" : "Someone else", open(x)]),
      "Nothing is waiting."),
    h("h3", null, "Documents"),
    table(["Document", "Kind", "Source", "Versions", "Add"], documents.map((d) => [d.title, categoryName(d.category), d.sourceLabel,
      d.versions.length ? d.versions.map((v) => h("div", null, open({ d, v }), h("span", { class: "tag" }, standing(v)))) : "None yet",
      act("New version", () => newVersion(d.id, d.title))]), "No documents yet."),
    h("h3", null, "Add a document"),
    sources.some((s) => s.state === "active") ? h("form", { onsubmit: run(async () => {
      const { id } = await api("/api/knowledge/documents", { sourceId: from.value, title: title.value, category: category.value });
      newVersion(id, title.value);
    }) }, h("label", { for: "document-source" }, "Source"), from, h("label", { for: "document-title" }, "Title"), title, h("label", { for: "category" }, "Kind"), category,
      h("p", null, h("button", null, "Add document"))) : h("p", { class: "empty" }, "Register a source first."),
    h("h3", null, "Sources"),
    table(["Name", "State", "Action"], sources.map((s) => [s.label, s.state, s.state === "active" && act("Revoke", async () => {
      const reason = await ask("Revoke source", "Nothing from this source will be served again.", "Revoke source");
      if (reason === null) return;
      await api(`/api/knowledge/sources/${s.id}/revoke`, { reason });
      await openKnowledge();
    }, "danger")]), "No sources yet."),
    h("form", { onsubmit: run(async () => {
      await api("/api/knowledge/sources", { label: label.value });
      await openKnowledge();
      say("Source registered");
    }) }, h("label", { for: "source-label" }, "New source name"), label, " ", h("button", null, "Register source")),
    h("h3", null, "Languages"),
    h("p", { class: "empty" }, "With languages chosen, search also matches other forms of a word. None chosen matches words as written."),
    h("form", { onsubmit: run(async () => {
      await api("/api/knowledge/languages", { languages: [...chosen.selectedOptions].map((o) => o.value) });
      await openKnowledge();
      say("Languages saved");
    }) }, h("label", { for: "languages" }, "Languages of your documents (up to five)"), chosen, h("p", null, h("button", null, "Save languages"))),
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
$("show-messages").addEventListener("click", run(() => listMessages()));
$("show-identity").addEventListener("click", run(listUncertain));
$("show-connections").addEventListener("click", run(openConnections));
$("show-retention").addEventListener("click", run(openRetention));
$("show-ai").addEventListener("click", run(openAi));
$("show-agents").addEventListener("click", run(openAgents));
$("show-sending").addEventListener("click", run(openSending));
$("show-sources").addEventListener("click", run(openSources));
$("show-knowledge").addEventListener("click", run(openKnowledge));
// an application waiting for an answer opens the consent screen instead (marketplace-views.js)
const consentWaiting = new URLSearchParams(window.location.search).has("authorize") || sessionStorage.getItem("mr-consent");
if ($("tenant").value && !consentWaiting) run(listRecords)();
