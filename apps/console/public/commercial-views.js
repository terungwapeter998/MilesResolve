"use strict";
// Subscription and usage. Server text is written as text, never markup. Amounts are shown from whole minor units.
(() => {
  const base = "/api/commercial";
  const button = (label, work) => h("button", { type: "button", onclick: run(work) }, label);
  const digits = (currency) => new Intl.NumberFormat(undefined, { style: "currency", currency }).resolvedOptions().maximumFractionDigits;
  const money = (minor, currency) => {
    const d = digits(currency), s = String(minor).padStart(d + 1, "0");
    return `${currency} ${d ? `${s.slice(0, -d)}.${s.slice(-d)}` : s}`;
  };
  const day = (v) => v ? new Date(v).toLocaleDateString() : "";
  const ask = async (body, question) => {
    if (question && !window.confirm(question)) return;
    await api(`${base}/requests`, body);
    await open();
  };

  const download = async (invoice, format) => {
    const file = await api(`${base}/invoices/${invoice.id}/file`, { format });
    const url = URL.createObjectURL(new Blob([Uint8Array.from(atob(file.base64), (c) => c.charCodeAt(0))],
      { type: "application/octet-stream" }));
    h("a", { href: url, download: file.filename }).click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  };
  // "first 5 free, then USD 9.00 each"
  const priced = (price, currency) => `${price.entitlement}: ` + price.tiers.map((t) =>
    `${t.upTo === null ? "then" : `up to ${t.upTo}`} ${money(t.unitMinor, currency)} each`
    + (Number(t.flatMinor || 0) ? ` plus ${money(t.flatMinor, currency)}` : "")).join(", ")
    + (price.model === "volume" ? " (all at the tier reached)" : "");

  async function open() {
    const found = await api(base);
    const s = found.subscription;
    const pending = found.payments.filter((p) => p.checkoutUrl);
    show(
      h("h2", null, "Subscription"),
      found.notices.length ? h("div", null, h("h3", null, "Notices"),
        table(["When", "Notice", ""], found.notices.map((n) => [day(n.at), n.title, n.body]), "None.")) : null,
      s ? h("p", null, `${s.name}: ${s.state.replace("_", " ")}. ${money(s.amountMinor, s.currency)} per ${s.billing}, before tax. `
          + `Current period ${day(s.periodStart)} to ${day(s.periodEnd)}.`
          + (s.cancelAtPeriodEnd ? " Ends at the end of this period." : "") + (s.nextPlanKey ? ` Changes to ${s.nextPlanKey} next period.` : ""))
        : h("p", null, "This workspace has no subscription. Nothing is limited."),
      s && s.state !== "cancelled" && s.state !== "expired"
        ? h("div", { class: "actions" }, s.cancelAtPeriodEnd ? button("Keep the subscription", () => ask({ kind: "resume" }))
          : button("Cancel at period end", () => ask({ kind: "cancel" }, "Cancel the subscription at the end of the period?")))
        : null,
      h("h3", null, "Usage and limits"),
      table(["What", "Used", "Included", "When over", "Counted when"], found.entitlements.map((e) => [e.entitlement, String(e.used),
        e.limit === null ? "no limit" : String(e.limit), e.mode === "hard" ? "refused" : e.mode === "soft" ? "counted, may be charged" : "",
        e.counted]), "Nothing."),
      h("p", { class: "tag" }, "Used figures are current. Charges for use above the included amount are final only on an invoice."),
      h("h3", null, "Plans"),
      table(["Plan", "Price before tax", "Per seat and tiered", "Trial", ""], found.plans.map((p) => [p.name,
        `${money(p.amountMinor, p.currency)} per ${p.billing}`, p.prices.map((x) => priced(x, p.currency)).join("; "),
        p.trialDays ? `${p.trialDays} days` : "none",
        button(s && s.state !== "cancelled" && s.state !== "expired" ? "Change to this" : "Subscribe", () => ask(
          { kind: s && s.state !== "cancelled" && s.state !== "expired" ? "change_plan" : "subscribe", planKey: p.key, planVersion: p.version },
          `Choose ${p.name} at ${money(p.amountMinor, p.currency)} per ${p.billing}?`))]), "No plan is on sale."),
      h("h3", null, "Invoices"),
      found.drafts ? h("p", null, `${found.drafts} invoice(s) are being prepared.`) : null,
      table(["Number", "Period", "Total", "State", "Due", "Download", ""], found.invoices.map((i) => [i.number || "", `${day(i.periodStart)} to ${day(i.periodEnd)}`,
        money(i.totalMinor, i.currency), i.state, day(i.dueOn),
        i.number ? h("span", null, ...[["pdf", "PDF"], ["xlsx", "Spreadsheet"], ["csv", "CSV"]].map(([format, label]) =>
          button(label, () => download(i, format)))) : "",
        i.state === "open" ? h("span", null, button("Pay with Paystack", () => ask({ kind: "pay", invoiceId: i.id, provider: "paystack" })),
          button("Pay with Stripe", () => ask({ kind: "pay", invoiceId: i.id, provider: "stripe" }))) : ""]), "No invoices."),
      pending.length ? h("div", null, h("h3", null, "Continue a payment"), ...pending.map((p) =>
        h("p", null, h("a", { href: p.checkoutUrl, rel: "noreferrer noopener", target: "_blank" },
          `Pay ${money(p.amountMinor, p.currency)} at ${p.provider}`)))) : null,
      h("p", { class: "tag" }, "Returning from the payment page changes nothing by itself: the payment is confirmed with the provider."),
      h("h3", null, "Recent requests"),
      table(["Request", "State", "Note"], found.requests.map((r) => [r.kind.replace("_", " "), r.state, r.result || ""]), "None."),
      h("div", { class: "actions" }, button("Refresh", open)),
    );
  }

  document.getElementById("show-commercial").addEventListener("click", run(open));
})();
