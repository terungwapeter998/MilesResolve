// Who a message says it is from. A claim, never proof: a mail From header is forgeable and is never marked verified.
export interface Sender { externalId?: string; email?: string; phone?: string; name?: string; verified: boolean }

const text = (v: unknown, max: number) => (typeof v === "string" && v.trim().length > 0 && v.trim().length <= max ? v.trim() : undefined);
const present = (s: Sender): Sender | undefined => (s.externalId || s.email || s.phone ? s : undefined);
const compact = (o: Record<string, string | undefined>) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));

export function senderOf(channel: "webhook" | "email", body: Uint8Array): Sender | undefined {
  if (channel === "email") {
    const head = Buffer.from(body.subarray(0, 65_536)).toString("utf8").split(/\r?\n\r?\n/)[0]!;
    const from = /^from[ \t]*:[ \t]*(.*(?:\r?\n[ \t].*)*)$/im.exec(head)?.[1]?.replace(/\r?\n/g, " ").trim();
    if (!from) return undefined;
    const angled = /^(.*)<([^<>\s]+@[^<>\s]+)>\s*$/.exec(from);
    const email = text(angled ? angled[2] : /^[^\s,<>]+@[^\s,<>]+$/.exec(from)?.[0], 320);
    const name = text(angled?.[1]?.replace(/^\s*"|"\s*$/g, ""), 200);
    return present({ ...compact({ email, name: name?.startsWith("=?") ? undefined : name }), verified: false });
  }
  const s = (JSON.parse(Buffer.from(body).toString("utf8")) as { sender?: Record<string, unknown> }).sender;
  if (typeof s !== "object" || s === null) return undefined;
  return present({ ...compact({ externalId: text(s.id, 200), email: text(s.email, 320), phone: text(s.phone, 40), name: text(s.name, 200) }),
    verified: s.verified === true });
}
