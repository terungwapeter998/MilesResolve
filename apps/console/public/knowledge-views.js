"use strict";
// Interpretation review, conversations and knowledge upkeep. Loaded after app.js and uses its helpers (h, show, api, run,
// table, say, when, short). Everything from the server is written as text, never as markup.
(() => {
  const button = (label, work) => h("button", { type: "button", onclick: run(work) }, label);
  const list = (codes) => codes.join(", ") || "none";
  const found = (items, key = "code") => list(items.map((x) => `${x[key]} (${x.start}-${x.end})`));

  async function openReview() {
    const { waiting, choices } = await api("/api/interpretations/review");
    show(
      h("h2", null, "Interpretations waiting for review"),
      table(["Message", "Intents found", "Urgency", "Received", "Open"], waiting.map((x) => [short(x.receiptId),
        list(x.result.intents.map((i) => i.code)), list(x.result.urgencySignals.map((u) => u.kind)), when(x.createdAt),
        button("Review", () => openInterpretation(x.receiptId, choices))]), "Nothing is waiting."),
    );
  }

  async function openInterpretation(receiptId, choices) {
    const [all, chosen] = await Promise.all([api(`/api/receipts/${receiptId}/interpretations`),
      choices ? { choices } : api("/api/interpretations/review")]);
    const x = all.find((i) => i.current);
    if (!x) return show(h("h2", null, "Interpretation"), h("p", { class: "empty" }, "This message has not been interpreted."));
    if (!x.result) return show(h("h2", null, "Interpretation"), h("p", { class: "empty" }, "The message has been erased."));
    const r = x.result, now = x.correction?.result;
    const boxes = (values, ticked) => values.map((v) => {
      const input = h("input", { type: "checkbox", value: v, checked: ticked.includes(v) });
      return [input, h("label", { class: "choice" }, input, ` ${v}`)];
    });
    const primary = h("select", { id: "primary" }, chosen.choices.intents.map((c) => h("option", { value: c }, c)));
    primary.value = now?.intents[0] ?? r.intents.find((i) => i.role === "primary")?.code ?? "unknown";
    const intents = boxes(chosen.choices.intents, now?.intents.slice(1) ?? r.intents.filter((i) => i.role !== "primary").map((i) => i.code));
    const topics = boxes(chosen.choices.topics, now?.topics ?? r.topics.map((t) => t.code));
    const urgency = boxes(chosen.choices.urgency, now?.urgency ?? r.urgencySignals.map((u) => u.kind));
    const languages = h("input", { id: "languages", value: (now?.languages ?? r.languages.map((l) => l.code)).join(" ") });
    const ticked = (rows) => rows.filter(([input]) => input.checked).map(([input]) => input.value);
    show(
      h("h2", null, `Interpretation of message ${short(receiptId)}`),
      h("p", { class: "tag" }, `${x.status}, ${x.model}, ${when(x.createdAt)}. Figures in brackets are positions in the message.`),
      table(["Field", "Found"], [["Intents", found(r.intents)], ["Topics", found(r.topics)], ["Languages", found(r.languages)],
        ["Entities", found(r.entities, "type")], ["Urgency", found(r.urgencySignals, "kind")], ["Sentiment", r.sentiment],
        ["Abstention", r.abstention]], ""),
      x.correction ? h("p", { class: "verdict" }, `Corrected ${when(x.correction.createdAt)}. The choices below are the correction.`) : null,
      h("h3", null, "What it should say"),
      h("form", { onsubmit: run(async () => {
        const main = primary.value;
        await api(`/api/interpretations/${x.id}/corrections`, { intents: [main, ...ticked(intents).filter((c) => c !== main)],
          topics: ticked(topics), urgency: ticked(urgency), languages: languages.value.split(/[\s,]+/).filter(Boolean) });
        say("Correction saved");
        await openReview();
      }) },
        h("label", { for: "primary" }, "Primary intent"), primary,
        h("h4", null, "Other intents"), intents.map(([, row]) => row),
        h("h4", null, "Topics"), topics.map(([, row]) => row),
        h("h4", null, "Urgency signals"), urgency.map(([, row]) => row),
        h("label", { for: "languages" }, "Language codes"), languages,
        h("p", { class: "actions" }, h("button", { class: "primary" }, "Save correction"), button("Back to review", openReview))),
    );
  }

  async function openConversations(page = 0) {
    const { conversations, more } = await api(`/api/conversations?page=${page}`);
    show(
      h("h2", null, "Conversations"),
      h("p", { class: "empty" }, "Messages of one sender on one connection, no more than 72 hours apart."),
      table(["Connection", "Messages", "First", "Latest", "Open"], conversations.map((c) => [c.connection, String(c.messages),
        when(c.firstAt), when(c.lastAt), button("Open", () => openConversation(c.id))]), "No conversations."),
      h("div", { class: "actions" }, page > 0 && button("Newer", () => openConversations(page - 1)),
        more && button("Older", () => openConversations(page + 1))),
    );
  }

  async function openConversation(id) {
    const [{ conversation, findings }, written] = await Promise.all([api(`/api/conversations/${id}`),
      api(`/api/conversations/${id}/summary`)]);
    const rows = (items) => items.map((f) => [f.code, list(f.evidence.map((e) => e.start === null
      ? `${short(e.receiptId)} (corrected)` : `${short(e.receiptId)} (${e.start}-${e.end})`))]);
    show(
      h("h2", null, `Conversation on ${conversation.connection}`),
      h("p", { class: "tag" }, `${conversation.messages} messages, ${when(conversation.firstAt)} to ${when(conversation.lastAt)}`),
      h("h3", null, "Summary written by a model"),
      written.summary
        ? [h("p", { class: "tag" }, `${written.summary.model}, ${when(written.summary.createdAt)}. Check it against the messages.${
          written.current ? "" : " Messages have arrived since it was written."}`),
        table(["Point", "Shown by"], written.summary.points.map((p) => [p.text, list(p.receiptIds.map((r) => short(r)))]), "")]
        : h("p", { class: "empty" }, "None."),
      h("p", null, button("Ask for a summary", async () => {
        await api(`/api/conversations/${id}/summary`, {});
        say("Summary requested. Open the conversation again in a moment.");
      })),
      h("h3", null, "What was found in the messages"),
      h("p", { class: "empty" }, "Counted from the stored interpretations."),
      h("h3", null, "Intents"), table(["Code", "Shown by"], rows(findings.intents), "None found."),
      h("h3", null, "Topics"), table(["Code", "Shown by"], rows(findings.topics), "None found."),
      h("h3", null, "Urgency signals"), table(["Signal", "Shown by"], rows(findings.urgency), "None found."),
      h("h3", null, "Messages"),
      table(["Message", "Waiting for review", "Open"], conversation.receiptIds.map((r) => [short(r),
        findings.waitingForReview.includes(r) ? "Yes" : "No", button("Interpretation", () => openInterpretation(r))]), ""),
      h("div", { class: "actions" }, button("Back to conversations", () => openConversations())),
    );
  }

  async function openUpkeep(page = 0) {
    const [{ reviews, expiring }, searches, stale, library] = await Promise.all([api("/api/knowledge/reminders"),
      api("/api/knowledge/retrievals"), api("/api/knowledge/stale-drafts").catch(() => []), api(`/api/knowledge/library?page=${page}`)]);
    const document_ = h("select", { id: "review-document" }, library.documents.map((d) => h("option", { value: d.id }, d.title)));
    const date = h("input", { id: "review-date", type: "date", required: true });
    show(
      h("h2", null, "Knowledge upkeep"),
      h("h3", null, "Drafts that cite something no longer served"),
      table(["Message", "Cited"], stale.map((s) => [short(s.receiptId),
        list(s.stale.map((c) => `${c.title}, version ${c.number}`))]), "None among the drafts waiting."),
      h("h3", null, "Due for review"),
      table(["Document", "Review by"], reviews.map((r) => [r.title, `${r.reviewBy}${r.overdue ? " (overdue)" : ""}`]), "Nothing is due."),
      h("h3", null, "Ending soon or ended"),
      table(["Document", "Version", "Ends"], expiring.map((v) => [v.title, String(v.number),
        `${when(v.effectiveUntil)}${v.ended ? " (ended)" : ""}`]), "Nothing ends soon."),
      h("h3", null, "Set a review date"),
      library.documents.length ? h("form", { onsubmit: run(async () => {
        await api(`/api/knowledge/documents/${document_.value}/review-by`, { date: date.value });
        say("Review date saved");
        await openUpkeep(page);
      }) }, h("label", { for: "review-document" }, "Document"), document_, h("label", { for: "review-date" }, "Review by"), date,
        h("p", null, h("button", null, "Save date"))) : h("p", { class: "empty" }, "No documents on this page."),
      h("h3", null, `Documents, page ${page + 1}`),
      table(["Document", "Source", "Versions"], library.documents.map((d) => [d.title, d.sourceLabel, String(d.versions.length)]),
        "No documents."),
      h("div", { class: "actions" }, page > 0 && button("Newer documents", () => openUpkeep(page - 1)),
        library.more && button("Older documents", () => openUpkeep(page + 1))),
      h("h3", null, "Recent searches"),
      table(["When", "For", "Passages", "Open"], searches.map((s) => [when(s.createdAt), s.purpose, String(s.returned),
        button("Evidence", () => openRetrieval(s.id))]), "No searches recorded."),
    );
  }

  async function openRetrieval(id) {
    const r = await api(`/api/knowledge/retrievals/${id}`);
    show(
      h("h2", null, "What a search returned"),
      h("p", { class: "tag" }, `${when(r.createdAt)}, ${r.purpose}, ${r.strategy}. The question itself is not kept.`),
      r.passages.length ? r.passages.map((p) => h("article", null,
        h("h4", null, p.title ? `${p.title}, version ${p.number}${p.heading ? `: ${p.heading}` : ""}` : "No longer visible"),
        h("p", { class: "tag" }, p.stillServed ? "Still served" : "No longer served"),
        p.text && h("pre", { class: "document" }, p.text))) : h("p", { class: "empty" }, "Nothing was returned."),
      h("div", { class: "actions" }, button("Back to upkeep", () => openUpkeep())),
    );
  }

  document.querySelector(".switch").append(button("Review interpretations", openReview),
    button("Conversations", () => openConversations()), button("Knowledge upkeep", () => openUpkeep()));
})();
