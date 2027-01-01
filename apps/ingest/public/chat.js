"use strict";
// The customer's chat page. The link's fragment never reaches a server log; it is exchanged once and removed from the address.
// All text is written as text, never markup.
(() => {
  const $ = (id) => document.getElementById(id);
  const status = (text) => { $("status").textContent = text; };
  let session = null, secret = null, seen = 0, timer = null, pending = null;

  async function call(action, more = {}) {
    const res = await fetch(`/chat/v1/${action}`, { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ session, secret, ...more }) });
    if (!res.ok) throw Object.assign(new Error("request failed"), { status: res.status });
    return res.json();
  }
  function add(who, text, note) {
    const item = document.createElement("li");
    item.className = who;
    item.textContent = text;
    const small = document.createElement("small");
    small.textContent = note;
    item.append(small);
    $("messages").append(item);
    return small;
  }
  function closed(text) {
    clearTimeout(timer);
    sessionStorage.removeItem("chat");
    $("send").hidden = true;
    status(text);
  }
  async function poll() {
    try {
      // "seen" only while the page is actually showing
      const { replies } = await call("poll", { after: seen, seen: document.visibilityState === "visible" ? seen : 0 });
      for (const r of replies) add("theirs", r.text, `Support, ${new Date(r.at).toLocaleTimeString()}`);
      seen += replies.length;
      status("Connected.");
    } catch (error) {
      if (error.status === 410) return closed("This chat has ended. Ask for a new link if you still need help.");
      status("Connection problem. Trying again…");
    }
    timer = setTimeout(poll, 4000);
  }
  async function start() {
    const fragment = location.hash.slice(1).split(".");
    history.replaceState(null, "", location.pathname);
    const kept = JSON.parse(sessionStorage.getItem("chat") || "null");
    try {
      if (fragment.length === 2) {
        [session, secret] = fragment;
        secret = (await call("open")).token;
        sessionStorage.setItem("chat", JSON.stringify({ session, secret }));
      } else if (kept) {
        ({ session, secret } = kept); // a reload in the same tab
      } else {
        return closed("This page needs the link you were given.");
      }
    } catch {
      return closed("This link cannot be used. It may already have been opened or have expired.");
    }
    $("send").hidden = false;
    poll();
  }
  $("send").addEventListener("submit", async (event) => {
    event.preventDefault();
    const text = $("text").value.trim();
    if (!text) return;
    // the same id for the same words until they are accepted, so a retry is stored once
    if (pending?.text !== text) pending = { text, messageId: crypto.randomUUID() };
    try {
      await call("send", pending);
      add("mine", text, "Sent");
      pending = null;
      $("text").value = "";
    } catch (error) {
      if (error.status === 410) return closed("This chat has ended. Your last message was not sent.");
      status("Not sent. Press Send to try again.");
    }
  });
  $("file").addEventListener("change", async () => {
    const file = $("file").files[0];
    if (!file) return;
    if (file.size > 1048576) { status("That file is over 1 MB."); $("file").value = ""; return; }
    const url = await new Promise((done, failed) => {
      const reader = new FileReader();
      reader.onload = () => done(reader.result);
      reader.onerror = () => failed(reader.error);
      reader.readAsDataURL(file);
    });
    try {
      await call("attach", { filename: file.name, data: url.slice(url.indexOf(",") + 1) });
      add("mine", file.name, "File sent. It is checked before anyone opens it.");
    } catch (error) {
      if (error.status === 410) return closed("This chat has ended. The file was not sent.");
      status(error.status === 415 ? "Only PNG, JPEG, PDF or text files can be sent." : "The file was not sent.");
    }
    $("file").value = "";
  });
  $("end").addEventListener("click", async () => {
    try { await call("end"); } catch { /* ended either way */ }
    closed("You ended the chat.");
  });
  start();
})();
