// Who a message says it is from. A claim, never proof: a mail From header is forgeable and is never marked verified.
export interface Sender { externalId?: string; email?: string; phone?: string; name?: string; verified: boolean }

// The database's own limits, counted as it counts (characters). A value outside them is dropped: an odd sender field must not
// make the whole message unreceivable.
const text = (v: unknown, max: number, min = 1) => {
  const s = typeof v === "string" ? v.trim() : "";
  const length = [...s].length;
  return length >= min && length <= max && !s.includes("\u0000") ? s : undefined;
};
const present = (s: Sender): Sender | undefined => (s.externalId || s.email || s.phone ? s : undefined);
const compact = (o: Record<string, string | undefined>) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));

export function senderOf(channel: "webhook" | "email" | "sms" | "voice" | "social", body: Uint8Array): Sender | undefined {
  if (channel === "email") {
    const head = Buffer.from(body.subarray(0, 65_536)).toString("utf8").split(/\r?\n\r?\n/)[0]!;
    const from = /^from[ \t]*:[ \t]*(.*(?:\r?\n[ \t].*)*)$/im.exec(head)?.[1]?.replace(/\r?\n/g, " ").trim();
    if (!from || from.length > 1000) return undefined; // the patterns below slow down badly on a very long line
    const angled = /^(.*)<([^<>\s]+@[^<>\s]+)>\s*$/.exec(from);
    const email = text(angled ? angled[2] : /^[^\s,<>]+@[^\s,<>]+$/.exec(from)?.[0], 320, 3);
    const name = text(angled?.[1]?.replace(/^\s*"|"\s*$/g, ""), 200);
    return present({ ...compact({ email, name: name?.startsWith("=?") ? undefined : name }), verified: false });
  }
  const s = (JSON.parse(new TextDecoder().decode(body)) as { sender?: Record<string, unknown> }).sender;
  if (typeof s !== "object" || s === null) return undefined;
  return present({ ...compact({ externalId: text(s.id, 200), email: text(s.email, 320, 3), phone: text(s.phone, 40, 3), name: text(s.name, 200) }),
    // a caller id, sender number or social handle is never proof, whatever the gateway says
    verified: channel === "webhook" && s.verified === true });
}
