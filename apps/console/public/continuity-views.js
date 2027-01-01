"use strict";
// Conversations across channels: why each message is where it is, who has the conversation, and how it may continue. What
// is shown is what the server holds; "accepted" is never shown as "delivered". Server text is written as text, never markup.
(() => {
  const button = (label, work, attrs = {}) => h("button", { type: "button", onclick: run(work), ...attrs }, label);
  const field = (label, control) => h("label", null, `${label} `, control);
  const words = (v) => v.toLowerCase().replaceAll("_", " ");
  const select = (values) => h("select", null, ...values.map(([value, label]) => h("option", { value }, label)));
  const base = "/api/continuity";

  async function openList() {
    const found = await api(`${base}/conversations`);
    show(
      h("h2", null, "Conversations across channels"),
      h("p", { class: "tag" }, "Messages are joined only on evidence. Where that is doubtful they are kept apart and marked for you."),
      table(["Latest", "Channels", "Messages", "Handled by", "Needs review", ""], found.conversations.map((c) => [
        when(c.lastActivityAt), c.channels.join(", "), String(c.messages), c.handling === "human" ? who(c.handler) : "automation",
        c.review ? h("strong", null, "yes") : "", button("Open", () => openOne(c.id, found))]), "No conversations yet."),
      h("div", { class: "actions" }, button("Place waiting messages", async () => {
        const { placed } = await api(`${base}/associate`, {});
        await openList();
        say(`${placed} message(s) placed.`);
      })));
  }

  async function openOne(id, found) {
    const known = found ?? await api(`${base}/conversations`);
    const c = await api(`${base}/conversations/${id}`);
    const again = () => openOne(id);
    const { conversation: chat } = c;
    const channel = select(known.channels.map((x) => [x.id, `${x.label} (${x.channel})`]));
    const hours = h("input", { type: "number", min: 1, max: 72, value: 24 });
    const code = h("input", { autocomplete: "off", maxlength: 100 });
    const receipt = h("input", { autocomplete: "off", maxlength: 36, placeholder: "message id" });
    const issued = h("p", { role: "status" });
    const human = chat.handling === "human";
    const words_ = h("blockquote", { "aria-live": "polite" }); // the message being read
    show(
      h("h2", null, `Conversation ${short(chat.id)}`),
      h("p", { class: "tag" }, chat.customerId ? `Customer record ${short(chat.customerId)}` : "Not shown to belong to any customer.",
        ` Handled by ${human ? who(chat.handler) : "automation"}.`),
      c.complete ? null : h("p", { role: "alert" }, `Incomplete: ${c.missing.join("; ")}.`),
      h("div", { class: "actions" }, button(human ? "Release to automation" : "Take over", async () => {
        await api(`${base}/conversations/${id}/handling`, { human: !human, epoch: chat.epoch });
        await again();
        say(human ? "Released." : "You have it. Automation cannot act on this conversation.");
      })),
      h("h3", null, "Messages"),
      table(["Received", "Channel", "Why it is here", "Decided by", "Doubts", "Message id", ""], c.messages.map((m) => [
        when(m.receivedAt), `${m.channel} (${m.kind})${m.erased ? ", content erased" : ""}`,
        `${words(m.outcome)}${m.evidence === "none" ? "" : `: ${words(m.evidence)}`}${m.candidates.length ? ` (possibly ${m.candidates.map(short).join(", ")})` : ""}`,
        m.decidedBy ? who(m.decidedBy) : "rules", m.doubts.map(words).join(", "), m.receiptId,
        h("span", null, button("Read", async () => {
          const found = await api(`/api/messages/${m.receiptId}`); // its own permission check and access record
          words_.textContent = found.text ?? "There is no readable text.";
        }), button("Translate", async () => {
          const language = await ask("Translate", "Into which language? Two or three letters, such as en or fr. Press again later to see it.", "Ask");
          if (!language) return;
          const done = await api(`${base}/messages/${m.receiptId}/translations`);
          const ready = done.translations.find((t) => t.language === language && !t.fromDraft);
          if (ready) { words_.textContent = `${ready.translation} (machine translation from ${ready.sourceLanguage}; check before relying on it)`; return; }
          await api(`${base}/messages/${m.receiptId}/translations`, { language });
          say("Translation asked for.");
        }), button("Translate my draft", async () => {
          const language = await ask("Translate a draft", "Into which language? Two or three letters.", "Next");
          if (!language) return;
          const draft = await ask("Your draft", "Leave empty to see the last translated draft.", "Ask");
          if (draft === null) return;
          if (draft) { await api(`${base}/messages/${m.receiptId}/translations`, { language, text: draft }); say("Asked."); return; }
          const done = await api(`${base}/messages/${m.receiptId}/translations`);
          const ready = done.translations.find((t) => t.language === language && t.fromDraft);
          words_.textContent = ready ? `${ready.translation} (machine translation; check before sending)` : "Not ready yet.";
        }), c.messages.length > 1 ? button("Separate", async () => {
          if (!window.confirm("Take this message out into a conversation of its own? The decision is recorded as yours.")) return;
          await api(`${base}/conversations/${id}/separate`, { receiptId: m.receiptId });
          await again();
          say("Separated.");
        }) : null)]), "No messages."),
      words_,
      c.writable.length ? h("p", null, `May be written on: ${c.writable.map((w) => `${w.channel} ${w.withdrawn ? "no, withdrawn" : "no withdrawal recorded"}`).join("; ")}.`) : null,
      h("h3", null, "Replies"),
      table(["Asked", "By", "Sending state", "Fallback", ""], c.replies.map((r) => [when(r.at), who(r.requestedBy), words(r.delivery),
        r.fallbackFor ? `${r.held ? "held until" : "released: "} ${short(r.fallbackFor)} fails` : "",
        r.state === "awaiting_approval" && !r.fallbackFor && c.replies.length > 1 ? button("Send only if another fails", async () => {
          const first = await ask("Fallback", `Type the start of the other reply's id: ${c.replies.filter((x) => x !== r).map((x) => short(x.operationId)).join(", ")}`, "Arrange");
          const other = c.replies.find((x) => x !== r && first && x.operationId.startsWith(first.trim()));
          if (!other) return;
          await api(`${base}/replies/${r.operationId}/fallback`, { primaryId: other.operationId });
          await again();
        }) : short(r.operationId)]), "None."),
      h("p", { class: "tag" }, "Delivered and read are shown only when the gateway reports them, signed."),
      h("h3", null, "Continue on another channel"),
      table(["Channel", "State", "Until", ""], c.handoffs.map((x) => [x.channel, x.state, when(x.expiresAt),
        x.state === "ready" ? button("Cancel", async () => { await api(`${base}/handoffs/${x.id}/cancel`, {}); await again(); }) : ""]), "Nothing offered."),
      field("Channel", channel), field("Hours it lasts", hours),
      h("div", { class: "actions" }, button("Make a code", async () => {
        const reason = await ask("Continue on another channel", "Give the code to this customer only. It joins whatever message carries it.", "Make code");
        if (!reason) return;
        const made = await api(`${base}/conversations/${id}/handoffs`, { connectionId: channel.value, hours: Number(hours.value), reason });
        issued.textContent = `Code, shown once: ${made.code}`;
      })), issued,
      field("Message that carries the code", receipt), field("Code", code),
      h("div", { class: "actions" }, button("Use code for that message", async () => {
        const done = await api(`${base}/handoffs/redeem`, { receiptId: receipt.value.trim(), code: code.value });
        await openOne(done.conversationId);
        say("Joined.");
      }), button("Add that message here on my own judgement", async () => {
        if (!window.confirm("Add it without a code or a verified address? The decision is recorded as yours.")) return;
        await api(`${base}/conversations/${id}/messages`, { receiptId: receipt.value.trim() });
        await again();
      })),
      ...webChat(c, known, id, again),
      chat.customerId ? [h("h3", null, "Permission to write"),
        table(["Channel", "Status", "How we know", "Since"], c.preferences.map((p) => [p.channel, p.status, p.source, when(p.at)]), "Nothing recorded."),
        ...preference(chat.customerId, again)] : null,
      h("div", { class: "actions" }, button("All conversations", openList)));
  }

  function webChat(c, known, id, again) {
    const lines = known.channels.filter((x) => x.channel === "webchat");
    const title = h("h3", null, "Web chat");
    if (!lines.length && !c.chats.length) return [title, h("p", null, "Add a web chat connection under Connections to invite a customer.")];
    const line = select(lines.map((x) => [x.id, x.label]));
    const issued = h("p", { role: "status" });
    return [title,
      table(["Invited", "State", "Messages", ""], c.chats.map((s) => [when(s.createdAt), s.state, String(s.messages),
        s.state === "open" || s.state === "invited" ? h("span", null,
          s.state === "open" ? button("Write", async () => {
            const text = await ask("Write to the customer", "They see exactly these words.", "Send");
            if (!text) return;
            await api(`${base}/chats/${s.id}/replies`, { text });
            await again();
          }) : null,
          button("End", async () => { await api(`${base}/chats/${s.id}/end`, {}); await again(); })) : ""]), "No chats."),
      table(["Written", "By", "Words", "Customer's page"], c.chatReplies.map((r) => [
        when(r.at), who(r.author), r.body ?? "removed", r.seen ? "showed it" : r.fetched ? "fetched it" : "not yet fetched"]), "Nothing written."),
      table(["File", "Received", "Scan", ""], c.attachments.map((a) => [a.filename, when(a.at), a.removed ? "removed" : a.scan,
        a.scan === "clean" && !a.removed ? button("Download", async () => {
          const file = await api(`${base}/attachments/${a.id}`);
          // saved, never opened in this page: the bytes are a customer's
          const url = URL.createObjectURL(new Blob([Uint8Array.from(atob(file.base64), (ch) => ch.charCodeAt(0))], { type: "application/octet-stream" }));
          h("a", { href: url, download: file.filename }).click();
          setTimeout(() => URL.revokeObjectURL(url), 10_000);
        }) : ""]), "No files."),
      h("div", { class: "actions" }, button("Check for new messages", again),
        lines.length ? button("Invite to chat", async () => {
          const reason = await ask("Invite to chat", "Whoever holds the link can write into this conversation. Give it to this customer only.", "Make link");
          if (!reason) return;
          const made = await api(`${base}/conversations/${id}/chats`, { connectionId: line.value, hours: 1, reason });
          issued.textContent = `Link, shown once. Put your public intake address in front: ${made.link}`;
        }) : null),
      lines.length > 1 ? field("Chat line", line) : null, issued];
  }

  function preference(customerId, again) {
    const channel = select([["any", "any channel"], ["email", "email"], ["webhook", "webhook"], ["webchat", "web chat"], ["sms", "SMS"], ["voice", "voice"], ["social", "social"]]);
    const status = select([["withdrawn", "withdrawn"], ["allowed", "allowed"]]);
    return [field("Channel", channel), field("Status", status), h("div", { class: "actions" }, button("Record", async () => {
      const source = await ask("Record what the customer said", "Say how you know: where and when they said it.", "Record");
      if (!source) return;
      await api(`${base}/preferences`, { customerId, channel: channel.value, status: status.value, source });
      await again();
      say("Recorded.");
    }))];
  }

  $("show-continuity").addEventListener("click", run(openList));
})();
