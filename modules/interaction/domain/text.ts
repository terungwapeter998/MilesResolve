// The words of a message, without headers, sender details or attachments. Unknown shapes give nothing rather than everything.
export function textOf(contentType: string, body: Uint8Array): string | null {
  const raw = Buffer.from(body).toString("utf8");
  if (contentType === "application/json") {
    let parsed: Record<string, unknown>;
    try { parsed = JSON.parse(raw.replace(/^\uFEFF/, "")); } catch { return null; }
    const value = [parsed?.text, parsed?.message].find((v) => typeof v === "string" && v.trim() !== "");
    return typeof value === "string" ? value.trim() : null;
  }
  const split = /\r?\n\r?\n/.exec(raw);
  if (!split) return null;
  const head = raw.slice(0, split.index);
  let text = raw.slice(split.index + split[0].length);
  // The one header, with its folded lines, then the boundary inside it: searching the whole head from every line
  // that looks like a start takes quadratic time on a crafted message.
  const type = /^content-type:([^\r\n]*(?:\r?\n[ \t][^\r\n]*)*)/im.exec(head)?.[1] ?? "";
  const boundary = /^\s*multipart\/[^;]+;[\s\S]*?boundary="?([^";\r\n]+)"?/i.exec(type)?.[1];
  if (boundary) {
    const part = text.split(`--${boundary}`).find((p) => /content-type:\s*text\/plain/i.test(p) && !/content-disposition:\s*attachment/i.test(p));
    const start = part ? /\r?\n\r?\n/.exec(part) : null;
    if (!part || !start) return null;
    text = part.slice(start.index + start[0].length);
  } else if (/^content-type:\s*(?!text\/plain)\S/im.test(head)) {
    return null;
  }
  const subject = /^subject[ \t]*:[ \t]*(.*)$/im.exec(head)?.[1]?.trim();
  const out = [subject && !subject.startsWith("=?") ? `Subject: ${subject}` : "", text.trim()].filter(Boolean).join("\n\n");
  return out === "" ? null : out;
}
